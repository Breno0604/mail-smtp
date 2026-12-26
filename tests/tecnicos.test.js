import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDOM } from './helpers/dom-fixture.js';
import { renderIniciais } from '../scripts/iniciais.js';
import {
  TECNICOS_STORAGE_KEY,
  hashTecnicos,
  normalizeTecnicos,
  refreshTecnicos,
  initTecnicos,
  saveTecnicosCache,
} from '../scripts/tecnicos.js';

const optionsOf = id => Array.from(document.getElementById(id).options).map(option => option.value);

describe('tecnicos — cache offline e atualização silenciosa', () => {
  beforeEach(() => {
    createTestDOM();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normaliza nomes e gera hash determinístico', () => {
    expect(normalizeTecnicos([' Ana ', 'BRUNO', 'ana', ''])).toEqual(['Ana', 'BRUNO']);
    expect(hashTecnicos(['ANA'])).toBe(hashTecnicos(['ANA']));
    expect(hashTecnicos(['ANA'])).not.toBe(hashTecnicos(['BRUNO']));
  });

  it('abre offline usando o cache local válido', async () => {
    saveTecnicosCache(['ANA', 'BRUNO']);
    renderIniciais();

    expect(optionsOf('lider')).toEqual(['', 'ANA', 'BRUNO']);
    expect(optionsOf('parceiro')).toEqual(['', 'ANA', 'BRUNO']);

    const fetchImpl = vi.fn(() => Promise.reject(new Error('offline')));
    const result = await refreshTecnicos({ fetchImpl });

    expect(result.updated).toBe(false);
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(optionsOf('lider')).toEqual(['', 'ANA', 'BRUNO']);
  });

  it('não chama fetch quando navigator.onLine é false', async () => {
    saveTecnicosCache(['ANA']);
    renderIniciais();
    const descriptor = Object.getOwnPropertyDescriptor(navigator, 'onLine');
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    const fetchImpl = vi.fn();

    try {
      const result = await refreshTecnicos({ fetchImpl });
      expect(result.updated).toBe(false);
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(optionsOf('lider')).toEqual(['', 'ANA']);
    } finally {
      if (descriptor) Object.defineProperty(navigator, 'onLine', descriptor);
      else delete navigator.onLine;
    }
  });

  it('atualiza cache e selects preservando seleção que ainda existe', async () => {
    saveTecnicosCache(['ANA', 'BRUNO']);
    renderIniciais();
    const lider = document.getElementById('lider');
    const parceiro = document.getElementById('parceiro');
    lider.value = 'BRUNO';
    parceiro.value = 'ANA';

    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ tecnicos: ['ANA', 'CARLA'] }),
    }));
    const result = await refreshTecnicos({ fetchImpl });

    expect(result.updated).toBe(true);
    expect(parceiro.value).toBe('ANA');
    expect(lider.value).toBe('');
    expect(optionsOf('lider')).toEqual(['', 'ANA', 'CARLA']);

    const cache = JSON.parse(localStorage.getItem(TECNICOS_STORAGE_KEY));
    expect(cache.tecnicos).toEqual(['ANA', 'CARLA']);
    expect(cache.hash).toMatch(/^[0-9a-f]{8}$/);
    expect(cache.version).toBe(cache.hash);
    expect(Date.parse(cache.updatedAt)).not.toBeNaN();
    expect(cache.timestamp).toBeGreaterThan(0);
  });

  it('não regrava quando o hash remoto é igual ao cache', async () => {
    const saved = saveTecnicosCache(['ANA']);
    renderIniciais();
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ tecnicos: ['ANA'] }),
    }));

    const result = await refreshTecnicos({ fetchImpl });

    expect(result.updated).toBe(false);
    const cache = JSON.parse(localStorage.getItem(TECNICOS_STORAGE_KEY));
    expect(cache.updatedAt).toBe(saved.updatedAt);
  });

  it('mantém o cache quando a requisição estoura o timeout', async () => {
    saveTecnicosCache(['ANA']);
    renderIniciais();
    const fetchImpl = vi.fn(() => new Promise(() => {}));

    const result = await refreshTecnicos({ fetchImpl, timeoutMs: 20 });

    expect(result.updated).toBe(false);
    expect(optionsOf('lider')).toEqual(['', 'ANA']);
  });

  it('initTecnicos atualiza em segundo plano sem lançar em falha', async () => {
    renderIniciais();
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ tecnicos: ['NOVO'] }),
    }));

    await initTecnicos({ fetchImpl });

    expect(optionsOf('lider')).toContain('NOVO');
  });
});
