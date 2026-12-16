import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  adminEmails,
  buildAlert,
  classifySmtpError,
  createThrottle,
  createTransport,
  notifyServerError,
  safeEqual,
  sendAlert,
} = require('../netlify/functions/alerting.cjs');

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  // No Windows email_admin/EMAIL_ADMIN são o mesmo slot: deletar o fallback antes de definir.
  delete process.env.EMAIL_ADMIN;
  process.env.SMTP_FROM = 'from@example.com';
  process.env.email_admin = 'admin@example.com';
  delete process.env.URL;
  process.env.SMTP_PASS = 'secret-pass';
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.email_admin;
  delete process.env.EMAIL_ADMIN;
  delete process.env.URL;
  delete process.env.SMTP_FROM;
  delete process.env.SMTP_PASS;
});

describe('createThrottle', () => {
  it('blocks same code within cooldown and allows another code', () => {
    let now = 1000000;
    const throttle = createThrottle(() => now);
    expect(throttle.allow('SMTP_EAUTH')).toBe(true);
    expect(throttle.allow('SMTP_EAUTH')).toBe(false);
    expect(throttle.allow('CONFIG')).toBe(true);
    now += 1000;
    expect(throttle.allow('SMTP_EAUTH')).toBe(false);
  });

  it('allows same code again after 30 minutes', () => {
    let now = 1000000;
    const throttle = createThrottle(() => now);
    expect(throttle.allow('SMTP_EAUTH')).toBe(true);
    now += 29 * 60 * 1000;
    expect(throttle.allow('SMTP_EAUTH')).toBe(false);
    now += 60 * 1000;
    expect(throttle.allow('SMTP_EAUTH')).toBe(true);
  });

  it('blocks the 6th send within the same hour', () => {
    const now = 1000000;
    const throttle = createThrottle(() => now);
    expect(throttle.allow('SMTP_EAUTH')).toBe(true);
    expect(throttle.allow('CONFIG')).toBe(true);
    expect(throttle.allow('UNEXPECTED')).toBe(true);
    expect(throttle.allow('COORDS_REJECTED')).toBe(true);
    expect(throttle.allow('SMTP_ECONNECTION')).toBe(true);
    expect(throttle.allow('SMTP_ETIMEDOUT')).toBe(false);
  });
});

describe('adminEmails', () => {
  it('returns two valid emails', () => {
    process.env.email_admin = ' admin@example.com , other@example.com ';
    expect(adminEmails()).toEqual(['admin@example.com', 'other@example.com']);
  });

  it('filters invalid emails', () => {
    process.env.email_admin = 'admin@example.com, invalido, other@example.com, sem-arroba';
    expect(adminEmails()).toEqual(['admin@example.com', 'other@example.com']);
  });

  it('cuts at three emails and removes duplicates', () => {
    process.env.email_admin =
      'a@example.com,a@example.com,b@example.com,c@example.com,d@example.com';
    expect(adminEmails()).toEqual(['a@example.com', 'b@example.com', 'c@example.com']);
  });

  it('returns empty array when empty', () => {
    process.env.email_admin = '';
    expect(adminEmails()).toEqual([]);
  });
});

describe('buildAlert', () => {
  it('never includes forbidden details fields', () => {
    const alert = buildAlert({
      code: 'CONFIG',
      origin: 'servidor',
      details: {
        text: 'SECRET_TEXT_XYZ',
        subject: 'SECRET_SUBJECT_XYZ',
        to: 'secret-to@example.com',
        attachments: 'SECRET_ATTACHMENT_XYZ',
        uc: 'SECRET_UC_123',
      },
    });
    expect(alert.subject).toBe('[mail-mvp][ALERTA] CONFIG');
    expect(alert.text).not.toContain('SECRET_TEXT_XYZ');
    expect(alert.text).not.toContain('SECRET_SUBJECT_XYZ');
    expect(alert.text).not.toContain('secret-to@example.com');
    expect(alert.text).not.toContain('SECRET_ATTACHMENT_XYZ');
    expect(alert.text).not.toContain('SECRET_UC_123');
    expect(alert.subject).not.toContain('SECRET_TEXT_XYZ');
  });

  it('sanitizes newlines in message and truncates at 200 chars', () => {
    const alert = buildAlert({
      code: 'UNEXPECTED',
      origin: 'servidor',
      details: { message: `linha1\nlinha2\r\n${'a'.repeat(200)}BBBB` },
    });
    expect(alert.text).toContain('linha1 linha2');
    expect(alert.text).not.toContain('linha1\nlinha2');
    expect(alert.text).not.toContain('BBBB');
    const detailLine = alert.text.split('\n').find(line => line.startsWith('Detalhe:'));
    expect(detailLine).toBeTruthy();
    expect(detailLine.length).toBeLessThanOrEqual('Detalhe: '.length + 200);
  });

  it('includes context fields only when present', () => {
    const alert = buildAlert({
      code: 'SMTP_EAUTH',
      origin: 'servidor',
      details: {
        requestId: 'req-123',
        errCode: 'EAUTH',
        message: 'falhou\nde novo',
        durMs: 123,
        bytes: 456,
        attachments: 2,
        ua: 'BrowserX/1.0',
      },
    });
    expect(alert.text).toContain('Request ID: req-123');
    expect(alert.text).toContain('Erro: EAUTH');
    expect(alert.text).toContain('Detalhe: falhou de novo');
    expect(alert.text).toContain('durMs=123');
    expect(alert.text).toContain('bytes=456');
    expect(alert.text).toContain('anexos=2');
    expect(alert.text).toContain('ua=BrowserX/1.0');
    expect(alert.text.split('\n')[0]).toBe('[mail-mvp] Alerta automático');
    expect(alert.text.split('\n').at(-1)).toContain('Ação: verificar');
  });
});

