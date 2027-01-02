import { DOM } from './dom.js';
import { ATTACHMENTS_MIN, ATTACHMENTS_MAX } from './limits.js';

let toastTimer = null;
let errorSpanSeq = 0;
let activeModalKeydown = null;
let activeAnexosModalKeydown = null;
let activeSendModalKeydown = null;

// Fechadores dos overlays body-level. Módulos que gerenciam o próprio overlay
// (ex.: lightbox em attachments.js) registram aqui para closeAllOverlays().
const overlayClosers = new Map();

export function registerOverlayCloser(key, close) {
  if (!key || typeof close !== 'function') return () => {};
  overlayClosers.set(key, close);
  return () => unregisterOverlayCloser(key, close);
}

function unregisterOverlayCloser(key, close) {
  if (overlayClosers.get(key) === close) overlayClosers.delete(key);
}

/**
 * Fecha todos os overlays body-level (modais, lightbox), cancela Promises
 * pendentes e limpa os botões. Usado quando o login volta a aparecer: a tela
 * de entrada não pode ficar atrás de um modal aberto.
 */
export function closeAllOverlays() {
  for (const close of Array.from(overlayClosers.values())) {
    try {
      close();
    } catch {
      // Um overlay com erro não pode impedir o fechamento dos demais.
    }
  }
  // Fallback para overlays sem fechador registrado (ex.: update-modal do SW).
  const overlays = [
    DOM.confirmModal,
    DOM.dupModal,
    DOM.sendModal,
    DOM.anexosModal,
    DOM.updateModal,
    DOM.lightbox,
  ];
  overlays.forEach(overlay => overlay?.classList.add('hidden'));
}

const MODAL_FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function trapModalFocus(event, container) {
  if (event.key !== 'Tab' || !container) return;
  const items = Array.from(container.querySelectorAll(MODAL_FOCUSABLE)).filter(
    el => !el.hidden && !el.classList?.contains('hidden')
  );
  if (items.length === 0) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (event.shiftKey) {
    if (active === first || !container.contains(active)) {
      event.preventDefault();
      last.focus();
    }
  } else if (active === last || !container.contains(active)) {
    event.preventDefault();
    first.focus();
  }
}

export function showError(msg) {
  DOM.errorMsg.textContent = msg;
  DOM.errorMsg.style.display = 'block';
}

export function hideError() {
  DOM.errorMsg.style.display = 'none';
  DOM.errorMsg.textContent = '';
}

export function showToast(msg, success) {
  if (!DOM.toast) return;
  DOM.toast.textContent = msg;
  DOM.toast.classList.remove('success');
  if (success) DOM.toast.classList.add('success');
  DOM.toast.classList.add('show');
  DOM.toast.onclick = () => {
    clearTimeout(toastTimer);
    DOM.toast.classList.remove('show');
  };
  clearTimeout(toastTimer);
  const duration = success ? 3500 : 5000;
  toastTimer = setTimeout(() => DOM.toast.classList.remove('show'), duration);
}

/**
 * Localiza o span de erro do campo. O layout padrão coloca o span logo após o
 * input; widgets (coordenadas) o mantêm dentro do wrapper do campo.
 */
function findFieldErrorSpan(el) {
  const sibling = el.nextElementSibling;
  if (sibling && sibling.classList.contains('field-error')) return sibling;
  const scope = el.closest('.coord-wrapper') || el.parentElement;
  return scope?.querySelector('.field-error') || null;
}

function addDescribedBy(el, id) {
  const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  if (!ids.includes(id)) ids.push(id);
  el.setAttribute('aria-describedby', ids.join(' '));
}

function removeDescribedBy(el, id) {
  if (!id) return;
  const ids = (el.getAttribute('aria-describedby') || '')
    .split(/\s+/)
    .filter(part => part && part !== id);
  if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
  else el.removeAttribute('aria-describedby');
}

function ensureErrorSpanId(span, el) {
  if (span.id) return span.id;
  span.id = el.id ? `${el.id}-error` : `field-error-${++errorSpanSeq}`;
  return span.id;
}

export function setFieldError(el, message) {
  if (!el) return;
  el.setAttribute('aria-invalid', 'true');
  const span = findFieldErrorSpan(el);
  if (span) {
    span.textContent = message;
    span.classList.add('show');
    addDescribedBy(el, ensureErrorSpanId(span, el));
  }
}

export function clearFieldError(el) {
  if (!el) return;
  el.removeAttribute('aria-invalid');
  const span = findFieldErrorSpan(el);
  if (span) {
    span.textContent = '';
    span.classList.remove('show');
    removeDescribedBy(el, span.id);
  }
}

/**
 * Generic Promise-based modal interaction.
 * Shows an overlay modal with a message and confirm/cancel buttons,
 * resolves with true (confirm) or false (cancel).
 *
 * @param {HTMLElement} overlay - Modal overlay element
 * @param {HTMLElement} bodyEl - Element to set message content on
 * @param {HTMLElement} confirmBtn - Confirm button element
 * @param {HTMLElement} cancelBtn - Cancel button element
 * @param {string} bodyContent - Message content (textContent)
 * @returns {Promise<boolean>}
 */
