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
delete process.env.ALERT_KEY;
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

const COORDS_LINE = 'COORDENADAS: -3.12345678,-38.41567890';
const VALID_TEXT = `corpo teste\n${COORDS_LINE}`;
const HISTORY_TEXT = `UC: 12345\r\n\r\nRETORNO  FINAL\r\n${COORDS_LINE}`;

const jsonHeaderOf = res => String(res.headers?.['Content-Type'] || '');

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
    const res = await invoke({ subject: 's', text: VALID_TEXT, attachments });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('Máximo de 12 anexos permitido.');
  });

  it('rejeita anexo acima de 8 MB', async () => {
    const { checkAttachment } = require('../netlify/functions/send.cjs');
    const above = 'A'.repeat(Math.ceil(((8 * 1024 * 1024 + 1) * 4) / 3));
    const rejected = checkAttachment({ filename: 'grande.pdf', content: above });
    expect(rejected.attachment).toBeUndefined();
    expect(rejected.bytes).toBeGreaterThan(8 * 1024 * 1024);
    expect(rejected.error).toBe("Anexo 'grande.pdf' excede 8 MB.");

    const content = Buffer.alloc(1024).toString('base64');
    expect(checkAttachment({ filename: 'ok.pdf', content })).toEqual({
      attachment: { filename: 'ok.pdf', content, encoding: 'base64' },
    });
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

  it('returns 400 when the JSON body is not a plain object', async () => {
    for (const body of [null, '[]', '"texto"']) {
      const res = await invoke(body);
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body).error).toBe('Requisição inválida.');
      expect(jsonHeaderOf(res)).toContain('application/json');
    }
  });

  it('returns 400 when the coordinates line is missing from the email body', async () => {
    const res = await invoke({ subject: 's', text: 'UC: 12345\nRETORNO FINAL' });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe(
      'Coordenadas obrigatórias não encontradas no corpo do email.'
    );
  });

  it('responde com Content-Type application/json em todos os caminhos de erro', async () => {
    const tooMany = Array.from({ length: 13 }, (_, i) => ({
      filename: `a${i}.jpg`,
      content: Buffer.from('x').toString('base64'),
    }));
    const previousFrom = process.env.SMTP_FROM;
    const previousTo = process.env.SMTP_TO;
    expect(jsonHeaderOf(await handler({ httpMethod: 'GET' }))).toContain('application/json');
    const responses = [
      await handler({ httpMethod: 'PUT' }),
      await invoke({ subject: 's', text: 't' }, { cookie: '' }),
      await invoke('x'.repeat(11 * 1024 * 1024)),
      await invoke('{nao-json'),
      await invoke(null),
      await invoke({ text: VALID_TEXT }),
      await invoke({ subject: 's' }),
      await invoke({ subject: 's', text: 'sem a linha de coordenadas' }),
      await invoke({ subject: 's', text: 'COORDENADAS: -3.1245, -38.4156' }),
      await invoke({ subject: 's', text: 'COORDENADAS: -91.12345678,-38.4156789' }),
      await invoke({ subject: 's', text: VALID_TEXT, attachments: 'x' }),
      await invoke({ subject: 's', text: VALID_TEXT, attachments: tooMany }),
      await invoke({
        subject: 's',
        text: VALID_TEXT,
        attachments: [{ filename: 'a.jpg', content: 'eA==', encoding: 'utf8' }],
      }),
    ];
    try {
      process.env.SMTP_FROM = '';
      responses.push(await invoke({ subject: 's', text: VALID_TEXT }));
      process.env.SMTP_FROM = previousFrom;
      process.env.SMTP_TO = '';
      responses.push(await invoke({ subject: 's', text: VALID_TEXT }));
      process.env.SMTP_TO = 'invalido';
      responses.push(await invoke({ subject: 's', text: VALID_TEXT }));
      process.env.SMTP_TO = previousTo;
      process.env.MATRICULA_ADMIN = '654321';
      process.env.email_admin = '';
      responses.push(await invoke({ subject: 's', text: VALID_TEXT }, { cookie: adminCookie }));
    } finally {
      process.env.SMTP_FROM = previousFrom;
      process.env.SMTP_TO = previousTo;
      delete process.env.MATRICULA_ADMIN;
      process.env.email_admin = '';
    }
    responses.forEach(res => {
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
      expect(jsonHeaderOf(res)).toContain('application/json');
      expect(() => JSON.parse(res.body)).not.toThrow();
    });
  });

  it('inclui mensagem e registro no alerta de configuração inválida', async () => {
    const previousFrom = process.env.SMTP_FROM;
    process.env.SMTP_FROM = '';
    process.env.URL = 'https://example.com';
    process.env.ALERT_KEY = 'alert-key-test';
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
      delete process.env.ALERT_KEY;
      vi.unstubAllGlobals();
    }
  });

  it('envia UC, OS, data e mensagem no alerta de coordenadas rejeitadas', async () => {
    process.env.URL = 'https://example.com';
    process.env.ALERT_KEY = 'alert-key-test';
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
      delete process.env.ALERT_KEY;
      vi.unstubAllGlobals();
    }
  });

  it('envia a mensagem pelo transporte SMTP e retorna sucesso', async () => {
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const transport = getSendTransport();
    const sendMailSpy = vi.spyOn(transport, 'sendMail').mockResolvedValue({ messageId: 'ok' });
    try {
      const res = await invoke({ subject: 'assunto teste', text: VALID_TEXT });
      expect(res.statusCode).toBe(200);
      expect(jsonHeaderOf(res)).toContain('application/json');
      expect(JSON.parse(res.body)).toEqual({ success: true });
      expect(sendMailSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'from@example.com',
          to: ['to@example.com'],
          subject: 'assunto teste',
          text: VALID_TEXT,
          attachments: [],
        })
      );
    } finally {
      sendMailSpy.mockRestore();
    }
  });

  it('despacha o histórico para a função background somente depois do envio confirmado', async () => {
    process.env.URL = 'https://app.example.com/';
    process.env.ALERT_KEY = 'alert-key-hist';
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 202 });
    vi.stubGlobal('fetch', fetchSpy);
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const transport = getSendTransport();
    const sendMailSpy = vi.spyOn(transport, 'sendMail').mockResolvedValue({ messageId: 'ok' });
    const iniciais = {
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
    };
    try {
      const res = await invoke(
        { subject: 'assunto teste', text: HISTORY_TEXT, iniciais },
        { 'x-nf-request-id': 'req-history-1' }
      );
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ success: true });
      expect(sendMailSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.invocationCallOrder[0]).toBeGreaterThan(
        sendMailSpy.mock.invocationCallOrder[0]
      );
      const [url, options] = fetchSpy.mock.calls[0];
      expect(url).toBe('https://app.example.com/.netlify/functions/history-background');
      expect(options.method).toBe('POST');
      expect(options.headers).toEqual({
        'content-type': 'application/json',
        'x-alert-key': 'alert-key-hist',
      });
      expect(JSON.parse(options.body)).toEqual({
        iniciais,
        review: HISTORY_TEXT,
        requestId: 'req-history-1',
      });
    } finally {
      sendMailSpy.mockRestore();
      vi.unstubAllGlobals();
      delete process.env.URL;
      delete process.env.ALERT_KEY;
    }
  });

  it('ainda despacha o histórico quando o envio lento passa de 7s', async () => {
    process.env.URL = 'https://app.example.com';
    process.env.ALERT_KEY = 'alert-key-hist';
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 202 });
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
      const res = await invoke(
        {
          subject: 'assunto teste',
          text: VALID_TEXT,
          iniciais: { uc: '12345' },
        },
        { 'x-nf-request-id': 'req-history-slow' }
      );
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ success: true });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0][0]).toBe(
        'https://app.example.com/.netlify/functions/history-background'
      );
      expect(JSON.parse(fetchSpy.mock.calls[0][1].body)).toEqual({
        iniciais: { uc: '12345' },
        review: VALID_TEXT,
        requestId: 'req-history-slow',
      });
    } finally {
      nowSpy.mockRestore();
      logSpy.mockRestore();
      sendMailSpy.mockRestore();
      vi.unstubAllGlobals();
      delete process.env.URL;
      delete process.env.ALERT_KEY;
    }
  });

  it('não despacha histórico em validação rejeitada nem em falha do SMTP', async () => {
    process.env.URL = 'https://app.example.com';
    process.env.ALERT_KEY = 'alert-key-hist';
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 202 });
    vi.stubGlobal('fetch', fetchSpy);
    const historyCalls = () =>
      fetchSpy.mock.calls.filter(([url]) =>
        String(url).includes('/.netlify/functions/history-background')
      );
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const transport = getSendTransport();
    const sendMailSpy = vi
      .spyOn(transport, 'sendMail')
      .mockRejectedValue(Object.assign(new Error('socket timeout'), { code: 'ETIMEDOUT' }));
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const invalid = await invoke({ text: 'corpo sem assunto', iniciais: { uc: '12345' } });
      expect(invalid.statusCode).toBe(400);
      expect(historyCalls()).toHaveLength(0);
      expect(fetchSpy).not.toHaveBeenCalled();

      const failed = await invoke({
        subject: 'assunto teste',
        text: VALID_TEXT,
        iniciais: { uc: '12345' },
      });
      expect(failed.statusCode).toBe(500);
      // O alerta de falha do SMTP pode despachar para alert-background;
      // o que não pode acontecer é o despacho do histórico.
      expect(historyCalls()).toHaveLength(0);
    } finally {
      logSpy.mockRestore();
      sendMailSpy.mockRestore();
      vi.unstubAllGlobals();
      delete process.env.URL;
      delete process.env.ALERT_KEY;
    }
  });

  it('mantém a resposta de sucesso quando o despacho do histórico falha', async () => {
    process.env.URL = 'https://app.example.com';
    process.env.ALERT_KEY = 'alert-key-hist';
    const fetchSpy = vi
      .fn()
      .mockRejectedValue(
        new Error('despacho falhou em https://app.example.com com alert-key-hist')
      );
    vi.stubGlobal('fetch', fetchSpy);
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const transport = getSendTransport();
    const sendMailSpy = vi.spyOn(transport, 'sendMail').mockResolvedValue({ messageId: 'ok' });
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const res = await invoke(
        {
          subject: 'assunto teste',
          text: VALID_TEXT,
          iniciais: { uc: '12345' },
        },
        { 'x-nf-request-id': 'req-history-failed' }
      );
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ success: true });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0][0]).toBe(
        'https://app.example.com/.netlify/functions/history-background'
      );
      const entries = logSpy.mock.calls.map(call => JSON.parse(call[0]));
      const failure = entries.find(entry => entry.code === 'HISTORY_SHEET_FAILED');
      expect(failure).toMatchObject({
        level: 'warn',
        code: 'HISTORY_SHEET_FAILED',
        requestId: 'req-history-failed',
        reason: 'dispatch_failed',
        errCode: 'Error',
      });
      const logs = logSpy.mock.calls.map(call => call[0]).join('\n');
      expect(logs).not.toContain('alert-key-hist');
      expect(logs).not.toContain('https://app.example.com');
      expect(logs).not.toContain('despacho falhou');
    } finally {
      logSpy.mockRestore();
      sendMailSpy.mockRestore();
      vi.unstubAllGlobals();
      delete process.env.URL;
      delete process.env.ALERT_KEY;
    }
  });

  it('não despacha histórico sem URL configurada, loga missing_config e responde 200', async () => {
    delete process.env.URL;
    process.env.ALERT_KEY = 'alert-key-hist';
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 202 });
    vi.stubGlobal('fetch', fetchSpy);
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const transport = getSendTransport();
    const sendMailSpy = vi.spyOn(transport, 'sendMail').mockResolvedValue({ messageId: 'ok' });
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const res = await invoke(
        {
          subject: 'assunto teste',
          text: VALID_TEXT,
          iniciais: { uc: '12345' },
        },
        { 'x-nf-request-id': 'req-history-no-url' }
      );
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ success: true });
      expect(fetchSpy).not.toHaveBeenCalled();
      const entries = logSpy.mock.calls.map(call => JSON.parse(call[0]));
      const failure = entries.find(entry => entry.code === 'HISTORY_SHEET_FAILED');
      expect(failure).toMatchObject({
        level: 'warn',
        code: 'HISTORY_SHEET_FAILED',
        requestId: 'req-history-no-url',
        reason: 'missing_config',
        field: 'URL',
      });
      const logs = logSpy.mock.calls.map(call => call[0]).join('\n');
      expect(logs).not.toContain('alert-key-hist');
    } finally {
      logSpy.mockRestore();
      sendMailSpy.mockRestore();
      vi.unstubAllGlobals();
      delete process.env.ALERT_KEY;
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
        { subject: 'teste admin', text: VALID_TEXT },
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
        { subject: 'teste admin', text: VALID_TEXT },
        { cookie: adminCookie }
      );
      expect(res.statusCode).toBe(500);
      expect(JSON.parse(res.body).error).toMatch(/email_admin/);
    } finally {
      delete process.env.MATRICULA_ADMIN;
    }
  });

  it('envia ao SMTP somente os campos permitidos do anexo', async () => {
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const transport = getSendTransport();
    const sendMailSpy = vi.spyOn(transport, 'sendMail').mockResolvedValue({ messageId: 'ok' });
    const content = Buffer.from('conteudo').toString('base64');
    try {
      const res = await invoke({
        subject: 'assunto teste',
        text: VALID_TEXT,
        attachments: [
          {
            filename: '../../etc/passwd 1.jpg',
            content,
            contentType: 'image/jpeg',
            path: '/etc/passwd',
            href: 'http://169.254.169.254/latest/meta-data',
            raw: 'From: x\r\n\r\ncorpo',
            headers: { 'X-Injetado': '1' },
            cid: 'cid-injetado',
            contentDisposition: 'inline',
            extra: 'ignorado',
          },
          {
            filename: 'relatorio.pdf',
            content,
            contentType: 'text/html',
          },
        ],
      });
      expect(res.statusCode).toBe(200);
      const sent = sendMailSpy.mock.calls[0][0];
      expect(sent.attachments).toEqual([
        {
          filename: '.._.._etc_passwd_1.jpg',
          content,
          encoding: 'base64',
          contentType: 'image/jpeg',
        },
        { filename: 'relatorio.pdf', content, encoding: 'base64' },
      ]);
      const serialized = JSON.stringify(sent.attachments);
      expect(serialized).not.toContain('/etc/passwd');
      expect(serialized).not.toContain('169.254.169.254');
      expect(serialized).not.toContain('X-Injetado');
      expect(serialized).not.toContain('cid-injetado');
      expect(serialized).not.toContain('inline');
      expect(sent.disableFileAccess).toBe(true);
      expect(sent.disableUrlAccess).toBe(true);
    } finally {
      sendMailSpy.mockRestore();
    }
  });

  it('recusa anexo com encoding diferente de base64', async () => {
    const res = await invoke({
      subject: 'assunto teste',
      text: VALID_TEXT,
      attachments: [{ filename: 'a.jpg', content: 'eA==', encoding: 'utf8' }],
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('Anexo inválido.');
  });

  it('marca falha do envio SMTP como ambígua para não induzir reenvio duplicado', async () => {
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const transport = getSendTransport();
    const sendMailSpy = vi
      .spyOn(transport, 'sendMail')
      .mockRejectedValue(Object.assign(new Error('socket timeout'), { code: 'ETIMEDOUT' }));
    try {
      const res = await invoke({ subject: 'assunto teste', text: VALID_TEXT });
      expect(res.statusCode).toBe(500);
      const body = JSON.parse(res.body);
      expect(body.ambiguous).toBe(true);
      expect(body.error).toMatch(/Erro interno ao enviar o email/);
    } finally {
      sendMailSpy.mockRestore();
    }
  });

  it('não marca como ambíguas as falhas de SMTP comprovadamente anteriores ao envio', async () => {
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const transport = getSendTransport();
    for (const code of ['EAUTH', 'ECONNECTION', 'EDNS', 'EENVELOPE', 'EPROTOCOL']) {
      const sendMailSpy = vi
        .spyOn(transport, 'sendMail')
        .mockRejectedValue(Object.assign(new Error('falha antes de enviar'), { code }));
      try {
        const res = await invoke({ subject: 'assunto teste', text: VALID_TEXT });
        expect(res.statusCode).toBe(500);
        const body = JSON.parse(res.body);
        expect(body.ambiguous).toBeUndefined();
        expect(body.error).toMatch(/Erro interno ao enviar o email/);
        expect(jsonHeaderOf(res)).toContain('application/json');
      } finally {
        sendMailSpy.mockRestore();
      }
    }
  });

  it('marca como ambíguas falhas tardias e erros sem código de SMTP', async () => {
    const { getSendTransport } = require('../netlify/functions/smtp-transport.cjs');
    const transport = getSendTransport();
    const failures = [
      ...['ETIMEDOUT', 'ESOCKET', 'ECONNRESET', 'EPIPE', 'EMESSAGE'].map(code =>
        Object.assign(new Error('falha durante o envio'), { code })
      ),
      new Error('falha sem código'),
    ];
    for (const failure of failures) {
      const sendMailSpy = vi.spyOn(transport, 'sendMail').mockRejectedValue(failure);
      try {
        const res = await invoke({ subject: 'assunto teste', text: VALID_TEXT });
        expect(res.statusCode).toBe(500);
        expect(JSON.parse(res.body).ambiguous).toBe(true);
        expect(jsonHeaderOf(res)).toContain('application/json');
      } finally {
        sendMailSpy.mockRestore();
      }
    }
  });

  it('keeps the server rule in sync with the client rule', () => {
    const values = [
      '-3.12345678,-38.41567890',
      '-3.1,-38.4',
      '-12.12345678,-138.41567890',
      '-3.12345678,-8.41567890',
      '-3.1245, -38.4156',
      '3.1245,-38.4156',
      '-3.1245-38.4156',
      '-3.123456789,-38.4156',
      '-123.12345678,-38.4156789',
      '-3.1245,-1234.4156789',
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
