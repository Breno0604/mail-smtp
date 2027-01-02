import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  adminEmails,
  buildAlert,
  classifySmtpError,
  createThrottle,
  createTransport,
  extractAlertDetails,
  isLogOnlyCode,
  LOG_ONLY_CODES,
  notifyServerError,
  referenceIdOf,
  safeEqual,
  sendAlert,
  ALLOWED_CODES,
} = require('../netlify/functions/alerting.cjs');

let logSpy;

beforeEach(() => {
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  // No Windows email_admin/EMAIL_ADMIN são o mesmo slot: deletar o fallback antes de definir.
  delete process.env.EMAIL_ADMIN;
  process.env.SMTP_FROM = 'from@example.com';
  process.env.email_admin = 'admin@example.com';
  delete process.env.URL;
  process.env.ALERT_KEY = 'alert-secret';
  process.env.SMTP_PASS = 'secret-pass';
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.email_admin;
  delete process.env.EMAIL_ADMIN;
  delete process.env.URL;
  delete process.env.SMTP_FROM;
  delete process.env.ALERT_KEY;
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

  it('blocks same APP_ERROR signature for 12h but allows a different signature', () => {
    let now = 1000000;
    const throttle = createThrottle(() => now);
    const first = { errCode: 'InvalidStateError', message: 'The database is closed' };
    expect(throttle.allow('APP_ERROR', first)).toBe(true);
    expect(
      throttle.allow('APP_ERROR', {
        errCode: 'invalidstateerror',
        message: '  The   database\nis CLOSED ',
      })
    ).toBe(false);
    expect(
      throttle.allow('APP_ERROR', {
        errCode: 'TypeError',
        message: 'Cannot read properties of undefined',
      })
    ).toBe(true);
    expect(
      throttle.allow('APP_ERROR', { errCode: first.errCode, message: 'Another failure' })
    ).toBe(true);

    now += 11 * 60 * 60 * 1000 + 59 * 60 * 1000;
    expect(throttle.allow('APP_ERROR', first)).toBe(false);

    now += 60 * 1000 + 1;
    expect(throttle.allow('APP_ERROR', first)).toBe(true);
  });

  it('groups APP_ERROR without details under the same empty signature', () => {
    const throttle = createThrottle(() => 1000000);
    expect(throttle.allow('APP_ERROR')).toBe(true);
    expect(throttle.allow('APP_ERROR')).toBe(false);
    expect(throttle.allow('APP_ERROR', { errCode: 'TypeError' })).toBe(true);
  });

  it('keeps the 30 minute cooldown for actionable codes', () => {
    let now = 1000000;
    const throttle = createThrottle(() => now);
    expect(throttle.allow('SEND_NETWORK')).toBe(true);
    now += 29 * 60 * 1000;
    expect(throttle.allow('SEND_NETWORK')).toBe(false);
    now += 60 * 1000 + 1;
    expect(throttle.allow('SEND_NETWORK')).toBe(true);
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
  it('keeps sensitive fields out while including the record context', () => {
    const alert = buildAlert({
      code: 'CONFIG',
      origin: 'servidor',
      details: {
        text: 'SECRET_TEXT_XYZ',
        subject: 'SECRET_SUBJECT_XYZ',
        to: 'secret-to@example.com',
        attachments: [{ filename: 'SECRET_ATTACHMENT_XYZ', content: 'SECRET_CONTENT_XYZ' }],
        uc: '12345',
        os: '67890',
        data: '2026-12-16',
      },
    });
    expect(alert.subject).toBe('[mail-mvp][ALERTA] CONFIG');
    for (const secret of [
      'SECRET_TEXT_XYZ',
      'SECRET_SUBJECT_XYZ',
      'secret-to@example.com',
      'SECRET_ATTACHMENT_XYZ',
      'SECRET_CONTENT_XYZ',
    ]) {
      expect(alert.text).not.toContain(secret);
    }
    expect(alert.text).toContain('UC: 12345');
    expect(alert.text).toContain('OS: 67890');
    expect(alert.text).toContain('Data: 16/12/2026');
    expect(alert.text).toContain('Anexos: 1');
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

  it('sanitizes and truncates record context and action fields', () => {
    const alert = buildAlert({
      code: 'APP_ERROR',
      origin: 'cliente',
      details: {
        uc: `123\n${'9'.repeat(40)}`,
        os: `456\r\n${'8'.repeat(60)}`,
        data: `2026-12-16\nEXTRA`,
        action: `usando\n${'a'.repeat(150)}`,
        errCode: `Type\n${'E'.repeat(120)}`,
        requestId: `req\n${'x'.repeat(150)}`,
      },
    });
    const lines = alert.text.split('\n');
    const lineOf = prefix => lines.find(line => line.startsWith(prefix));
    expect(lineOf('UC:').length).toBeLessThanOrEqual('UC: '.length + 30);
    expect(lineOf('OS:').length).toBeLessThanOrEqual('OS: '.length + 40);
    expect(lineOf('O que estava fazendo:').length).toBeLessThanOrEqual(
      'O que estava fazendo: '.length + 120
    );
    expect(lineOf('Erro:').length).toBeLessThanOrEqual('Erro: '.length + 100);
    expect(lineOf('Referência:').length).toBeLessThanOrEqual('Referência: '.length + 100);
    expect(alert.text).not.toContain('\r');
    expect(lines.some(line => line.startsWith('EXTRA'))).toBe(false);
  });

  it('includes a clear summary, context, device, browser and suggested action', () => {
    const alert = buildAlert({
      code: 'SMTP_EAUTH',
      origin: 'servidor',
      details: {
        requestId: 'req-123',
        uc: '12345',
        os: '67890',
        data: '2026-12-16',
        action: 'enviando o email',
        errCode: 'EAUTH',
        message: 'falhou\nde novo',
        durMs: 123,
        bytes: 456,
        attachments: 2,
        ua: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
      },
    });
    const lines = alert.text.split('\n');
    expect(lines[0]).toBe('[mail-mvp] Alerta automático');
    expect(alert.text).toContain('O que aconteceu: O servidor de e-mail recusou a autenticação.');
    expect(alert.text).toContain('Código: SMTP_EAUTH');
    expect(alert.text).toContain('Referência: req-123');
    expect(alert.text).toContain('UC: 12345');
    expect(alert.text).toContain('OS: 67890');
    expect(alert.text).toContain('Data: 16/12/2026');
    expect(alert.text).toContain('O que estava fazendo: enviando o email');
    expect(alert.text).toContain('Erro: EAUTH');
    expect(alert.text).toContain('Detalhe: falhou de novo');
    expect(alert.text).toContain('Tempo: 123 ms');
    expect(alert.text).toContain('Tamanho: 456 bytes');
    expect(alert.text).toContain('Anexos: 2');
    expect(alert.text).toContain('Dispositivo: celular/tablet');
    expect(alert.text).toContain('Navegador: Chrome');
    expect(lines.at(-1)).toBe(
      'Ação sugerida: Conferir SMTP_USER e SMTP_PASS e se o provedor permite autenticação.'
    );
  });

  it('omits optional lines when details are missing', () => {
    const alert = buildAlert({ code: 'CONFIG', origin: 'servidor' });
    expect(alert.text).toContain(
      'O que aconteceu: A configuração de e-mail do servidor está incompleta ou inválida.'
    );
    expect(alert.text).toContain('Ação sugerida: Conferir as variáveis SMTP_FROM');
    expect(alert.text).not.toContain('Referência:');
    expect(alert.text).not.toContain('UC:');
    expect(alert.text).not.toContain('Dispositivo:');
    expect(alert.text).not.toContain('Navegador:');
  });

  it('has a specific summary and hint for every allowed code', () => {
    const { describeAlert } = require('../netlify/functions/alert-messages.cjs');
    for (const code of ALLOWED_CODES) {
      const info = describeAlert(code);
      expect(info.summary).toBeTruthy();
      expect(info.hint).toBeTruthy();
      expect(info.summary).not.toBe('Ocorreu uma falha durante o uso do aplicativo.');
    }
    expect(describeAlert('CONFIG').hint).toContain('MATRICULA_ADMIN e email_admin');
    expect(describeAlert('PAYLOAD_REJECTED').hint).toContain('4 MB no total');
  });
});

describe('referenceIdOf', () => {
  it('prefers the provided reference, then the request header, then generates one', () => {
    const event = { headers: { 'X-NF-Request-Id': 'nf-123' } };
    expect(referenceIdOf(event, 'req-1')).toBe('req-1');
    expect(referenceIdOf(event)).toBe('nf-123');
    expect(referenceIdOf({ headers: {} })).toMatch(/^local-[0-9a-f]+$/);
  });

  it('sanitizes and truncates references', () => {
    expect(referenceIdOf({}, `req\n${'x'.repeat(150)}`)).toBe(`req ${'x'.repeat(96)}`);
  });
});

describe('extractAlertDetails', () => {
  it('keeps only allowed sanitized fields and normalizes ms to durMs', () => {
    const details = extractAlertDetails({
      requestId: 'req\n123',
      uc: '12345',
      os: '67890',
      data: '2026-12-16',
      action: 'enviando\nemail',
      errCode: 'TypeError',
      message: `falha\n${'x'.repeat(300)}`,
      ms: 1500,
      durMs: 999,
      bytes: 256,
      attachments: 2,
      ua: 'UA',
      text: 'SECRET',
      subject: 'SECRET',
      extra: 'SECRET',
    });
    expect(Object.keys(details).sort()).toEqual(
      [
        'action',
        'attachments',
        'bytes',
        'data',
        'durMs',
        'errCode',
        'message',
        'os',
        'requestId',
        'ua',
        'uc',
      ].sort()
    );
    expect(details.requestId).toBe('req 123');
    expect(details.action).toBe('enviando email');
    expect(details.message).toHaveLength(200);
    expect(details.message).not.toContain('\n');
    expect(details.durMs).toBe(999);
    expect(extractAlertDetails({ ms: 1500 }).durMs).toBe(1500);
    expect(JSON.stringify(details)).not.toContain('SECRET');
  });
});

describe('sendAlert', () => {
  it('marks SEND_SLOW as log-only', () => {
    expect([...LOG_ONLY_CODES]).toEqual(['SEND_SLOW']);
    expect(isLogOnlyCode('SEND_SLOW')).toBe(true);
    expect(isLogOnlyCode('APP_ERROR')).toBe(false);
    expect(isLogOnlyCode('SMTP_EAUTH')).toBe(false);
  });

  it('refuses log-only SEND_SLOW without calling transport', async () => {
    const transport = { sendMail: vi.fn().mockResolvedValue({}) };
    const alert = buildAlert({
      code: 'SEND_SLOW',
      origin: 'cliente',
      details: { durMs: 7000, action: 'enviando o email' },
    });
    await expect(sendAlert(alert, { transport })).resolves.toBe(false);
    expect(transport.sendMail).not.toHaveBeenCalled();
  });

  it('sends actionable alerts with fake transport and admin email configured', async () => {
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

  it('bloqueia leitura de arquivo e acesso a URL no transporte', () => {
    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_PORT = '465';
    const transport = createTransport();
    expect(transport.options.disableFileAccess).toBe(true);
    expect(transport.options.disableUrlAccess).toBe(true);
  });

  it('recusa anexo com path ou href mesmo que o chamador tente enviar', async () => {
    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_PORT = '465';
    const transport = createTransport({ streamTransport: true, buffer: true });
    const send = attachment =>
      transport.sendMail({
        from: 'from@example.com',
        to: 'to@example.com',
        text: 'x',
        attachments: [attachment],
      });
    await expect(send({ filename: 'a', path: 'package.json' })).rejects.toMatchObject({
      code: 'EFILEACCESS',
    });
    await expect(send({ filename: 'a', href: 'https://example.com/a' })).rejects.toMatchObject({
      code: 'EURLACCESS',
    });
  });

  it('aceita opções extras como pool de conexões', () => {
    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_PORT = '465';
    const transport = createTransport({ pool: true, maxConnections: 1, maxMessages: 100 });
    expect(transport.options.pool).toBe(true);
    expect(transport.options.maxConnections).toBe(1);
    expect(transport.options.maxMessages).toBe(100);
    expect(transport.options.connectionTimeout).toBe(4000);
  });
});

describe('notifyServerError', () => {
  it('returns false without URL and logs the missing config', async () => {
    const fetchFn = vi.fn().mockResolvedValue({});
    await expect(
      notifyServerError({ code: 'CONFIG', requestId: 'r1' }, { fetch: fetchFn })
    ).resolves.toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
    const logged = logSpy.mock.calls
      .map(call => JSON.parse(call[0]))
      .find(entry => entry.code === 'ALERT_DISPATCH_FAILED');
    expect(logged).toMatchObject({
      level: 'warn',
      code: 'ALERT_DISPATCH_FAILED',
      reason: 'missing_config',
      field: 'URL',
    });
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
    expect(options.headers['x-alert-key']).toBe('alert-secret');
    expect(JSON.parse(options.body).code).toBe('CONFIG');
  });

  it('returns false without fetch when ALERT_KEY is missing (no SMTP_PASS fallback)', async () => {
    process.env.URL = 'https://example.com/';
    delete process.env.ALERT_KEY;
    const fetchFn = vi.fn().mockResolvedValue({});
    await expect(
      notifyServerError({ code: 'CONFIG', requestId: 'r1' }, { fetch: fetchFn })
    ).resolves.toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('returns false without fetch for log-only SEND_SLOW', async () => {
    process.env.URL = 'https://example.com';
    const fetchFn = vi.fn().mockResolvedValue({});
    await expect(
      notifyServerError({ code: 'SEND_SLOW', requestId: 'r1', durMs: 7000 }, { fetch: fetchFn })
    ).resolves.toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('returns false without fetch for code outside allowlist', async () => {
    process.env.URL = 'https://example.com';
    const fetchFn = vi.fn().mockResolvedValue({});
    await expect(
      notifyServerError({ code: 'NOT_ALLOWED', requestId: 'r1' }, { fetch: fetchFn })
    ).resolves.toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('forwards sanitized record context and details in the body', async () => {
    process.env.URL = 'https://example.com';
    const fetchFn = vi.fn().mockResolvedValue({});
    await expect(
      notifyServerError(
        {
          code: 'SMTP_EAUTH',
          requestId: 'r1',
          uc: '123\n45',
          os: '67890',
          data: '2026-12-16',
          action: 'enviando o email',
          errCode: 'EAUTH',
          message: `falhou\n${'x'.repeat(300)}`,
          durMs: 123,
          bytes: 456,
          attachments: 2,
          extra: 'SECRET',
        },
        { fetch: fetchFn }
      )
    ).resolves.toBe(true);
    const body = JSON.parse(fetchFn.mock.calls[0][1].body);
    expect(body).toEqual({
      code: 'SMTP_EAUTH',
      requestId: 'r1',
      uc: '123 45',
      os: '67890',
      data: '2026-12-16',
      action: 'enviando o email',
      errCode: 'EAUTH',
      message: `falhou ${'x'.repeat(193)}`,
      durMs: 123,
      bytes: 456,
      attachments: 2,
    });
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
