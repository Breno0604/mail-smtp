import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { handler } = require('../netlify/functions/report.cjs');

const reportPath = require.resolve('../netlify/functions/report.cjs');

// O limite por IP vive no estado do módulo: recarregar isola cada caso de teste.
function freshHandler() {
  delete require.cache[reportPath];
  return require(reportPath).handler;
}

let logSpy;

beforeEach(() => {
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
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

  it('logs client alert details and record context with the request reference', async () => {
    await handler({
      httpMethod: 'POST',
      headers: { 'x-nf-request-id': 'nf-report-1' },
      body: JSON.stringify({
        code: 'SEND_TIMEOUT',
        uc: '12345',
        os: '67890',
        data: '2026-12-16',
        action: 'aguardando a resposta do envio',
        message: 'O servidor não retornou uma resposta válida.',
        errCode: 'HTTP_502',
        ms: 1500,
        bytes: 2500,
        ua: 'Mozilla/5.0 (Linux; Android 13) Chrome/120.0 Mobile',
        text: 'SECRET_TEXT',
        subject: 'SECRET_SUBJECT',
      }),
    });

    const logged = logSpy.mock.calls
      .map(call => JSON.parse(call[0]))
      .find(entry => entry.code === 'CLIENT_ALERT');
    expect(logged).toMatchObject({
      level: 'error',
      code: 'CLIENT_ALERT',
      alertCode: 'SEND_TIMEOUT',
      requestId: 'nf-report-1',
      uc: '12345',
      os: '67890',
      data: '2026-12-16',
      action: 'aguardando a resposta do envio',
      message: 'O servidor não retornou uma resposta válida.',
      errCode: 'HTTP_502',
      durMs: 1500,
      bytes: 2500,
    });
    expect(logged.ua).toContain('Chrome');
    expect(JSON.stringify(logged)).not.toContain('SECRET');
  });

  it('uses the reference number sent in the payload when present', async () => {
    await handler(event({ code: 'SEND_SLOW', requestId: 'req-do-envio' }));

    const logged = logSpy.mock.calls
      .map(call => JSON.parse(call[0]))
      .find(entry => entry.code === 'CLIENT_ALERT');
    expect(logged.requestId).toBe('req-do-envio');
  });

  it('logs legacy SEND_SLOW and suppresses its email, returning 204', async () => {
    const res = await handler(
      event({
        code: 'SEND_SLOW',
        requestId: 'req-slow-legado',
        ms: 7000,
        action: 'enviando o email',
      })
    );

    expect(res.statusCode).toBe(204);
    const entries = logSpy.mock.calls.map(call => JSON.parse(call[0]));
    expect(entries).toContainEqual(
      expect.objectContaining({
        code: 'CLIENT_ALERT',
        alertCode: 'SEND_SLOW',
        requestId: 'req-slow-legado',
        durMs: 7000,
      })
    );
    expect(entries).toContainEqual(
      expect.objectContaining({
        code: 'ALERT_EMAIL_SUPPRESSED',
        alertCode: 'SEND_SLOW',
        reason: 'log_only',
      })
    );
    expect(entries.some(entry => entry.code === 'ALERT_SENT')).toBe(false);
    expect(entries.some(entry => entry.code === 'ALERT_FAILED')).toBe(false);
    expect(entries.some(entry => entry.code === 'ADMIN_EMAIL_INVALID')).toBe(false);
  });

  it('suppresses repeated APP_ERROR with same signature but logs a different one', async () => {
    const first = {
      code: 'APP_ERROR',
      errCode: 'InvalidStateError',
      message: 'The database is closed',
      requestId: 'req-app-1',
    };
    await handler(event(first));
    await handler(event({ ...first, requestId: 'req-app-2' }));
    await handler(
      event({
        code: 'APP_ERROR',
        errCode: 'TypeError',
        message: 'Cannot read properties of undefined',
        requestId: 'req-app-3',
      })
    );

    const appLogs = logSpy.mock.calls
      .map(call => JSON.parse(call[0]))
      .filter(entry => entry.code === 'CLIENT_ALERT' && entry.alertCode === 'APP_ERROR');
    expect(appLogs.map(entry => entry.requestId)).toEqual(['req-app-1', 'req-app-3']);
  });
});

