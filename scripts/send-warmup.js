export const WARMUP_STORAGE_KEY = 'send-warmup-at';
export const WARMUP_COOLDOWN_MS = 5 * 60 * 1000;
const WARMUP_ENDPOINT = '/api/send?warm=1';
const WARMUP_TIMEOUT_MS = 8000;

let scheduled = false;

function readLastWarmup() {
  try {
    const value = Number(localStorage.getItem(WARMUP_STORAGE_KEY));
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

function writeLastWarmup(timestamp) {
  try {
    localStorage.setItem(WARMUP_STORAGE_KEY, String(timestamp));
  } catch {
    // armazenamento indisponível não impede o aquecimento
  }
}

export async function warmUpSendFunction({ now = Date.now(), fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

  const last = readLastWarmup();
  if (last > 0 && now - last >= 0 && now - last < WARMUP_COOLDOWN_MS) return false;
  writeLastWarmup(now);

  let timeoutId = null;
  try {
    const Controller = globalThis.AbortController;
    const controller = typeof Controller === 'function' ? new Controller() : null;
    if (controller) {
      timeoutId = setTimeout(() => controller.abort(), WARMUP_TIMEOUT_MS);
    }
    const response = await fetchImpl(WARMUP_ENDPOINT, {
      method: 'GET',
      cache: 'no-store',
      keepalive: true,
      ...(controller ? { signal: controller.signal } : {}),
    });
    return Boolean(response?.ok);
  } catch {
    return false;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export function scheduleSendWarmup({ delayMs = 1200 } = {}) {
  if (scheduled) return;
  scheduled = true;

  const run = () => {
    scheduled = false;
    warmUpSendFunction();
  };

  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(run, { timeout: delayMs + 2500 });
  } else {
    setTimeout(run, delayMs);
  }
}