export function showModalElements(overlay, bodyEl, confirmBtn, cancelBtn, bodyContent) {
  return new Promise(resolve => {
    const previousFocus = document.activeElement;
    bodyEl.textContent = bodyContent;
    overlay.classList.remove('hidden');
    confirmBtn?.focus?.();

    const onKeydown = event => {
      if (event.key === 'Escape') {
        close(false);
        return;
      }
      trapModalFocus(event, overlay);
    };

    // Fechamento forçado (closeAllOverlays) resolve false para não deixar await pendente.
    const forceClose = () => close(false);

    const close = result => {
      overlay.classList.add('hidden');
      confirmBtn.onclick = null;
      cancelBtn.onclick = null;
      document.removeEventListener('keydown', onKeydown);
      if (activeModalKeydown === onKeydown) activeModalKeydown = null;
      unregisterOverlayCloser(overlay, forceClose);
      previousFocus?.focus?.();
      resolve(result);
    };

    confirmBtn.onclick = () => close(true);
    cancelBtn.onclick = () => close(false);

    if (activeModalKeydown) document.removeEventListener('keydown', activeModalKeydown);
    activeModalKeydown = onKeydown;
    document.addEventListener('keydown', onKeydown);
    registerOverlayCloser(overlay, forceClose);
  });
}

export function showConfirm(message, confirmLabel = 'Confirmar', options = {}) {
  const { title = 'Confirmar ação', destructive = false } = options;
  if (DOM.confirmModalTitle) DOM.confirmModalTitle.textContent = title;
  DOM.confirmModalOk.textContent = confirmLabel;
  DOM.confirmModalOk.classList.toggle('btn-danger', destructive);
  DOM.confirmModalOk.classList.toggle('btn-primary', !destructive);
  return showModalElements(
    DOM.confirmModal,
    DOM.confirmModalText,
    DOM.confirmModalOk,
    DOM.confirmModalCancel,
    message
  );
}

export function showAnexosModal(
  message = `O formulário deve conter no mínimo ${ATTACHMENTS_MIN} e no máximo ${ATTACHMENTS_MAX} anexos.`
) {
  const previousFocus = document.activeElement;
  DOM.anexosModalText.textContent = message;
  DOM.anexosModal.classList.remove('hidden');
  if (DOM.fileCount) DOM.fileCount.classList.add('is-warning');
  DOM.anexosModalClose?.focus?.();

  const onKeydown = event => {
    if (event.key === 'Escape') {
      close();
      return;
    }
    trapModalFocus(event, DOM.anexosModal);
  };

  const close = ({ restoreFocus = true } = {}) => {
    DOM.anexosModal.classList.add('hidden');
    DOM.anexosModalClose.onclick = null;
    DOM.anexosModal.onclick = null;
    document.removeEventListener('keydown', onKeydown);
    if (activeAnexosModalKeydown === onKeydown) activeAnexosModalKeydown = null;
    unregisterOverlayCloser('anexos-modal', forceClose);
    if (!restoreFocus) return;
    if (DOM.secAnexos) {
      DOM.secAnexos.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => {
        DOM.secAnexos.setAttribute('tabindex', '-1');
        DOM.secAnexos.focus();
      }, 400);
    } else {
      previousFocus?.focus?.();
    }
  };

  // Fechamento forçado não devolve o foco para a seção escondida do app.
  const forceClose = () => close({ restoreFocus: false });

  if (activeAnexosModalKeydown) document.removeEventListener('keydown', activeAnexosModalKeydown);
  activeAnexosModalKeydown = onKeydown;
  registerOverlayCloser('anexos-modal', forceClose);
  DOM.anexosModalClose.onclick = close;
  DOM.anexosModal.onclick = e => {
    if (e.target === DOM.anexosModal) close();
  };
  document.addEventListener('keydown', onKeydown);
}

export function showSendModal(msg, { offerNew = false, title = 'Envio de email' } = {}) {
  const previousFocus = document.activeElement;
  const titleEl = document.getElementById('send-modal-title');
  if (titleEl) titleEl.textContent = title;
  DOM.sendModalText.textContent = msg;
  DOM.sendModal.dataset.state = offerNew ? 'success' : 'error';
  DOM.sendModal.classList.remove('hidden');
  DOM.sendModalNew.classList.toggle('hidden', !offerNew);
  (offerNew ? DOM.sendModalNew : DOM.sendModalClose)?.focus?.();

  const onKeydown = event => {
    if (event.key === 'Escape') {
      close();
      return;
    }
    trapModalFocus(event, DOM.sendModal);
  };

  const close = ({ restoreFocus = true } = {}) => {
    DOM.sendModal.classList.add('hidden');
    DOM.sendModalClose.onclick = null;
    DOM.sendModalNew.onclick = null;
    DOM.sendModal.onclick = null;
    document.removeEventListener('keydown', onKeydown);
    if (activeSendModalKeydown === onKeydown) activeSendModalKeydown = null;
    unregisterOverlayCloser('send-modal', forceClose);
    if (restoreFocus) previousFocus?.focus?.();
  };

  // Fechamento forçado não devolve o foco para dentro do app escondido.
  const forceClose = () => close({ restoreFocus: false });

  if (activeSendModalKeydown) document.removeEventListener('keydown', activeSendModalKeydown);
  activeSendModalKeydown = onKeydown;
  registerOverlayCloser('send-modal', forceClose);
  document.addEventListener('keydown', onKeydown);

  DOM.sendModalClose.onclick = close;
  DOM.sendModalNew.onclick = offerNew
    ? () => {
        close();
        DOM.btnNovoForm.click();
      }
    : null;
  DOM.sendModal.onclick = e => {
    if (e.target === DOM.sendModal) close();
  };
}