describe('sendAlert', () => {
  it('sends with fake transport and admin email configured', async () => {
    const transport = { sendMail: vi.fn().mockResolvedValue({}) };
    const alert = buildAlert({ code: 'CONFIG', origin: 'servidor' });
    await expect(sendAlert(alert, { transport })).resolves.toBe(true);
    expect(transport.sendMail).toHaveBeenCalledTimes(1);
    const arg = transport.sendMail.mock.calls[0][0];
    expect(arg.to).toEqual(['admin@example.com']);
    expect(arg.from).toBe('from@example.com');
    expect(arg.subject).toBe(alert.subject);
    expect(arg.text).toBe(alert.text);
  });

  it('returns false without calling sendMail when admin email is empty', async () => {
    process.env.email_admin = '';
    const transport = { sendMail: vi.fn().mockResolvedValue({}) };
    const alert = buildAlert({ code: 'CONFIG', origin: 'servidor' });
    await expect(sendAlert(alert, { transport })).resolves.toBe(false);
    expect(transport.sendMail).not.toHaveBeenCalled();
  });

  it('returns false without throwing when transport rejects', async () => {
    const error = new Error('auth failed');
    error.code = 'EAUTH';
    const transport = { sendMail: vi.fn().mockRejectedValue(error) };
    const alert = buildAlert({ code: 'CONFIG', origin: 'servidor' });
    await expect(sendAlert(alert, { transport })).resolves.toBe(false);
  });
});

describe('classifySmtpError', () => {
  it('maps known SMTP codes', () => {
    const error = new Error('auth');
    error.code = 'EAUTH';
    expect(classifySmtpError(error)).toBe('SMTP_EAUTH');
  });

  it('maps unknown codes to UNEXPECTED', () => {
    const error = new Error('weird');
    error.code = 'EWHATEVER';
    expect(classifySmtpError(error)).toBe('UNEXPECTED');
  });

  it('maps errors without code to UNEXPECTED', () => {
    expect(classifySmtpError(new Error('no code'))).toBe('UNEXPECTED');
    expect(classifySmtpError(null)).toBe('UNEXPECTED');
    expect(classifySmtpError(undefined)).toBe('UNEXPECTED');
  });
});

describe('createTransport', () => {
  it('includes SMTP timeouts in options', () => {
    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_PORT = '465';
    process.env.SMTP_USER = 'user';
    process.env.SMTP_PASS = 'pass';
    const transport = createTransport();
    expect(transport.options.connectionTimeout).toBe(4000);
    expect(transport.options.greetingTimeout).toBe(4000);
    expect(transport.options.socketTimeout).toBe(8000);
  });
});

describe('notifyServerError', () => {
  it('returns false without URL', async () => {
    const fetchFn = vi.fn().mockResolvedValue({});
    await expect(
      notifyServerError({ code: 'CONFIG', requestId: 'r1' }, { fetch: fetchFn })
    ).resolves.toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('posts to alert-background with x-alert-key header', async () => {
    process.env.URL = 'https://example.com/';
    const fetchFn = vi.fn().mockResolvedValue({});
    await expect(
      notifyServerError({ code: 'CONFIG', requestId: 'r1' }, { fetch: fetchFn })
    ).resolves.toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, options] = fetchFn.mock.calls[0];
    expect(url).toBe('https://example.com/.netlify/functions/alert-background');
    expect(options.method).toBe('POST');
    expect(options.headers['x-alert-key']).toBe('secret-pass');
    expect(JSON.parse(options.body).code).toBe('CONFIG');
  });

  it('returns false without fetch for code outside allowlist', async () => {
    process.env.URL = 'https://example.com';
    const fetchFn = vi.fn().mockResolvedValue({});
    await expect(
      notifyServerError({ code: 'NOT_ALLOWED', requestId: 'r1' }, { fetch: fetchFn })
    ).resolves.toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('safeEqual', () => {
  it('returns false for empty strings', () => {
    expect(safeEqual('', '')).toBe(false);
    expect(safeEqual('abc', '')).toBe(false);
  });

  it('compares equal and different non-empty strings', () => {
    expect(safeEqual('secret', 'secret')).toBe(true);
    expect(safeEqual('secret', 'secrex')).toBe(false);
    expect(safeEqual('secret', 'sec')).toBe(false);
  });
});
