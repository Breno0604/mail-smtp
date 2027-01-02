import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  AUTH_ENDPOINT,
  AUTH_TECNICO_KEY,
  AUTH_TIMEOUT_MS,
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
    vi.useRealTimers();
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

  it('aborta o login após 10 s sem resposta do servidor', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => {
            const error = new Error('The operation was aborted.');
            error.name = 'AbortError';
            reject(error);
          });
        })
    );

    const promise = loginComMatricula('123456', { fetchImpl });
    expect(fetchImpl.mock.calls[0][1].signal).toBeTruthy();
    await vi.advanceTimersByTimeAsync(AUTH_TIMEOUT_MS);

    await expect(promise).resolves.toEqual({ ok: false, error: 'servidor' });
    expect(getTecnicoAutenticado()).toBe('');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('classifica o timeout do login como sem-internet quando o navegador fica offline', async () => {
    vi.useFakeTimers();
    let onLine = true;
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => onLine);
    const fetchImpl = vi.fn(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => {
            const error = new Error('The operation was aborted.');
            error.name = 'AbortError';
            reject(error);
          });
        })
    );

    const promise = loginComMatricula('123456', { fetchImpl });
    expect(fetchImpl.mock.calls[0][1].signal).toBeTruthy();
    onLine = false;
    await vi.advanceTimersByTimeAsync(AUTH_TIMEOUT_MS);

    await expect(promise).resolves.toEqual({ ok: false, error: 'sem-internet' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('aborta a verificação de sessão após 10 s sem resposta do servidor', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => {
            const error = new Error('The operation was aborted.');
            error.name = 'AbortError';
            reject(error);
          });
        })
    );

    const promise = verificarSessao({ fetchImpl });
    await vi.advanceTimersByTimeAsync(AUTH_TIMEOUT_MS);

    await expect(promise).resolves.toEqual({ status: 'error' });
    expect(vi.getTimerCount()).toBe(0);
    expect(fetchImpl.mock.calls[0][1]).toEqual(
      expect.objectContaining({ method: 'GET', signal: expect.anything() })
    );
  });

  it('não deixa o timer do login pendente no sucesso nem no erro', async () => {
    vi.useFakeTimers();

    // jsdom agenda um timer próprio ao gravar no localStorage, então a prova
    // do sucesso é comportamental: o signal não pode ser abortado depois de 10 s.
    const signals = [];
    const loginOk = vi.fn((_url, options) => {
      signals.push(options.signal);
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ tecnico: 'Ana Souza' }),
      });
    });
    await expect(loginComMatricula('123456', { fetchImpl: loginOk })).resolves.toEqual({
      ok: true,
      tecnico: 'Ana Souza',
    });
    await vi.advanceTimersByTimeAsync(AUTH_TIMEOUT_MS);
    expect(signals[0].aborted).toBe(false);

    const loginFailed = vi.fn().mockRejectedValue(new Error('offline'));
    await expect(loginComMatricula('123456', { fetchImpl: loginFailed })).resolves.toEqual({
      ok: false,
      error: 'servidor',
    });
    expect(vi.getTimerCount()).toBe(0);

    const sessionOk = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ tecnico: 'Ana Souza' }),
    });
    await expect(verificarSessao({ fetchImpl: sessionOk })).resolves.toEqual({
      status: 'ok',
      tecnico: 'Ana Souza',
    });
    expect(vi.getTimerCount()).toBe(0);

    const sessionFailed = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    await expect(verificarSessao({ fetchImpl: sessionFailed })).resolves.toEqual({
      status: 'error',
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('faz login sem signal quando o ambiente não tem AbortController', async () => {
    vi.stubGlobal('AbortController', undefined);
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ tecnico: 'Ana Souza' }),
    });

    await expect(loginComMatricula('123456', { fetchImpl })).resolves.toEqual({
      ok: true,
      tecnico: 'Ana Souza',
    });
    expect(fetchImpl.mock.calls[0][1]).not.toHaveProperty('signal');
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
