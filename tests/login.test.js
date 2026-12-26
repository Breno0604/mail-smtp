import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import {
  AUTH_TECNICO_KEY,
  AUTH_ENDPOINT,
  expireSession,
  getTecnicoAutenticado,
} from '../scripts/auth.js';
import { initLoginGate } from '../scripts/login.js';
import { renderIniciais, preencherLiderComTecnico } from '../scripts/iniciais.js';
import { resetForm } from '../scripts/reset.js';
import { state } from '../scripts/state.js';

function mockFetchOnce(response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function loginResponse(tecnico) {
  return { ok: true, status: 200, json: async () => ({ tecnico }) };
}

describe('login — tela de entrada e sessão', () => {
  beforeEach(() => {
    createTestDOM();
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sem técnico salvo mostra a tela de entrada e esconde o app', () => {
    initLoginGate();
    expect(DOM.loginScreen.hidden).toBe(false);
    expect(DOM.appContainer.hidden).toBe(true);
    expect(DOM.sidebarTecnico.textContent).toBe('');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('aceita apenas dígitos na matrícula, até 6', () => {
    initLoginGate();
    DOM.loginMatricula.value = '12a-34567';
    DOM.loginMatricula.dispatchEvent(new Event('input', { bubbles: true }));
    expect(DOM.loginMatricula.value).toBe('123456');
  });

  it('valida o formato antes de chamar o servidor', () => {
    initLoginGate();
    DOM.loginMatricula.value = '12';
    DOM.loginSubmit.click();
    expect(DOM.loginError.hidden).toBe(false);
    expect(DOM.loginError.textContent).toBe('Informe a matrícula com 4 a 6 números.');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('entra com a matrícula, libera o app e pré-preenche o Líder editável', async () => {
    renderIniciais();
    initLoginGate();
    const fetchMock = mockFetchOnce(loginResponse('Ana Souza'));

    DOM.loginMatricula.value = '001234';
    DOM.loginSubmit.click();

    await vi.waitFor(() => expect(DOM.appContainer.hidden).toBe(false));
    expect(DOM.loginScreen.hidden).toBe(true);
    expect(getTecnicoAutenticado()).toBe('Ana Souza');
    expect(DOM.sidebarTecnico.textContent).toBe('Ana Souza');
    expect(fetchMock).toHaveBeenCalledWith(
      AUTH_ENDPOINT,
      expect.objectContaining({ method: 'POST' })
    );

    const lider = document.getElementById('lider');
    expect(lider.value).toBe('Ana Souza');
    expect(lider.disabled).toBe(false);
    expect(lider.hasAttribute('readonly')).toBe(false);
    expect(lider.textContent).not.toContain('ANA SOUZA');
    const outra = Array.from(lider.options).find(opt => opt.value && opt.value !== 'Ana Souza');
    lider.value = outra.value;
    expect(lider.value).toBe(outra.value);
  });

  it('também envia pelo submit do formulário (Enter)', async () => {
    initLoginGate();
    mockFetchOnce(loginResponse('Ana Souza'));
    DOM.loginMatricula.value = '001234';
    DOM.loginForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(DOM.appContainer.hidden).toBe(false));
  });

  it('mostra erro e mantém o app fechado quando a matrícula é inválida', async () => {
    initLoginGate();
    mockFetchOnce({ ok: false, status: 401, json: async () => ({ error: 'Matrícula inválida.' }) });
    DOM.loginMatricula.value = '999999';
    DOM.loginSubmit.click();
    await vi.waitFor(() => expect(DOM.loginError.textContent).toBe('Matrícula inválida.'));
    expect(DOM.appContainer.hidden).toBe(true);
    expect(DOM.loginScreen.hidden).toBe(false);
    expect(getTecnicoAutenticado()).toBe('');
  });

  it('traduz bloqueio, erro do servidor, rede e falta de internet', async () => {
    initLoginGate();
    const tryLogin = async response => {
      fetch.mockReset();
      if (response instanceof Error) fetch.mockRejectedValue(response);
      else fetch.mockResolvedValue(response);
      DOM.loginMatricula.value = '123456';
      DOM.loginSubmit.click();
      await vi.waitFor(() => expect(DOM.loginError.hidden).toBe(false));
      return DOM.loginError.textContent;
    };

    expect(await tryLogin({ ok: false, status: 429 })).toBe(
      'Muitas tentativas. Aguarde um pouco e tente novamente.'
    );
    expect(await tryLogin({ ok: false, status: 500 })).toBe(
      'Não foi possível entrar. Tente novamente.'
    );
    expect(await tryLogin(new Error('offline'))).toBe('Não foi possível entrar. Tente novamente.');

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(await tryLogin({ ok: false, status: 401 })).toBe(
      'Sem internet. Conecte-se para entrar.'
    );
  });

  it('com técnico salvo abre direto e valida a sessão em segundo plano', async () => {
    localStorage.setItem(AUTH_TECNICO_KEY, 'Ana');
    const fetchMock = mockFetchOnce(loginResponse('Ana Souza'));
    initLoginGate();
    expect(DOM.appContainer.hidden).toBe(false);
    expect(DOM.loginScreen.hidden).toBe(true);
    expect(DOM.sidebarTecnico.textContent).toBe('Ana');

    await vi.waitFor(() => expect(getTecnicoAutenticado()).toBe('Ana Souza'));
    expect(DOM.sidebarTecnico.textContent).toBe('Ana Souza');
    expect(fetchMock).toHaveBeenCalledWith(
      AUTH_ENDPOINT,
      expect.objectContaining({ method: 'GET', cache: 'no-store' })
    );
  });

  it('se o servidor recusar a sessão salva, volta para a entrada com aviso', async () => {
    localStorage.setItem(AUTH_TECNICO_KEY, 'Ana');
    mockFetchOnce({ ok: false, status: 401 });
    initLoginGate();
    expect(DOM.appContainer.hidden).toBe(false);

    await vi.waitFor(() => expect(DOM.loginScreen.hidden).toBe(false));
    expect(DOM.appContainer.hidden).toBe(true);
    expect(DOM.loginError.textContent).toBe('Sua sessão expirou. Entre novamente com a matrícula.');
    expect(getTecnicoAutenticado()).toBe('');
    expect(DOM.sidebarTecnico.textContent).toBe('');
  });

  it('falha de rede na verificação em segundo plano não desloga', async () => {
    localStorage.setItem(AUTH_TECNICO_KEY, 'Ana');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    initLoginGate();
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(DOM.appContainer.hidden).toBe(false);
    expect(getTecnicoAutenticado()).toBe('Ana');
  });

  it('reage à sessão expirada avisada pelo envio', () => {
    localStorage.setItem(AUTH_TECNICO_KEY, 'Ana');
    mockFetchOnce(new Promise(() => {}));
    initLoginGate();
    expireSession();
    expect(DOM.loginScreen.hidden).toBe(false);
    expect(DOM.appContainer.hidden).toBe(true);
    expect(DOM.loginError.textContent).toBe('Sua sessão expirou. Entre novamente com a matrícula.');
    expect(getTecnicoAutenticado()).toBe('');
  });

  it('sair com confirmação encerra a sessão, limpa o técnico e inicia formulário novo', async () => {
    localStorage.setItem(AUTH_TECNICO_KEY, 'Ana Souza');
    const fetchMock = mockFetchOnce(loginResponse('Ana Souza'));
    initLoginGate();
    expect(DOM.appContainer.hidden).toBe(false);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());

    DOM.btnSair.click();
    expect(DOM.confirmModal.classList.contains('hidden')).toBe(false);
    DOM.confirmModalOk.click();

    await vi.waitFor(() => expect(DOM.loginScreen.hidden).toBe(false));
    expect(DOM.appContainer.hidden).toBe(true);
    expect(getTecnicoAutenticado()).toBe('');
    expect(DOM.sidebarTecnico.textContent).toBe('');
    expect(
      fetchMock.mock.calls.some(
        ([url, options]) => url === AUTH_ENDPOINT && options?.method === 'DELETE'
      )
    ).toBe(true);
  });
});

describe('login — pré-preenchimento do Líder', () => {
  beforeEach(() => {
    createTestDOM();
    localStorage.clear();
    state.iniciais = {};
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('preenche o Líder no formulário novo e preserva no state', () => {
    localStorage.setItem(AUTH_TECNICO_KEY, 'Ana Souza');
    resetForm();
    expect(document.getElementById('lider').value).toBe('Ana Souza');
    expect(state.iniciais.lider).toBe('Ana Souza');
  });

  it('não preenche quando não há técnico logado', () => {
    resetForm();
    expect(document.getElementById('lider').value).toBe('');
  });

  it('não sobrescreve um Líder já escolhido', () => {
    localStorage.setItem(AUTH_TECNICO_KEY, 'Ana Souza');
    renderIniciais();
    const lider = document.getElementById('lider');
    const outra = Array.from(lider.options).find(opt => opt.value);
    lider.value = outra.value;
    expect(preencherLiderComTecnico('Ana Souza')).toBe(false);
    expect(lider.value).toBe(outra.value);
  });

  it('encontra a opção sem diferenciar maiúsculas/minúsculas', () => {
    localStorage.setItem(AUTH_TECNICO_KEY, 'ANA');
    renderIniciais();
    const lider = document.getElementById('lider');
    const option = Array.from(lider.options).find(opt => opt.value);
    preencherLiderComTecnico('ANA');
    expect(lider.value.toUpperCase()).toBe('ANA');
    expect(option).toBeTruthy();
  });
});
