import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  handler,
  HISTORY_BACKGROUND_MAX_BODY_BYTES,
} = require('../netlify/functions/history-background.cjs');

const SHEET_URL = 'https://script.google.com/macros/s/hist/exec';
const SHEET_TOKEN = 'token-historico-secreto';
const ALERT_KEY = 'alert-key-hist';
const SMTP_PASS = 'smtp-pass-fallback';

const savedEnv = {
  ALERT_KEY: process.env.ALERT_KEY,
  SMTP_PASS: process.env.SMTP_PASS,
  HISTORY_SHEET_URL: process.env.HISTORY_SHEET_URL,
  HISTORY_SHEET_TOKEN: process.env.HISTORY_SHEET_TOKEN,
};

let logSpy;

const restoreEnv = (name, value) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

beforeEach(() => {
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  process.env.ALERT_KEY = ALERT_KEY;
  process.env.SMTP_PASS = SMTP_PASS;
  process.env.HISTORY_SHEET_URL = SHEET_URL;
  process.env.HISTORY_SHEET_TOKEN = SHEET_TOKEN;
});

afterEach(() => {
  vi.unstubAllGlobals();
  logSpy.mockRestore();
  restoreEnv('ALERT_KEY', savedEnv.ALERT_KEY);
  restoreEnv('SMTP_PASS', savedEnv.SMTP_PASS);
  restoreEnv('HISTORY_SHEET_URL', savedEnv.HISTORY_SHEET_URL);
  restoreEnv('HISTORY_SHEET_TOKEN', savedEnv.HISTORY_SHEET_TOKEN);
});

const event = (body, headers = {}, httpMethod = 'POST') => ({
  httpMethod,
  headers,
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

const logEntries = () => logSpy.mock.calls.map(call => JSON.parse(call[0]));

const expectNoSecretsInLogs = () => {
  const logs = logSpy.mock.calls.map(call => call[0]).join('\n');
  expect(logs).not.toContain(SHEET_TOKEN);
  expect(logs).not.toContain(SHEET_URL);
  expect(logs).not.toContain(ALERT_KEY);
  expect(logs).not.toContain(SMTP_PASS);
};

const INICIAIS = {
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

describe('netlify/functions/history-background.cjs', () => {
  it('returns 405 for non-POST without calling the Apps Script', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const res = await handler(event({}, { 'x-alert-key': ALERT_KEY }, 'GET'));

    expect(res.statusCode).toBe(405);
    expect(fetchSpy).not.toHaveBeenCalled();
    expectNoSecretsInLogs();
  });

  it('returns 401 without key and does not call the Apps Script', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const res = await handler(event({ iniciais: INICIAIS, review: 'texto', requestId: 'req-1' }));

    expect(res.statusCode).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(logEntries()).toContainEqual(
      expect.objectContaining({
        level: 'warn',
        code: 'HISTORY_SHEET_FAILED',
        reason: 'unauthorized',
      })
    );
    expectNoSecretsInLogs();
  });

  it('returns 401 with wrong key and does not call the Apps Script', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const res = await handler(
      event({ iniciais: INICIAIS, review: 'texto', requestId: 'req-1' }, { 'x-alert-key': 'wrong' })
    );

    expect(res.statusCode).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(logEntries()).toContainEqual(
      expect.objectContaining({
        level: 'warn',
        code: 'HISTORY_SHEET_FAILED',
        reason: 'unauthorized',
      })
    );
    expectNoSecretsInLogs();
  });

  it('returns 202 with a valid payload and calls the Apps Script once with token and row', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve('ok'),
    });
    vi.stubGlobal('fetch', fetchSpy);

    const res = await handler(
      event(
        {
          iniciais: INICIAIS,
          review: 'UC: 12345\r\n\r\nRETORNO  FINAL',
          requestId: 'req-valid',
        },
        { 'x-alert-key': ALERT_KEY }
      )
    );

    expect(res.statusCode).toBe(202);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, options] = fetchSpy.mock.calls[0];
    expect(url).toBe(SHEET_URL);
    expect(options.method).toBe('POST');
    expect(options.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(options.body)).toEqual({
      token: SHEET_TOKEN,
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
    expectNoSecretsInLogs();
  });

  it('accepts SMTP_PASS as fallback key when ALERT_KEY is not configured', async () => {
    delete process.env.ALERT_KEY;
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve('ok'),
    });
    vi.stubGlobal('fetch', fetchSpy);

    const res = await handler(
      event(
        { iniciais: { uc: '12345' }, review: 'texto', requestId: 'req-fallback' },
        { 'x-alert-key': SMTP_PASS }
      )
    );

    expect(res.statusCode).toBe(202);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expectNoSecretsInLogs();
  });

  it('returns 202 on invalid JSON without calling the Apps Script', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const res = await handler(event('{nao-json', { 'x-alert-key': ALERT_KEY }));

    expect(res.statusCode).toBe(202);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(logEntries()).toContainEqual(
      expect.objectContaining({
        level: 'warn',
        code: 'HISTORY_SHEET_FAILED',
        reason: 'invalid_json',
      })
    );
    expectNoSecretsInLogs();
  });

  it('returns 202 on body above the limit without calling the Apps Script', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const oversized = 'x'.repeat(HISTORY_BACKGROUND_MAX_BODY_BYTES + 1);

    const res = await handler(event(oversized, { 'x-alert-key': ALERT_KEY }));

    expect(res.statusCode).toBe(202);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(logEntries()).toContainEqual(
      expect.objectContaining({
        level: 'warn',
        code: 'HISTORY_SHEET_FAILED',
        reason: 'payload_too_large',
      })
    );
    expectNoSecretsInLogs();
  });

  it('returns 202 and logs HISTORY_SHEET_FAILED when the Apps Script fails', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: () => Promise.resolve('erro interno do script'),
    });
    vi.stubGlobal('fetch', fetchSpy);

    const res = await handler(
      event(
        { iniciais: INICIAIS, review: 'texto', requestId: 'req-sheet-failed' },
        { 'x-alert-key': ALERT_KEY }
      )
    );

    expect(res.statusCode).toBe(202);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(logEntries()).toContainEqual(
      expect.objectContaining({
        level: 'warn',
        code: 'HISTORY_SHEET_FAILED',
        requestId: 'req-sheet-failed',
        status: 500,
      })
    );
    expect(logSpy.mock.calls.map(call => call[0]).join('\n')).not.toContain(
      'erro interno do script'
    );
    expectNoSecretsInLogs();
  });

  it('returns 202 and logs HISTORY_SHEET_FAILED without leaking secrets when the Apps Script request fails', async () => {
    const fetchSpy = vi
      .fn()
      .mockRejectedValue(new Error(`falha de rede em ${SHEET_URL} com ${SHEET_TOKEN}`));
    vi.stubGlobal('fetch', fetchSpy);

    const res = await handler(
      event(
        { iniciais: INICIAIS, review: 'texto', requestId: 'req-sheet-network' },
        { 'x-alert-key': ALERT_KEY }
      )
    );

    expect(res.statusCode).toBe(202);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(logEntries()).toContainEqual(
      expect.objectContaining({
        level: 'warn',
        code: 'HISTORY_SHEET_FAILED',
        requestId: 'req-sheet-network',
        errCode: 'Error',
      })
    );
    const logs = logSpy.mock.calls.map(call => call[0]).join('\n');
    expect(logs).not.toContain('falha de rede');
    expectNoSecretsInLogs();
  });
});
