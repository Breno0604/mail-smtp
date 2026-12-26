// scripts/tecnicos.js
// Lista de técnicos (Líder/Parceiro) com cache local offline-first e
// atualização silenciosa a partir da variável de ambiente TECNICOS.
import { nomesTecnicos } from './data/fields-data.js';
import { updateFilledClass } from './filled-state.js';

export const TECNICOS_STORAGE_KEY = 'tecnicos';
export const TECNICOS_ENDPOINT = '/api/tecnicos';
export const TECNICOS_TIMEOUT_MS = 5000;

let lastRaw = null;
let activeTecnicos = nomesTecnicos;

export function normalizeTecnicos(input) {
  const values = Array.isArray(input) ? input : typeof input === 'string' ? input.split(',') : [];
  const seen = new Set();
  const nomes = [];
  values.forEach(value => {
    if (typeof value !== 'string') return;
    const nome = value.trim();
    if (!nome) return;
    const key = nome.toUpperCase();
    if (seen.has(key)) return;
    seen.add(key);
    nomes.push(nome);
  });
  return nomes;
}

export function hashTecnicos(nomes) {
  const source = nomes.join('\n');
  let hash = 0x811c9dc5;
  for (let i = 0; i < source.length; i++) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function readStoredRaw() {
  try {
    return localStorage.getItem(TECNICOS_STORAGE_KEY);
  } catch {
    return null;
  }
}

function parseCache(raw) {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return null;
    const nomes = normalizeTecnicos(data.tecnicos ?? data.nomes);
    if (nomes.length === 0) return null;
    return {
      nomes,
      hash: typeof data.hash === 'string' ? data.hash : hashTecnicos(nomes),
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null,
    };
  } catch {
    return null;
  }
}

export function readTecnicosCache() {
  return parseCache(readStoredRaw());
}

export function getTecnicos() {
  const raw = readStoredRaw();
  if (raw !== lastRaw) {
    lastRaw = raw;
    activeTecnicos = parseCache(raw)?.nomes || nomesTecnicos;
  }
  return activeTecnicos;
}

export function saveTecnicosCache(
  nomes,
  { hash = hashTecnicos(nomes), updatedAt = new Date().toISOString() } = {}
) {
  const cache = { tecnicos: nomes, hash, version: hash, updatedAt, timestamp: Date.now() };
  try {
    localStorage.setItem(TECNICOS_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Sem storage: a lista atualizada ainda vale para esta sessão.
  }
  lastRaw = readStoredRaw();
  activeTecnicos = nomes;
  return cache;
}

function updateSelectOptions(select, nomes) {
  const previous = select.value;
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Selecione';
  select.replaceChildren(placeholder);
  nomes.forEach(nome => {
    const option = document.createElement('option');
    option.value = nome;
    option.textContent = nome;
    select.appendChild(option);
  });
  const previousKey = String(previous || '')
    .trim()
    .toUpperCase();
  const preserved = previousKey
    ? nomes.find(nome => String(nome).trim().toUpperCase() === previousKey)
    : '';
  select.value = preserved || '';
  updateFilledClass(select);
}

function updateDatalistOptions(datalist, nomes) {
  datalist.replaceChildren(
    ...nomes.map(nome => {
      const option = document.createElement('option');
      option.value = nome;
      return option;
    })
  );
}

export function applyTecnicosToDom(nomes = getTecnicos()) {
  if (typeof document === 'undefined') return;
  ['lider', 'parceiro'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.tagName === 'SELECT') updateSelectOptions(el, nomes);
    else if (el.tagName === 'DATALIST') updateDatalistOptions(el, nomes);
    else if (el.tagName === 'INPUT' && el.list) {
      const datalist = document.getElementById(el.list);
      if (datalist) updateDatalistOptions(datalist, nomes);
    }
  });
}

export async function fetchTecnicos({
  fetchImpl = globalThis.fetch,
  timeoutMs = TECNICOS_TIMEOUT_MS,
} = {}) {
  if (typeof fetchImpl !== 'function') return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  let timeoutId = null;
  let controller = null;
  try {
    const Controller = globalThis.AbortController;
    controller = typeof Controller === 'function' ? new Controller() : null;

    const request = (async () => {
      const response = await fetchImpl(TECNICOS_ENDPOINT, {
        method: 'GET',
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!response || response.ok === false) return null;
      const data = await response.json();
      const rawList = Array.isArray(data) ? data : (data?.tecnicos ?? data?.nomes);
      const nomes = normalizeTecnicos(rawList);
      return nomes.length > 0 ? { nomes, hash: hashTecnicos(nomes) } : null;
    })();
    // Evita rejeição não tratada quando o timeout vence a requisição.
    request.catch(() => {});

    const timeout = new Promise(resolve => {
      timeoutId = setTimeout(() => {
        controller?.abort?.();
        resolve(null);
      }, timeoutMs);
    });

    return await Promise.race([request, timeout]);
  } catch {
    return null;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export async function refreshTecnicos({ fetchImpl, timeoutMs, applyToDom = true } = {}) {
  const remote = await fetchTecnicos({
    ...(fetchImpl ? { fetchImpl } : {}),
    ...(timeoutMs != null ? { timeoutMs } : {}),
  });
  if (!remote) return { updated: false, tecnicos: getTecnicos() };

  const cache = readTecnicosCache();
  if (cache && hashTecnicos(cache.nomes) === remote.hash) {
    return { updated: false, tecnicos: cache.nomes };
  }

  const saved = saveTecnicosCache(remote.nomes, { hash: remote.hash });
  if (applyToDom) applyTecnicosToDom(saved.tecnicos);
  return { updated: true, tecnicos: saved.tecnicos };
}

export function initTecnicos(options = {}) {
  return refreshTecnicos(options).catch(() => ({
    updated: false,
    tecnicos: getTecnicos(),
  }));
}
