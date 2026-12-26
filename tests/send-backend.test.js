// tests/send-backend.test.js
// Contract tests for the netlify/functions/send.cjs backend.
// Covers validation paths plus the SMTP send success/failure paths with a
// stubbed transport (never opens a real SMTP connection).
import { describe, it, beforeAll, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import { isValidCoordinates } from '../scripts/utils.js';

const require = createRequire(import.meta.url);
const { findCoordinatesError } = require('../netlify/functions/validate-coordinates.cjs');

beforeAll(() => {
  process.env.SMTP_FROM = 'from@example.com';
  process.env.SMTP_TO = 'to@example.com';
  process.env.SMTP_HOST = 'smtp.example.com';
  process.env.SMTP_PORT = '465';
  process.env.SMTP_USER = 'user';
  process.env.SMTP_PASS = 'pass';
  delete process.env.URL;
  process.env.email_admin = '';
});

const { handler } = await import('../netlify/functions/send.cjs');

const invoke = body =>
  handler({ httpMethod: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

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
        expect.objectContaining({ subject: 'assunto teste', text: 'corpo teste' })
      );
    } finally {
      sendMailSpy.mockRestore();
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
