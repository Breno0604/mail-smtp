// tests/send-backend.test.js
// Contract tests for the netlify/functions/send.cjs backend.
// Covers validation paths plus the SMTP send success/failure paths with a
// stubbed transport (never opens a real SMTP connection).
import { describe, it, beforeAll, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import { isValidCoordinates } from '../scripts/utils.js';

const require = createRequire(import.meta.url);
const { findCoordinatesError } = require('../netlify/functions/validate-coordinates.cjs');

process.env.SMTP_FROM = 'from@example.com';
process.env.SMTP_TO = 'to@example.com';
process.env.SMTP_HOST = 'smtp.example.com';
process.env.SMTP_PORT = '465';
process.env.SMTP_USER = 'user';
process.env.SMTP_PASS = 'pass';
process.env.TECNICOS_MATRICULAS = 'Ana Souza=123456\nAdmin Teste=654321';
delete process.env.MATRICULA_ADMIN;
delete process.env.URL;
delete process.env.HISTORY_SHEET_URL;
delete process.env.HISTORY_SHEET_TOKEN;
process.env.email_admin = '';

const { handler } = await import('../netlify/functions/send.cjs');
const {
  parseLoginConfig,
  findAccountByMatricula,
  createSessionToken,
  LOGIN_COOKIE,
} = require('../netlify/functions/auth-session.cjs');

function cookieFor(matricula) {
  const accounts = parseLoginConfig(process.env.TECNICOS_MATRICULAS);
  const account = findAccountByMatricula(accounts, matricula);
  return `${LOGIN_COOKIE}=${createSessionToken(account)}`;
}

const regularCookie = cookieFor('123456');
const adminCookie = cookieFor('654321');

const invoke = (body, headers = {}) =>
  handler({
    httpMethod: 'POST',
    headers: { cookie: regularCookie, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

describe('netlify/functions/send.cjs', () => {
  it('returns 200 with status ok on GET', async () => {
    const res = await handler({ httpMethod: 'GET' });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).status).toBe('ok');
  });

  it('returns 405 for disallowed method', async () => {
    const res = await handler({ httpMethod: 'PUT' });
    expect(res.statusCode).toBe(405);
  });

  it('recusa o envio sem sessão válida antes de ler o corpo', async () => {
    const res = await invoke({ subject: 's', text: 't' }, { cookie: '' });
    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.body).code).toBe('AUTH_REQUIRED');
  });

  it('aceita cookie adulterado apenas como não autorizado', async () => {
    const res = await invoke({ subject: 's', text: 't' }, { cookie: `${LOGIN_COOKIE}=v1.abc.def` });
    expect(res.statusCode).toBe(401);
  });

  it('returns 400 when subject is missing', async () => {
    const res = await invoke({ text: 'corpo' });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when text is missing', async () => {
    const res = await invoke({ subject: 'assunto' });
    expect(res.statusCode).toBe(400);
  });

  it('returns 413 for payload above 10 MB', async () => {
    const big = 'x'.repeat(11 * 1024 * 1024);
    const res = await invoke(big);
    expect(res.statusCode).toBe(413);
  });

  it('returns 400 for more than 12 attachments', async () => {
    const attachments = Array.from({ length: 13 }, (_, i) => ({
      filename: `a${i}.jpg`,
      content: Buffer.from('x').toString('base64'),
    }));
    const res = await invoke({ subject: 's', text: 't', attachments });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for malformed coordinates in the email body', async () => {
    const res = await invoke({ subject: 's', text: 'UC: 12345\nCOORDENADAS: -3.1245, -38.4156\n' });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toMatch(/Formato de coordenadas inválido/);
  });

  it('returns 400 for coordinates beyond the geographic limits', async () => {
    const res = await invoke({ subject: 's', text: 'COORDENADAS: -91.12345678,-38.4156789' });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toMatch(/coordenadas/i);
  });

  it('returns 400 for invalid JSON body', async () => {
    const res = await invoke('{not-valid-json');
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('Requisição inválida.');
  });

  it('inclui mensagem e registro no alerta de configuração inválida', async () => {
    const previousFrom = process.env.SMTP_FROM;
    process.env.SMTP_FROM = '';
    process.env.URL = 'https://example.com';
    const fetchSpy = vi.fn().mockResolvedValue({});
    vi.stubGlobal('fetch', fetchSpy);
    try {
      const res = await invoke({
        subject: 's',
        text: 'COORDENADAS: -3.12345678,-38.41567890',
        uc: '12345',
        os: '67890',
        data: '2026-12-16',
      });
      expect(res.statusCode).toBe(500);
      expect(JSON.parse(res.body).ambiguous).toBeUndefined();
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
      expect(body).toMatchObject({
        code: 'CONFIG',
        uc: '12345',
        os: '67890',
        data: '2026-12-16',
        action: 'enviando o email',
        message: 'SMTP_FROM inválido ou não configurado.',
      });
    } finally {
      process.env.SMTP_FROM = previousFrom;
      delete process.env.URL;
      vi.unstubAllGlobals();
    }
  });

  it('envia UC, OS, data e mensagem no alerta de coordenadas rejeitadas', async () => {
    process.env.URL = 'https://example.com';
    const fetchSpy = vi.fn().mockResolvedValue({});
    vi.stubGlobal('fetch', fetchSpy);
    try {
      const res = await invoke({
        subject: 's',
        text: 'UC: 123\nCOORDENADAS: coordenada-invalida',
        uc: '12345',
        os: '67890',
        data: '2026-12-16',
      });
      expect(res.statusCode).toBe(400);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
      expect(body).toMatchObject({
        code: 'COORDS_REJECTED',
        uc: '12345',
        os: '67890',
        data: '2026-12-16',
        action: 'enviando o email',
        message: 'Formato de coordenadas inválido. Use -3.12345678,-38.41567890.',
      });
    } finally {
      delete process.env.URL;
      vi.unstubAllGlobals();
    }
  });

  it('envia a mensagem pelo transporte SMTP e retorna sucesso', async () => {
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const transport = getSendTransport();
    const sendMailSpy = vi.spyOn(transport, 'sendMail').mockResolvedValue({ messageId: 'ok' });
    try {
      const res = await invoke({ subject: 'assunto teste', text: 'corpo teste' });
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ success: true });
      expect(sendMailSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'from@example.com',
          to: ['to@example.com'],
          subject: 'assunto teste',
          text: 'corpo teste',
        })
      );
    } finally {
      sendMailSpy.mockRestore();
    }
  });

  it('grava uma linha no histórico somente depois do envio confirmado', async () => {
    process.env.HISTORY_SHEET_URL = 'https://script.google.com/macros/s/hist/exec';
    process.env.HISTORY_SHEET_TOKEN = 'token-historico';
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve('ok'),
    });
    vi.stubGlobal('fetch', fetchSpy);
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const transport = getSendTransport();
    const sendMailSpy = vi.spyOn(transport, 'sendMail').mockResolvedValue({ messageId: 'ok' });
    try {
      const res = await invoke({
        subject: 'assunto teste',
        text: 'UC: 12345\r\n\r\nRETORNO  FINAL',
        iniciais: {
          lider: 'Ana',
          parceiro: 'Bia',
          municipio: 'FORTALEZA',
          coordenadas: '-3.12345678,-38.41567890',
          uc: '12345',
          os: '67890',
          notificado: 'SIM',
          placa: 'RIE0D84',
          data: '2026-12-26',
          hora_inicio: '08:00',
          hora_fim: '09:00',
          'tipo-ordem': 'VISTORIA DA UC',
        },
      });
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ success: true });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0][0]).toBe('https://script.google.com/macros/s/hist/exec');
      expect(JSON.parse(fetchSpy.mock.calls[0][1].body)).toEqual({
        token: 'token-historico',
        row: [
          'Ana',
          'Bia',
          'FORTALEZA',
          '-3.12345678,-38.41567890',
          '12345',
          '67890',
          'SIM',
          'RIE0D84',
          '26/12/2026',
          '08:00',
          '09:00',
          'VISTORIA DA UC',
          'UC: 12345 RETORNO FINAL',
        ],
      });
    } finally {
      sendMailSpy.mockRestore();
      vi.unstubAllGlobals();
      delete process.env.HISTORY_SHEET_URL;
      delete process.env.HISTORY_SHEET_TOKEN;
    }
  });

  it('não tenta gravar histórico quando o envio consome quase todo o tempo da função', async () => {
    process.env.HISTORY_SHEET_URL = 'https://script.google.com/macros/s/hist/exec';
    process.env.HISTORY_SHEET_TOKEN = 'token-historico';
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve('ok'),
    });
    vi.stubGlobal('fetch', fetchSpy);
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const transport = getSendTransport();
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1000);
    const sendMailSpy = vi.spyOn(transport, 'sendMail').mockImplementation(() => {
      nowSpy.mockReturnValue(9000);
      return Promise.resolve({ messageId: 'ok' });
    });
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const res = await invoke({
        subject: 'assunto teste',
        text: 'corpo teste',
        iniciais: { uc: '12345' },
      });
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ success: true });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      nowSpy.mockRestore();
      logSpy.mockRestore();
      sendMailSpy.mockRestore();
      vi.unstubAllGlobals();
      delete process.env.HISTORY_SHEET_URL;
      delete process.env.HISTORY_SHEET_TOKEN;
    }
  });

  it('não grava histórico em validação rejeitada nem em falha do SMTP', async () => {
    process.env.HISTORY_SHEET_URL = 'https://script.google.com/macros/s/hist/exec';
    process.env.HISTORY_SHEET_TOKEN = 'token-historico';
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchSpy);
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const transport = getSendTransport();
    const sendMailSpy = vi
      .spyOn(transport, 'sendMail')
      .mockRejectedValue(Object.assign(new Error('socket timeout'), { code: 'ETIMEDOUT' }));
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const invalid = await invoke({ text: 'corpo sem assunto', iniciais: { uc: '12345' } });
      expect(invalid.statusCode).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();

      const failed = await invoke({
        subject: 'assunto teste',
        text: 'corpo teste',
        iniciais: { uc: '12345' },
      });
      expect(failed.statusCode).toBe(500);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      sendMailSpy.mockRestore();
      vi.unstubAllGlobals();
      delete process.env.HISTORY_SHEET_URL;
      delete process.env.HISTORY_SHEET_TOKEN;
    }
  });

  it('mantém a resposta de sucesso quando a gravação no histórico falha', async () => {
    process.env.HISTORY_SHEET_URL = 'https://script.google.com/macros/s/hist/exec';
    process.env.HISTORY_SHEET_TOKEN = 'token-historico';
    const fetchSpy = vi.fn().mockRejectedValue(new Error('planilha fora do ar'));
    vi.stubGlobal('fetch', fetchSpy);
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const transport = getSendTransport();
    const sendMailSpy = vi.spyOn(transport, 'sendMail').mockResolvedValue({ messageId: 'ok' });
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const res = await invoke({
        subject: 'assunto teste',
        text: 'corpo teste',
        iniciais: { uc: '12345' },
      });
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ success: true });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const logs = logSpy.mock.calls.map(call => call[0]).join('\n');
      expect(logs).toContain('HISTORY_SHEET_FAILED');
      expect(logs).not.toContain('token-historico');
      expect(logs).not.toContain('planilha fora do ar');
    } finally {
      logSpy.mockRestore();
      sendMailSpy.mockRestore();
      vi.unstubAllGlobals();
      delete process.env.HISTORY_SHEET_URL;
      delete process.env.HISTORY_SHEET_TOKEN;
    }
  });

  it('envia para email_admin quando a sessão é da matrícula admin', async () => {
    process.env.MATRICULA_ADMIN = '654321';
    process.env.email_admin = 'admin@example.com';
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const transport = getSendTransport();
    const sendMailSpy = vi.spyOn(transport, 'sendMail').mockResolvedValue({ messageId: 'ok' });
    try {
      const res = await invoke(
        { subject: 'teste admin', text: 'corpo teste' },
        { cookie: adminCookie }
      );
      expect(res.statusCode).toBe(200);
      expect(sendMailSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'from@example.com',
          to: ['admin@example.com'],
        })
      );
    } finally {
      sendMailSpy.mockRestore();
      delete process.env.MATRICULA_ADMIN;
      process.env.email_admin = '';
    }
  });

  it('recusa o envio admin quando email_admin não está configurado', async () => {
    process.env.MATRICULA_ADMIN = '654321';
    process.env.email_admin = '';
    try {
      const res = await invoke(
        { subject: 'teste admin', text: 'corpo teste' },
        { cookie: adminCookie }
      );
      expect(res.statusCode).toBe(500);
      expect(JSON.parse(res.body).error).toMatch(/email_admin/);
    } finally {
      delete process.env.MATRICULA_ADMIN;
    }
  });

  it('marca falha do envio SMTP como ambígua para não induzir reenvio duplicado', async () => {
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const transport = getSendTransport();
    const sendMailSpy = vi
      .spyOn(transport, 'sendMail')
      .mockRejectedValue(Object.assign(new Error('socket timeout'), { code: 'ETIMEDOUT' }));
    try {
      const res = await invoke({ subject: 'assunto teste', text: 'corpo teste' });
      expect(res.statusCode).toBe(500);
      const body = JSON.parse(res.body);
      expect(body.ambiguous).toBe(true);
      expect(body.error).toMatch(/Erro interno ao enviar o email/);
    } finally {
      sendMailSpy.mockRestore();
    }
  });

  it('keeps the server rule in sync with the client rule', () => {
    const values = [
      '-3.12345678,-38.41567890',
      '-3.1,-38.4',
      '-3.1245, -38.4156',
      '3.1245,-38.4156',
      '-3.1245-38.4156',
      '-3.123456789,-38.4156',
      '-91.12345678,-38.4156789',
      '-3.1245,-180.4156789',
      '-3.1245,-38.4156 ',
      '-3.1245,-38.4156,',
      'abc',
    ];

    values.forEach(value => {
      const serverRejects = findCoordinatesError(`COORDENADAS: ${value}`) !== null;
      expect(serverRejects).toBe(!isValidCoordinates(value));
    });
  });

  it('reutiliza um transporte SMTP com pool entre envios', () => {
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const first = getSendTransport();
    const second = getSendTransport();
    expect(second).toBe(first);
    expect(first.options.pool).toBe(true);
    expect(first.options.maxConnections).toBe(1);
    expect(first.options.maxMessages).toBe(100);
  });

  it('aquece a função sem enviar email quando warm=1', async () => {
    const res = await handler({
      httpMethod: 'GET',
      queryStringParameters: { warm: '1' },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.status).toBe('ok');
    expect(body.warm).toBe(true);
  });
});
