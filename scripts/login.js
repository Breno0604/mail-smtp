// Tela de entrada por matrícula, controle de acesso e logout.
import { DOM } from './dom.js';
import { closeAllOverlays, showConfirm } from './ui.js';
import { saveState } from './persistence.js';
import { resetForm } from './reset.js';
import { closeSidebar } from './sidebar.js';
import { updateAllFilledClasses } from './filled-state.js';
import { preencherLiderComTecnico } from './iniciais.js';
import {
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
} from './auth.js';

const ERROR_MESSAGES = {
  formato: 'Informe a matrícula com 4 a 6 números.',
  invalida: 'Matrícula inválida.',
  bloqueada: 'Muitas tentativas. Aguarde um pouco e tente novamente.',
  'sem-internet': 'Sem internet. Conecte-se para entrar.',
  servidor: 'Não foi possível entrar. Tente novamente.',
};
const SESSION_EXPIRED_MESSAGE = 'Sua sessão expirou. Entre novamente com a matrícula.';

let submitting = false;
let sessionEpoch = 0;
let sessionListenerRegistered = false;
const boundForms = new WeakSet();
const boundLogoutButtons = new WeakSet();
const loginSuccessListeners = new Set();

// Callback disparado após login bem-sucedido (ex.: limpezas que exigem sessão).
export function onLoginSuccess(callback) {
  if (typeof callback !== 'function') return () => {};
  loginSuccessListeners.add(callback);
  return () => loginSuccessListeners.delete(callback);
}

function notifyLoginSuccess(tecnico) {
  for (const callback of loginSuccessListeners) {
    try {
      callback(tecnico);
    } catch (err) {
      console.error('onLoginSuccess callback error:', err);
    }
  }
}

function setLoginError(message) {
  if (!DOM.loginError) return;
  DOM.loginError.textContent = message || '';
  DOM.loginError.hidden = !message;
}

function setLoginBusy(busy) {
  if (DOM.loginSubmit) {
    DOM.loginSubmit.disabled = busy;
    DOM.loginSubmit.textContent = busy ? 'Entrando...' : 'Entrar';
  }
  if (DOM.loginMatricula) DOM.loginMatricula.disabled = busy;
}

function updateSidebarTecnico(nome) {
  if (DOM.sidebarTecnico) DOM.sidebarTecnico.textContent = nome || '';
}

function showLogin(message = '') {
  // Overlays body-level ficam fora de #app-container: sem isso continuariam
  // interativos sobre a tela de entrada depois que a sessão expira.
  closeAllOverlays();
  closeSidebar();
  if (DOM.appContainer) DOM.appContainer.hidden = true;
  if (DOM.loginScreen) DOM.loginScreen.hidden = false;
  if (DOM.loginMatricula) DOM.loginMatricula.value = '';
  setLoginBusy(false);
  setLoginError(message);
  updateSidebarTecnico('');
  DOM.loginMatricula?.focus?.();
}

function showApp(nome) {
  if (DOM.loginScreen) DOM.loginScreen.hidden = true;
  if (DOM.appContainer) DOM.appContainer.hidden = false;
  if (DOM.loginMatricula) DOM.loginMatricula.value = '';
  setLoginError('');
  updateSidebarTecnico(nome);
}

function lockWithMessage(message) {
  sessionEpoch += 1;
  clearStoredTecnico();
  showLogin(message);
}

function handleMatriculaInput() {
  const el = DOM.loginMatricula;
  if (!el) return;
  const digits = somenteDigitosMatricula(el.value);
  if (el.value !== digits) el.value = digits;
  if (DOM.loginError && !DOM.loginError.hidden) setLoginError('');
}

async function handleLoginSubmit(event) {
  event.preventDefault();
  if (submitting) return;

  const matricula = DOM.loginMatricula ? DOM.loginMatricula.value.trim() : '';
  if (!isMatriculaValida(matricula)) {
    setLoginError(ERROR_MESSAGES.formato);
    DOM.loginMatricula?.focus?.();
    return;
  }

  submitting = true;
  setLoginBusy(true);
  setLoginError('');

  const result = await loginComMatricula(matricula);
  submitting = false;

  if (!result.ok) {
    setLoginBusy(false);
    setLoginError(ERROR_MESSAGES[result.error] || ERROR_MESSAGES.servidor);
    DOM.loginMatricula?.focus?.();
    return;
  }

  sessionEpoch += 1;
  setLoginBusy(false);
  showApp(result.tecnico);
  preencherLiderComTecnico(result.tecnico, { emitirEvento: true });
  notifyLoginSuccess(result.tecnico);
}

async function handleLogout() {
  const confirmed = await showConfirm(
    'Sair do acesso deste aparelho? Você precisará da matrícula para entrar de novo.',
    'Sair',
    { title: 'Sair do acesso', destructive: true }
  );
  if (!confirmed) return;

  closeSidebar();
  let saved = false;
  try {
    saved = await saveState();
  } catch {
    saved = false;
  }
  // Falha ao salvar o formulário atual: aborta o logout e mantém o app aberto.
  if (!saved) return;
  sessionEpoch += 1;
  clearStoredTecnico();
  await logoutRemoto();
  resetForm();
  updateAllFilledClasses();
  showLogin('');
}

async function verificarSessaoEmSegundoPlano() {
  const epoch = sessionEpoch;
  const result = await verificarSessao();
  if (epoch !== sessionEpoch) return;
  if (result.status === 'unauthorized') {
    expireSession();
    return;
  }
  if (result.status === 'ok' && result.tecnico !== getTecnicoAutenticado()) {
    setStoredTecnico(result.tecnico);
    updateSidebarTecnico(result.tecnico);
  }
}

export function initLoginGate() {
  if (!DOM.loginForm || !DOM.loginScreen || !DOM.appContainer) return;

  if (!sessionListenerRegistered) {
    sessionListenerRegistered = true;
    onSessionExpired(() => lockWithMessage(SESSION_EXPIRED_MESSAGE));
  }
  if (!boundForms.has(DOM.loginForm)) {
    boundForms.add(DOM.loginForm);
    DOM.loginForm.addEventListener('submit', handleLoginSubmit);
    DOM.loginSubmit?.addEventListener('click', handleLoginSubmit);
    DOM.loginMatricula?.addEventListener('input', handleMatriculaInput);
  }
  if (DOM.btnSair && !boundLogoutButtons.has(DOM.btnSair)) {
    boundLogoutButtons.add(DOM.btnSair);
    DOM.btnSair.addEventListener('click', handleLogout);
  }

  const tecnicoSalvo = getTecnicoAutenticado();
  if (tecnicoSalvo) {
    showApp(tecnicoSalvo);
    verificarSessaoEmSegundoPlano();
  } else {
    showLogin('');
  }
}