describe('netlify/functions/report.cjs — limite por IP', () => {
  let post;

  beforeEach(() => {
    const freshReport = freshHandler();
    post = (body, ip) =>
      freshReport({
        httpMethod: 'POST',
        headers: ip ? { 'x-nf-client-connection-ip': ip } : {},
        body: JSON.stringify(body),
      });
  });

  it('drops the 11th report from the same IP without logging or email', async () => {
    for (let i = 0; i < 10; i += 1) {
      await post({ code: 'SEND_SLOW', requestId: `same-ip-${i}` }, '203.0.113.10');
    }
    logSpy.mockClear();

    const res = await post({ code: 'SEND_NETWORK', requestId: 'same-ip-11' }, '203.0.113.10');

    expect(res.statusCode).toBe(204);
    expect(logSpy).not.toHaveBeenCalled();
  });

  it('keeps accepting reports from a different IP after one IP is limited', async () => {
    for (let i = 0; i < 10; i += 1) {
      await post({ code: 'SEND_SLOW', requestId: `flood-${i}` }, '203.0.113.20');
    }
    logSpy.mockClear();

    const res = await post({ code: 'SEND_NETWORK', requestId: 'other-ip-1' }, '203.0.113.21');

    expect(res.statusCode).toBe(204);
    const entries = logSpy.mock.calls.map(call => JSON.parse(call[0]));
    expect(entries).toContainEqual(
      expect.objectContaining({
        code: 'CLIENT_ALERT',
        alertCode: 'SEND_NETWORK',
        requestId: 'other-ip-1',
      })
    );
  });

  it('counts requests without IP headers in the same bucket', async () => {
    for (let i = 0; i < 10; i += 1) {
      await post({ code: 'SEND_SLOW', requestId: `no-header-${i}` });
    }
    logSpy.mockClear();

    const res = await post({ code: 'SEND_NETWORK', requestId: 'no-header-11' });

    expect(res.statusCode).toBe(204);
    expect(logSpy).not.toHaveBeenCalled();
  });

  it('uses the last x-forwarded-for segment as the client IP', async () => {
    const freshReport = freshHandler();
    const postForwarded = (body, forwarded) =>
      freshReport({
        httpMethod: 'POST',
        headers: forwarded ? { 'x-forwarded-for': forwarded } : {},
        body: JSON.stringify(body),
      });
    for (let i = 0; i < 10; i += 1) {
      await postForwarded(
        { code: 'SEND_SLOW', requestId: `fwd-${i}` },
        '198.51.100.1, 203.0.113.40'
      );
    }
    logSpy.mockClear();

    const blocked = await postForwarded(
      { code: 'SEND_NETWORK', requestId: 'fwd-11' },
      '203.0.113.40'
    );
    expect(blocked.statusCode).toBe(204);
    expect(logSpy).not.toHaveBeenCalled();

    await postForwarded(
      { code: 'SEND_NETWORK', requestId: 'fwd-12' },
      '203.0.113.40, 203.0.113.41'
    );
    const entries = logSpy.mock.calls.map(call => JSON.parse(call[0]));
    expect(entries).toContainEqual(
      expect.objectContaining({ code: 'CLIENT_ALERT', requestId: 'fwd-12' })
    );
  });

  it('limits the log-only path too', async () => {
    for (let i = 0; i < 11; i += 1) {
      const res = await post({ code: 'SEND_SLOW', requestId: `log-only-${i}` }, '203.0.113.30');
      expect(res.statusCode).toBe(204);
    }

    const logged = logSpy.mock.calls
      .map(call => JSON.parse(call[0]))
      .filter(entry => entry.code === 'CLIENT_ALERT' && entry.alertCode === 'SEND_SLOW');
    expect(logged).toHaveLength(10);
    expect(logged.map(entry => entry.requestId)).not.toContain('log-only-10');
  });
});
