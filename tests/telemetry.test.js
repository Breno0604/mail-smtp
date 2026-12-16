// tests/telemetry.test.js
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

describe('logClientEvent', () => {
  let logClientEvent;
  let fetchMock;

  beforeEach(async () => {
    vi.resetModules();
    localStorage.clear();
    fetchMock = vi.fn(() => Promise.resolve({}));
    vi.stubGlobal('fetch', fetchMock);
    ({ logClientEvent } = await import('../scripts/telemetry.js'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('exposes the expected 16 client codes', async () => {
    const { CLIENT_CODES } = await import('../scripts/telemetry.js');
    expect([...CLIENT_CODES].sort()).toEqual(
      [
        'APP_ERROR',
        'ATTACHMENTS_SAVE_FAILED',
        'COMPRESS_FAILED',
        'DUP_CHECK_FAILED',
        'IDB_FAILED',
        'IDB_QUOTA',
        'RESTORE_ATTACHMENTS_FAILED',
        'RESTORE_FAILED',
        'SEND_ATTEMPT_FAILED',
        'SEND_NETWORK',
        'SEND_SLOW',
        'SEND_TIMEOUT',
        'SENT_STATUS_FAILED',
        'STARTUP_CLEANUP_FAILED',
        'SW_CACHE_FAILED',
        'SW_FAILED',
      ].sort()
    );
  });

  it('does not call fetch for code outside allowlist or non-string code', () => {
    logClientEvent('UNKNOWN_CODE');
    logClientEvent(123);
    logClientEvent(null);
    logClientEvent(undefined);
    logClientEvent({ code: 'SEND_NETWORK' });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends only valid fields and discards extra/free-text detail', () => {
    logClientEvent('SEND_NETWORK', {
      requestId: 'x'.repeat(150),
      ms: 123,
      bytes: 456,
      ua: 'fake-ua',
      extra: 'free text',
      nested: { evil: 1 },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/report',
      expect.objectContaining({
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.code).toBe('SEND_NETWORK');
    expect(body.requestId).toHaveLength(100);
    expect(body.ms).toBe(123);
    expect(body.bytes).toBe(456);
    expect(body.ua).toBe(navigator.userAgent);
    expect(Object.keys(body).sort()).toEqual(['bytes', 'code', 'ms', 'requestId', 'ua']);
  });

  it('discards invalid ms/bytes/requestId', () => {
    logClientEvent('IDB_FAILED', { ms: NaN, bytes: '123', requestId: 42 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).not.toHaveProperty('ms');
    expect(body).not.toHaveProperty('bytes');
    expect(body).not.toHaveProperty('requestId');
  });

  it('dedupes same code within 6h and allows again after 6h + 1ms', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    logClientEvent('SW_FAILED');
    logClientEvent('SW_FAILED');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date('2026-01-01T06:00:00.001Z'));
    logClientEvent('SW_FAILED');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('limits to 3 sends per session', () => {
    logClientEvent('SEND_NETWORK');
    logClientEvent('COMPRESS_FAILED');
    logClientEvent('IDB_QUOTA');
    logClientEvent('SW_FAILED');

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('never throws when fetch throws synchronously', () => {
    fetchMock.mockImplementation(() => {
      throw new Error('sync boom');
    });

    expect(() => logClientEvent('SEND_NETWORK')).not.toThrow();
  });

  it('never throws and handles rejection when fetch rejects', async () => {
    const onUnhandled = vi.fn();
    process.on('unhandledRejection', onUnhandled);
    fetchMock.mockRejectedValue(new Error('async boom'));

    expect(() => logClientEvent('SEND_NETWORK')).not.toThrow();
    await new Promise(resolve => setTimeout(resolve, 0));
    process.off('unhandledRejection', onUnhandled);

    expect(onUnhandled).not.toHaveBeenCalled();
  });

  it('never throws when localStorage get/set throw', () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('getItem boom');
    });
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('setItem boom');
    });

    expect(() => logClientEvent('SEND_NETWORK')).not.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('takes ua from navigator.userAgent sliced to 200 chars', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('A'.repeat(300));

    logClientEvent('RESTORE_FAILED');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.ua).toBe('A'.repeat(200));
  });
});
