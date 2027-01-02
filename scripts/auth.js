// Sessão do técnico no navegador: login por matrícula, verificação e logout.
// Guarda apenas o nome do técnico (para abrir offline e pré-preencher o Líder);
// a autorização real fica no cookie HttpOnly emitido pelo servidor.
export const AUTH_ENDPOINT = '/api/auth';
export const AUTH_TECNICO_KEY = 'auth_tecnico';
export const MATRICULA_PATTERN = /^\d{4,6}$/;
export const AUTH_TIMEOUT_MS = 10000;

const sessionExpiredListeners = new Set();

export function getTecnicoAutenticado() {
  try {
    return String(localStorage.getItem(AUTH_TECNICO_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setStoredTecnico(nome) {
  const trimmed = typeof nome === 'string' ? nome.trim() : '';
  if (!trimmed) return clearStoredTecnico();
  try {
    localStorage.setItem(AUTH_TECNICO_KEY, trimmed);
  } catch {
    // Sem storage: o acesso continua válido nesta sessão, só não abre offline.
  }
}

export function clearStoredTecnico() {
  try {
    localStorage.removeItem(AUTH_TECNICO_KEY);
  } catch {
    // Sem storage para limpar.
  }
}

export function somenteDigitosMatricula(value) {
  return String(value ?? '')
    .replace(/\D+/g, '')
    .slice(0, 6);
}

export function isMatriculaValida(matricula) {
  return MATRICULA_PATTERN.test(String(matricula ?? ''));
}

function isOffline() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

// Prazo de uma requisição de sessão: sem ele um servidor que aceita a conexão
// e não responde deixaria o login/verificação travados. Sem AbortController o
// fetch segue sem signal (sem prazo).
// shortcut: cobre só a resposta inicial do fetch; corpo lento não tem prazo.
function startRequestTimeout(timeoutMs) {
  const Controller = globalThis.AbortController;
  const controller = typeof Controller === 'function' ? new Controller() : null;
  let timeoutId = null;
  if (controller && timeoutMs > 0) {
    timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  }
  return {
    signal: controller ? controller.signal : undefined,
    clear: () => {
      if (timeoutId) clearTimeout(timeoutId);
    },
  };
}

export async function loginComMatricula(matricula, { fetchImpl = globalThis.fetch } = {}) {
  const value = String(matricula ?? '');
  if (!isMatriculaValida(value)) return { ok: false, error: 'formato' };
  if (typeof fetchImpl !== 'function') return { ok: false, error: 'servidor' };
  if (isOffline()) return { ok: false, error: 'sem-internet' };

  let response;
  const timeout = startRequestTimeout(AUTH_TIMEOUT_MS);
  try {
    response = await fetchImpl(AUTH_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ matricula: value }),
      ...(timeout.signal ? { signal: timeout.signal } : {}),
    });
  } catch {
    return { ok: false, error: isOffline() ? 'sem-internet' : 'servidor' };
  } finally {
    timeout.clear();
  }

  if (response.status === 401) return { ok: false, error: 'invalida' };
  if (response.status === 429) return { ok: false, error: 'bloqueada' };
  if (!response.ok) return { ok: false, error: 'servidor' };

  let data = null;
  try {
    data = await response.json();
  } catch {
    return { ok: false, error: 'servidor' };
  }
  const tecnico = typeof data?.tecnico === 'string' ? data.tecnico.trim() : '';
  if (!tecnico) return { ok: false, error: 'servidor' };

  setStoredTecnico(tecnico);
  return { ok: true, tecnico };
}

export async function verificarSessao({ fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') return { status: 'error' };
  if (isOffline()) return { status: 'error' };

  let response;
  const timeout = startRequestTimeout(AUTH_TIMEOUT_MS);
  try {
    response = await fetchImpl(AUTH_ENDPOINT, {
      method: 'GET',
      cache: 'no-store',
      ...(timeout.signal ? { signal: timeout.signal } : {}),
    });
  } catch {
    // Timeout e falha de rede mantêm o acesso offline/cache.
    return { status: 'error' };
  } finally {
    timeout.clear();
  }
  if (response.status === 401) return { status: 'unauthorized' };
  if (!response.ok) return { status: 'error' };

  let data = null;
  try {
    data = await response.json();
  } catch {
    return { status: 'error' };
  }
  const tecnico = typeof data?.tecnico === 'string' ? data.tecnico.trim() : '';
  if (!tecnico) return { status: 'error' };
  return { status: 'ok', tecnico };
}

export async function logoutRemoto({ fetchImpl = globalThis.fetch, timeoutMs = 3000 } = {}) {
  if (typeof fetchImpl !== 'function') return;
  const timeout = startRequestTimeout(timeoutMs);
  try {
    await fetchImpl(AUTH_ENDPOINT, {
      method: 'DELETE',
      keepalive: true,
      ...(timeout.signal ? { signal: timeout.signal } : {}),
    });
  } catch {
    // Sem internet: o cookie expira sozinho e o próximo login substitui.
  } finally {
    timeout.clear();
  }
}

export function onSessionExpired(listener) {
  if (typeof listener !== 'function') return () => {};
  sessionExpiredListeners.add(listener);
  return () => sessionExpiredListeners.delete(listener);
}

export function expireSession() {
  clearStoredTecnico();
  for (const listener of sessionExpiredListeners) {
    try {
      listener();
    } catch {
      // Um ouvinte com erro não pode impedir os demais.
    }
  }
}
