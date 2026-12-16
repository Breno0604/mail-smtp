import { DOM } from './dom.js';
import { ATTACHMENTS_MIN, ATTACHMENTS_MAX } from './limits.js';

let toastTimer = null;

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
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => DOM.toast.classList.remove('show'), 3500);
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

export function setFieldError(el, message) {
  const span = findFieldErrorSpan(el);
  if (span) {
    span.textContent = message;
    span.classList.add('show');
  }
}

export function clearFieldError(el) {
  const span = findFieldErrorSpan(el);
  if (span) {
    span.textContent = '';
    span.classList.remove('show');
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
 * @param {string} bodyContent - Message content (textContent by default)
 * @param {object} [options]
 * @param {boolean} [options.useHtml=false] - Use innerHTML instead of textContent
 * @returns {Promise<boolean>}
 */
export function showModalElements(
  overlay,
  bodyEl,
  confirmBtn,
  cancelBtn,
  bodyContent,
  options = {}
) {
  return new Promise(resolve => {
    if (options.useHtml) {
      bodyEl.innerHTML = bodyContent;
    } else {
      bodyEl.textContent = bodyContent;
    }
    overlay.classList.remove('hidden');

    const cleanup = () => {
      overlay.classList.add('hidden');
      confirmBtn.onclick = null;
      cancelBtn.onclick = null;
    };

    confirmBtn.onclick = () => {
      cleanup();
      resolve(true);
    };

    cancelBtn.onclick = () => {
      cleanup();
      resolve(false);
    };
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

export function showAnexosModal() {
  DOM.anexosModalText.textContent = `O formulário deve conter no mínimo ${ATTACHMENTS_MIN} e no máximo ${ATTACHMENTS_MAX} anexos.`;
  DOM.anexosModal.classList.remove('hidden');

  DOM.anexosModalClose.onclick = () => {
    DOM.anexosModal.classList.add('hidden');
    DOM.anexosModalClose.onclick = null;
    DOM.secAnexos.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // Pequeno delay para garantir que o scroll terminou antes de focar
    setTimeout(() => {
      DOM.secAnexos.setAttribute('tabindex', '-1');
      DOM.secAnexos.focus();
    }, 400);
  };
}

export function showSendModal(msg, { offerNew = false, title = 'Envio de email' } = {}) {
  const titleEl = document.getElementById('send-modal-title');
  if (titleEl) titleEl.textContent = title;
  DOM.sendModalText.textContent = msg;
  DOM.sendModal.classList.remove('hidden');
  DOM.sendModalNew.classList.toggle('hidden', !offerNew);

  const close = () => {
    DOM.sendModal.classList.add('hidden');
    DOM.sendModalClose.onclick = null;
    DOM.sendModalNew.onclick = null;
    DOM.sendModal.onclick = null;
  };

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
