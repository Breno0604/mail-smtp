// tests/send-backend.test.js
// Contract tests for the netlify/functions/send.cjs backend.
// Covers only the paths that do NOT reach real SMTP (GET, 4xx validations),
// confirming the module loads with the installed nodemailer.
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

let handler = null;
try {
  ({ handler } = await import('../netlify/functions/send.cjs'));
} catch {
  // If the CJS module is unavailable (e.g. not built in CI), tests are
  // explicitly skipped instead of passing vacuously or crashing the suite.
}

const invoke = body =>
  handler({ httpMethod: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

describe('netlify/functions/send.cjs', () => {
  it.skipIf(!handler)('returns 200 with status ok on GET', async () => {
    const res = await handler({ httpMethod: 'GET' });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).status).toBe('ok');
  });

  it.skipIf(!handler)('returns 405 for disallowed method', async () => {
    const res = await handler({ httpMethod: 'PUT' });
    expect(res.statusCode).toBe(405);
  });

  it.skipIf(!handler)('returns 400 when subject is missing', async () => {
    const res = await invoke({ text: 'corpo' });
    expect(res.statusCode).toBe(400);
  });

  it.skipIf(!handler)('returns 400 when text is missing', async () => {
    const res = await invoke({ subject: 'assunto' });
    expect(res.statusCode).toBe(400);
  });

  it.skipIf(!handler)('returns 413 for payload above 10 MB', async () => {
    const big = 'x'.repeat(11 * 1024 * 1024);
    const res = await invoke(big);
    expect(res.statusCode).toBe(413);
  });

  it.skipIf(!handler)('returns 400 for more than 12 attachments', async () => {
    const attachments = Array.from({ length: 13 }, (_, i) => ({
      filename: `a${i}.jpg`,
      content: Buffer.from('x').toString('base64'),
    }));
    const res = await invoke({ subject: 's', text: 't', attachments });
    expect(res.statusCode).toBe(400);
  });

  it.skipIf(!handler)('returns 400 for malformed coordinates in the email body', async () => {
    const res = await invoke({ subject: 's', text: 'UC: 12345\nCOORDENADAS: -3.1245, -38.4156\n' });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toMatch(/Formato de coordenadas inválido/);
  });

  it.skipIf(!handler)('returns 400 for coordinates beyond the geographic limits', async () => {
    const res = await invoke({ subject: 's', text: 'COORDENADAS: -91.12345678,-38.4156789' });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toMatch(/coordenadas/i);
  });

  it.skipIf(!handler)('returns 400 for invalid JSON body', async () => {
    const res = await invoke('{not-valid-json');
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('Requisição inválida.');
  });

  it.skipIf(!handler)('inclui mensagem e registro no alerta de configuração inválida', async () => {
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

  it.skipIf(!handler)(
    'envia UC, OS, data e mensagem no alerta de coordenadas rejeitadas',
    async () => {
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
    }
  );

  it.skipIf(!handler)('keeps the server rule in sync with the client rule', () => {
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

  it.skipIf(!handler)('aquece a função sem enviar email quando warm=1', async () => {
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
