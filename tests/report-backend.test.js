import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { handler } = require('../netlify/functions/report.cjs');

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  delete process.env.EMAIL_ADMIN;
  process.env.SMTP_FROM = 'from@example.com';
  process.env.email_admin = '';
  delete process.env.URL;
});

afterEach(() => {
  vi.restoreAllMocks();
});

const event = (body, httpMethod = 'POST') => ({
  httpMethod,
  headers: {},
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

describe('netlify/functions/report.cjs', () => {
  it('returns 405 for GET', async () => {
    const res = await handler(event('', 'GET'));
    expect(res.statusCode).toBe(405);
  });

  it('returns 204 for unknown code', async () => {
    const res = await handler(event({ code: 'CONFIG' }));
    expect(res.statusCode).toBe(204);
  });

  it('returns 204 for body over 2 KB', async () => {
    const res = await handler(event({ code: 'SEND_NETWORK', ua: 'x'.repeat(3000) }));
    expect(res.statusCode).toBe(204);
  });

  it('returns 204 for malformed JSON', async () => {
    const res = await handler(event('{malformed'));
    expect(res.statusCode).toBe(204);
  });

  it('returns 204 without throwing for valid code when admin email is empty', async () => {
    await expect(handler(event({ code: 'SEND_NETWORK', ms: 12 }))).resolves.toMatchObject({
      statusCode: 204,
    });
  });

  it('returns 204 for non-string code', async () => {
    const res = await handler(event({ code: 123 }));
    expect(res.statusCode).toBe(204);
  });
});
