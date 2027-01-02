import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  showError,
  hideError,
  showToast,
  showConfirm,
  showAnexosModal,
  showSendModal,
  closeAllOverlays,
  registerOverlayCloser,
} from '../scripts/ui.js';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';

describe('ui', () => {
  beforeEach(() => {
    createTestDOM();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('showError', () => {
    it('should display error message text', () => {
      showError('Something went wrong');
      expect(DOM.errorMsg.textContent).toBe('Something went wrong');
    });

    it('should make error message visible', () => {
      showError('Error!');
      expect(DOM.errorMsg.style.display).toBe('block');
    });

    it('should update existing error text', () => {
      showError('First error');
      showError('Second error');
      expect(DOM.errorMsg.textContent).toBe('Second error');
    });
  });

  describe('hideError', () => {
    it('should hide error message', () => {
      DOM.errorMsg.style.display = 'block';
      hideError();
      expect(DOM.errorMsg.style.display).toBe('none');
    });

    it('should clear error text', () => {
      DOM.errorMsg.textContent = 'Some error';
      hideError();
      expect(DOM.errorMsg.textContent).toBe('');
    });

    it('should not throw if already hidden', () => {
      DOM.errorMsg.style.display = 'none';
      expect(() => hideError()).not.toThrow();
    });
  });

  describe('showToast', () => {
    beforeEach(() => {
      // Clear toast state
      DOM.toast.className = '';
      DOM.toast.textContent = '';
    });

    it('should display toast message', () => {
      showToast('Operation successful', true);
      expect(DOM.toast.textContent).toBe('Operation successful');
    });

    it('should add success class when success is true', () => {
      showToast('Success!', true);
      expect(DOM.toast.classList.contains('success')).toBe(true);
    });

    it('should not add success class when success is false', () => {
      showToast('Error occurred', false);
      expect(DOM.toast.classList.contains('success')).toBe(false);
    });

    it('should add show class to toast', () => {
      showToast('Test message', true);
      expect(DOM.toast.classList.contains('show')).toBe(true);
    });

    it('should remove show class after timeout', async () => {
      vi.useFakeTimers();
      showToast('Timed message', true);
      expect(DOM.toast.classList.contains('show')).toBe(true);
      vi.advanceTimersByTime(3500);
      expect(DOM.toast.classList.contains('show')).toBe(false);
      vi.useRealTimers();
    });

    it('should remove previous success class before adding new one', () => {
      showToast('First', true);
      showToast('Second', false);
      expect(DOM.toast.classList.contains('success')).toBe(false);
    });
  });

  describe('showConfirm', () => {
    it('should show the confirm modal', () => {
      showConfirm('Are you sure?');
      const modal = document.getElementById('confirm-modal');
      expect(modal.classList.contains('hidden')).toBe(false);
    });

    it('should set the confirmation message', () => {
      showConfirm('Delete this item?');
      const text = document.getElementById('confirm-modal-text');
      expect(text.textContent).toBe('Delete this item?');
    });

    it('should resolve true and hide modal when OK is clicked', async () => {
      const promise = showConfirm('Confirm?');
      document.getElementById('confirm-modal-ok').click();
      await expect(promise).resolves.toBe(true);
      expect(document.getElementById('confirm-modal').classList.contains('hidden')).toBe(true);
    });

    it('should resolve false and hide modal when Cancel is clicked', async () => {
      const promise = showConfirm('Confirm?');
      document.getElementById('confirm-modal-cancel').click();
      await expect(promise).resolves.toBe(false);
      expect(document.getElementById('confirm-modal').classList.contains('hidden')).toBe(true);
    });

    it('should set a custom confirm label and reset to the default on the next call', () => {
      showConfirm('Atualizar?', 'Atualizar');
      expect(DOM.confirmModalOk.textContent).toBe('Atualizar');

      showConfirm('Continuar?');
      expect(DOM.confirmModalOk.textContent).toBe('Confirmar');
    });

    it('should use default title and primary styling when no options are given', () => {
      showConfirm('Continuar?');
      expect(DOM.confirmModalTitle.textContent).toBe('Confirmar ação');
      expect(DOM.confirmModalOk.classList.contains('btn-primary')).toBe(true);
      expect(DOM.confirmModalOk.classList.contains('btn-danger')).toBe(false);
    });

    it('should apply custom title and destructive styling when requested', () => {
      showConfirm('Excluir?', 'Excluir', { title: 'Excluir registro', destructive: true });
      expect(DOM.confirmModalTitle.textContent).toBe('Excluir registro');
      expect(DOM.confirmModalOk.classList.contains('btn-danger')).toBe(true);
      expect(DOM.confirmModalOk.classList.contains('btn-primary')).toBe(false);

      showConfirm('Continuar?');
      expect(DOM.confirmModalOk.classList.contains('btn-primary')).toBe(true);
      expect(DOM.confirmModalOk.classList.contains('btn-danger')).toBe(false);
    });
  });

  describe('showSendModal', () => {
    it('should hide the "Novo registro" button by default', () => {
      showSendModal('Erro ao enviar');
      expect(DOM.sendModal.classList.contains('hidden')).toBe(false);
      expect(DOM.sendModalText.textContent).toBe('Erro ao enviar');
      expect(DOM.sendModalNew.classList.contains('hidden')).toBe(true);
    });

    it('should show the "Novo registro" button when offerNew is true', () => {
      showSendModal('Email enviado com sucesso!', { offerNew: true });
      expect(DOM.sendModalNew.classList.contains('hidden')).toBe(false);
    });

    it('should close and trigger btnNovoForm when "Novo registro" is clicked', () => {
      const onNovoForm = vi.fn();
      DOM.btnNovoForm.addEventListener('click', onNovoForm);

      showSendModal('Email enviado com sucesso!', { offerNew: true });
      DOM.sendModalNew.click();

      expect(onNovoForm).toHaveBeenCalledTimes(1);
      expect(DOM.sendModal.classList.contains('hidden')).toBe(true);
      expect(DOM.sendModalNew.onclick).toBeNull();
    });

    it('should close via the Fechar button', () => {
      showSendModal('Email enviado com sucesso!', { offerNew: true });
      DOM.sendModalClose.click();
      expect(DOM.sendModal.classList.contains('hidden')).toBe(true);
    });

    it('should remove the "Novo registro" handler when reopened without offerNew', () => {
      const onNovoForm = vi.fn();
      DOM.btnNovoForm.addEventListener('click', onNovoForm);

      showSendModal('Email enviado com sucesso!', { offerNew: true });
      expect(DOM.sendModalNew.classList.contains('hidden')).toBe(false);

      showSendModal('Erro ao enviar');
      expect(DOM.sendModalNew.classList.contains('hidden')).toBe(true);
      expect(DOM.sendModalNew.onclick).toBeNull();

      DOM.sendModalNew.click();
      expect(onNovoForm).not.toHaveBeenCalled();
    });

    it('should close via backdrop click and clear all handlers', () => {
      showSendModal('Email enviado com sucesso!', { offerNew: true });
      DOM.sendModal.click();

      expect(DOM.sendModal.classList.contains('hidden')).toBe(true);
      expect(DOM.sendModal.onclick).toBeNull();
      expect(DOM.sendModalClose.onclick).toBeNull();
      expect(DOM.sendModalNew.onclick).toBeNull();
    });
  });

  describe('focus trap nos modais', () => {
    const pressTab = (options = {}) => {
      const event = new window.KeyboardEvent('keydown', {
        key: 'Tab',
        bubbles: true,
        cancelable: true,
        ...options,
      });
      document.dispatchEvent(event);
      return event;
    };

    it('showModalElements (via showConfirm) prende o foco entre cancelar e confirmar', async () => {
      const promise = showConfirm('Confirmar?');
      expect(document.activeElement).toBe(DOM.confirmModalOk);

      // Tab no último focável volta ao primeiro
      const forward = pressTab();
      expect(forward.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(DOM.confirmModalCancel);

      // Dentro do modal o Tab comum não é interceptado
      expect(pressTab().defaultPrevented).toBe(false);

      // Shift+Tab no primeiro focável volta ao último
      const backward = pressTab({ shiftKey: true });
      expect(backward.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(DOM.confirmModalOk);

      DOM.confirmModalCancel.click();
      await expect(promise).resolves.toBe(false);
    });

    it('showAnexosModal prende o foco no conteúdo do modal', () => {
      vi.useFakeTimers();
      const extra = document.createElement('button');
      extra.type = 'button';
      extra.id = 'anexos-modal-extra';
      DOM.anexosModal.querySelector('.modal').appendChild(extra);

      showAnexosModal('Mensagem');
      expect(document.activeElement).toBe(DOM.anexosModalClose);

      const backward = pressTab({ shiftKey: true });
      expect(backward.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(extra);

      const forward = pressTab();
      expect(forward.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(DOM.anexosModalClose);

      DOM.anexosModalClose.click();
      expect(DOM.anexosModal.classList.contains('hidden')).toBe(true);
      vi.advanceTimersByTime(400);
    });

    it('showSendModal prende o foco entre Fechar e Novo registro', () => {
      showSendModal('Email enviado com sucesso!', { offerNew: true });
      expect(document.activeElement).toBe(DOM.sendModalNew);

      const forward = pressTab();
      expect(forward.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(DOM.sendModalClose);

      const backward = pressTab({ shiftKey: true });
      expect(backward.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(DOM.sendModalNew);

      DOM.sendModalClose.click();
      expect(DOM.sendModal.classList.contains('hidden')).toBe(true);

      // Sem "Novo registro" o único focável é Fechar: o Tab fica preso nele
      showSendModal('Erro ao enviar');
      expect(document.activeElement).toBe(DOM.sendModalClose);
      const only = pressTab();
      expect(only.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(DOM.sendModalClose);
      DOM.sendModalClose.click();
    });
  });

  describe('closeAllOverlays', () => {
    it('fecha o confirm pendente resolvendo false e limpa os handlers', async () => {
      const promise = showConfirm('Excluir?');
      expect(DOM.confirmModal.classList.contains('hidden')).toBe(false);

      closeAllOverlays();

      await expect(promise).resolves.toBe(false);
      expect(DOM.confirmModal.classList.contains('hidden')).toBe(true);
      expect(DOM.confirmModalOk.onclick).toBeNull();
      expect(DOM.confirmModalCancel.onclick).toBeNull();
    });

    it('esconde send, anexos, update, dup e lightbox', () => {
      showSendModal('Erro ao enviar');
      DOM.anexosModal.classList.remove('hidden');
      DOM.updateModal.classList.remove('hidden');
      DOM.dupModal.classList.remove('hidden');
      DOM.lightbox.classList.remove('hidden');

      closeAllOverlays();

      [DOM.sendModal, DOM.anexosModal, DOM.updateModal, DOM.dupModal, DOM.lightbox].forEach(
        overlay => {
          expect(overlay.classList.contains('hidden')).toBe(true);
        }
      );
      expect(DOM.sendModalClose.onclick).toBeNull();
      expect(DOM.sendModalNew.onclick).toBeNull();
    });

    it('aciona fechadores registrados em toda chamada até serem cancelados', () => {
      const closer = vi.fn();
      const unregister = registerOverlayCloser('overlay-de-teste', closer);

      closeAllOverlays();
      closeAllOverlays();
      expect(closer).toHaveBeenCalledTimes(2);

      unregister();
      closeAllOverlays();
      expect(closer).toHaveBeenCalledTimes(2);
    });

    it('permite abrir um novo modal depois de fechar tudo', async () => {
      void showConfirm('Primeiro');
      closeAllOverlays();

      const second = showConfirm('Segundo');
      DOM.confirmModalOk.click();

      await expect(second).resolves.toBe(true);
    });
  });

  describe('reabertura de modal não acumula listeners de keydown', () => {
    const countKeydown = calls => calls.filter(([type]) => type === 'keydown').length;
    let addSpy;
    let removeSpy;

    const keydownCounts = () => ({
      adds: countKeydown(addSpy.mock.calls),
      removes: countKeydown(removeSpy.mock.calls),
    });

    beforeEach(() => {
      addSpy = vi.spyOn(document, 'addEventListener');
      removeSpy = vi.spyOn(document, 'removeEventListener');
    });

    it('showModalElements (via showConfirm)', async () => {
      void showConfirm('Primeiro');
      const before = keydownCounts();
      const second = showConfirm('Segundo');

      // A reabertura descarta o listener anterior antes de registrar o novo
      expect(countKeydown(addSpy.mock.calls) - before.adds).toBe(1);
      expect(countKeydown(removeSpy.mock.calls) - before.removes).toBe(1);

      DOM.confirmModalOk.click();
      await expect(second).resolves.toBe(true);
    });

    it('showAnexosModal', () => {
      vi.useFakeTimers();
      showAnexosModal('Primeiro');
      const before = keydownCounts();
      showAnexosModal('Segundo');

      expect(countKeydown(addSpy.mock.calls) - before.adds).toBe(1);
      expect(countKeydown(removeSpy.mock.calls) - before.removes).toBe(1);

      DOM.anexosModalClose.click();
      vi.advanceTimersByTime(400);
    });

    it('showSendModal', () => {
      showSendModal('Primeiro');
      const before = keydownCounts();
      showSendModal('Segundo');

      expect(countKeydown(addSpy.mock.calls) - before.adds).toBe(1);
      expect(countKeydown(removeSpy.mock.calls) - before.removes).toBe(1);

      DOM.sendModalClose.click();
    });
  });
});
