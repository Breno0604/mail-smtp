import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  AUTH_ENDPOINT,
  AUTH_TECNICO_KEY,
  clearStoredTecnico,
  expireSession,
  getTecnicoAutenticado,
  isMatriculaValida,
  loginComMatricula,
  logoutRemoto,
  onSessionExpired,
  setStoredTecnico,
  somenteDigitosMatricula,
  verificarSessao,
} from '../scripts/auth.js';

describe('auth.js — sessão no navegador', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('guarda apenas o nome do técnico e limpa corretamente', () => {
    expect(getTecnicoAutenticado()).toBe('');
    setStoredTecnico('  Ana Souza  ');
    expect(localStorage.getItem(AUTH_TECNICO_KEY)).toBe('Ana Souza');
    expect(getTecnicoAutenticado()).toBe('Ana Souza');
    setStoredTecnico('   ');
    expect(getTecnicoAutenticado()).toBe('');
    setStoredTecnico('Bruno');
    clearStoredTecnico();
    expect(localStorage.getItem(AUTH_TECNICO_KEY)).toBeNull();
  });

  it('normaliza a digitação para até 6 dígitos', () => {
    expect(somenteDigitosMatricula('00-1234x56')).toBe('001234');
    expect(somenteDigitosMatricula(null)).toBe('');
    expect(isMatriculaValida('0012')).toBe(true);
    expect(isMatriculaValida('001234')).toBe(true);
    expect(isMatriculaValida('123')).toBe(false);
    expect(isMatriculaValida('1234567')).toBe(false);
    expect(isMatriculaValida('12a4')).toBe(false);
  });

  it('faz login, envia só a matrícula e guarda o técnico retornado', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ tecnico: 'Ana Souza' }),
    });
    const result = await loginComMatricula('001234', { fetchImpl });
    expect(result).toEqual({ ok: true, tecnico: 'Ana Souza' });
    expect(fetchImpl).toHaveBeenCalledWith(
      AUTH_ENDPOINT,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ matricula: '001234' }),
      })
    );
    expect(getTecnicoAutenticado()).toBe('Ana Souza');
  });

  it('não chama o servidor para matrícula fora do formato', async () => {
    const fetchImpl = vi.fn();
    expect(await loginComMatricula('12', { fetchImpl })).toEqual({ ok: false, error: 'formato' });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(getTecnicoAutenticado()).toBe('');
  });

  it('traduz os erros de login do servidor', async () => {
    const mk = (status, ok = false) => vi.fn().mockResolvedValue({ status, ok });
    expect(await loginComMatricula('123456', { fetchImpl: mk(401) })).toEqual({
      ok: false,
      error: 'invalida',
    });
    expect(await loginComMatricula('123456', { fetchImpl: mk(429) })).toEqual({
      ok: false,
      error: 'bloqueada',
    });
    expect(await loginComMatricula('123456', { fetchImpl: mk(500) })).toEqual({
      ok: false,
      error: 'servidor',
    });
    expect(await loginComMatricula('123456', { fetchImpl: mk(200, true) })).toEqual({
      ok: false,
      error: 'servidor',
    });
    expect(getTecnicoAutenticado()).toBe('');
  });

  it('distingue falta de internet de erro de rede', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fetchImpl = vi.fn();
    expect(await loginComMatricula('123456', { fetchImpl })).toEqual({
      ok: false,
      error: 'sem-internet',
    });
    expect(fetchImpl).not.toHaveBeenCalled();

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    fetchImpl.mockRejectedValue(new Error('offline'));
    expect(await loginComMatricula('123456', { fetchImpl })).toEqual({
      ok: false,
      error: 'servidor',
    });
  });

  it('verifica a sessão: ok, não autorizada, erro e offline', async () => {
    const ok = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ tecnico: 'Ana Souza' }),
    });
    expect(await verificarSessao({ fetchImpl: ok })).toEqual({
      status: 'ok',
      tecnico: 'Ana Souza',
    });

    const unauthorized = vi.fn().mockResolvedValue({ ok: false, status: 401 });
    expect(await verificarSessao({ fetchImpl: unauthorized })).toEqual({ status: 'unauthorized' });

    const serverError = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    expect(await verificarSessao({ fetchImpl: serverError })).toEqual({ status: 'error' });

    const networkError = vi.fn().mockRejectedValue(new Error('offline'));
    expect(await verificarSessao({ fetchImpl: networkError })).toEqual({ status: 'error' });

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(await verificarSessao({ fetchImpl: ok })).toEqual({ status: 'error' });
  });

  it('expira a sessão limpando o cache e avisando os ouvintes', () => {
    setStoredTecnico('Ana');
    const listener = vi.fn();
    const badListener = vi.fn(() => {
      throw new Error('falha');
    });
    const remove = onSessionExpired(badListener);
    const removeGood = onSessionExpired(listener);
    expect(() => expireSession()).not.toThrow();
    expect(getTecnicoAutenticado()).toBe('');
    expect(badListener).toHaveBeenCalled();
    expect(listener).toHaveBeenCalled();
    remove();
    removeGood();
    expireSession();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('chama o logout remoto e ignora falha de rede', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true });
    await logoutRemoto({ fetchImpl });
    expect(fetchImpl).toHaveBeenCalledWith(
      AUTH_ENDPOINT,
      expect.objectContaining({ method: 'DELETE' })
    );
    await expect(
      logoutRemoto({ fetchImpl: vi.fn().mockRejectedValue(new Error('offline')) })
    ).resolves.toBeUndefined();
  });
});
