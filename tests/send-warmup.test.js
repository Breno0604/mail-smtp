import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  warmUpSendFunction,
  scheduleSendWarmup,
  WARMUP_STORAGE_KEY,
  WARMUP_COOLDOWN_MS,
} from '../scripts/send-warmup.js';

describe('send-warmup', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('faz GET silencioso no endpoint de aquecimento com cache desativado', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });

    const result = await warmUpSendFunction({ now: 1_000_000, fetchImpl: fetchMock });

    expect(result).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/send?warm=1',
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
        keepalive: true,
      })
    );
    expect(localStorage.getItem(WARMUP_STORAGE_KEY)).toBe('1000000');
  });

  it('não chama o servidor quando o aparelho está offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });

    const result = await warmUpSendFunction({ now: 1_000_000, fetchImpl: fetchMock });

    expect(result).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(localStorage.getItem(WARMUP_STORAGE_KEY)).toBeNull();
  });

  it('respeita o intervalo de deduplicação entre aquecimentos', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });

    await warmUpSendFunction({ now: 1_000_000, fetchImpl: fetchMock });
    const blocked = await warmUpSendFunction({ now: 1_000_000 + 1000, fetchImpl: fetchMock });
    expect(blocked).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await warmUpSendFunction({
      now: 1_000_000 + WARMUP_COOLDOWN_MS,
      fetchImpl: fetchMock,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('falha em silêncio quando a rede ou o servidor não respondem', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    await expect(warmUpSendFunction({ now: 1_000_000, fetchImpl: fetchMock })).resolves.toBe(false);

    const errorResponse = vi.fn().mockResolvedValue({ ok: false });
    await expect(
      warmUpSendFunction({ now: 1_000_000 + WARMUP_COOLDOWN_MS, fetchImpl: errorResponse })
    ).resolves.toBe(false);
  });

  it('agenda o aquecimento em segundo plano sem repetir antes de executar', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    const originalIdle = window.requestIdleCallback;
    Object.defineProperty(window, 'requestIdleCallback', {
      configurable: true,
      value: undefined,
    });

    try {
      scheduleSendWarmup({ delayMs: 300 });
      scheduleSendWarmup({ delayMs: 300 });
      expect(fetchMock).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(300);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'requestIdleCallback', {
        configurable: true,
        value: originalIdle,
      });
    }
  });

  it('usa requestIdleCallback quando disponível', () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    const originalIdle = window.requestIdleCallback;
    const idle = vi.fn(callback => callback());
    Object.defineProperty(window, 'requestIdleCallback', {
      configurable: true,
      value: idle,
    });

    try {
      scheduleSendWarmup({ delayMs: 200 });
      expect(idle).toHaveBeenCalledWith(expect.any(Function), { timeout: 2700 });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'requestIdleCallback', {
        configurable: true,
        value: originalIdle,
      });
    }
  });
});
