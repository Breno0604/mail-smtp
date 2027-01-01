import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { handler } = require('../netlify/functions/alert-background.cjs');

let logSpy;

beforeEach(() => {
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  delete process.env.EMAIL_ADMIN;
  process.env.ALERT_KEY = 'secret-key';
  process.env.SMTP_PASS = 'smtp-pass-should-not-match';
  process.env.SMTP_FROM = 'from@example.com';
  process.env.email_admin = '';
  delete process.env.URL;
});

afterEach(() => {
  vi.restoreAllMocks();
});

const event = (body, headers = {}) => ({
  httpMethod: 'POST',
  headers,
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

describe('netlify/functions/alert-background.cjs', () => {
  it('returns 401 without key', async () => {
    const res = await handler(event({ code: 'CONFIG' }));
    expect(res.statusCode).toBe(401);
  });

  it('returns 401 with wrong key', async () => {
    const res = await handler(event({ code: 'CONFIG' }, { 'x-alert-key': 'wrong' }));
    expect(res.statusCode).toBe(401);
  });

  it('returns 401 when ALERT_KEY is missing (does not fall back to SMTP_PASS)', async () => {
    delete process.env.ALERT_KEY;
    const res = await handler(
      event({ code: 'CONFIG' }, { 'x-alert-key': 'smtp-pass-should-not-match' })
    );
    expect(res.statusCode).toBe(401);
  });

  it('returns 202 with ALERT_KEY when configured', async () => {
    process.env.ALERT_KEY = 'dedicated-alert-key';
    const wrong = await handler(event({ code: 'CONFIG' }, { 'x-alert-key': 'secret-key' }));
    expect(wrong.statusCode).toBe(401);

    const ok = await handler(event({ code: 'CONFIG' }, { 'x-alert-key': 'dedicated-alert-key' }));
    expect(ok.statusCode).toBe(202);
  });

  it('returns 202 with correct key and unknown code', async () => {
    const res = await handler(event({ code: 'UNKNOWN_CODE_XYZ' }, { 'x-alert-key': 'secret-key' }));
    expect(res.statusCode).toBe(202);
  });

  it('returns 202 with correct key and valid code when admin email is empty', async () => {
    await expect(
      handler(event({ code: 'CONFIG' }, { 'x-alert-key': 'secret-key' }))
    ).resolves.toMatchObject({ statusCode: 202 });
  });

  it('returns 202 for malformed body', async () => {
    const res = await handler(event('{malformed', { 'x-alert-key': 'secret-key' }));
    expect(res.statusCode).toBe(202);
  });

  it('returns 405 for non-POST', async () => {
    const res = await handler({ httpMethod: 'GET', headers: {}, body: '' });
    expect(res.statusCode).toBe(405);
  });

  it('logs sanitized server alert details and record context with the reference', async () => {
    await handler(
      event(
        {
          code: 'SMTP_EAUTH',
          requestId: 'req-1',
          uc: '12345',
          os: '67890',
          data: '2026-12-16',
          action: 'enviando o email',
          errCode: 'EAUTH',
          message: 'falha\nx',
          durMs: 12,
          bytes: 34,
          attachments: 2,
          text: 'SECRET_TEXT',
        },
        { 'x-alert-key': 'secret-key', 'x-nf-request-id': 'nf-background-1' }
      )
    );

    const logged = logSpy.mock.calls
      .map(call => JSON.parse(call[0]))
      .find(entry => entry.code === 'SERVER_ALERT');
    expect(logged).toMatchObject({
      level: 'error',
      code: 'SERVER_ALERT',
      alertCode: 'SMTP_EAUTH',
      requestId: 'req-1',
      uc: '12345',
      os: '67890',
      data: '2026-12-16',
      action: 'enviando o email',
      errCode: 'EAUTH',
      message: 'falha x',
      durMs: 12,
      bytes: 34,
      attachments: 2,
    });
    expect(JSON.stringify(logged)).not.toContain('SECRET');
  });
});
