import { DOM } from './dom.js';
import { logClientEvent } from './telemetry.js';

function initSW() {
  if (!('serviceWorker' in navigator)) return;

  const hadController = !!navigator.serviceWorker.controller;

  navigator.serviceWorker
    .register('/sw.js')
    .then(registration => {
      // Offline, update() rejeita; sem catch vira unhandledrejection.
      Promise.resolve(registration.update()).catch(() => {});

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController) {
          showUpdateModal();
        }
      });
    })
    .catch(err => {
      console.warn('[SW] Registration failed:', err);
      logClientEvent('SW_FAILED', {
        action: 'registrando ou atualizando o aplicativo no navegador',
        message: err?.message,
        errCode: err?.name,
      });
    });
}

function showUpdateModal() {
  const modal = DOM.updateModal;
  const okBtn = DOM.updateModalOk;
  if (!modal || !okBtn) return;

  modal.classList.remove('hidden');

  okBtn.onclick = () => {
    modal.classList.add('hidden');
    location.reload();
  };
}

initSW();
