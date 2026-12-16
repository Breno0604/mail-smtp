import { describe, it, expect, beforeEach, vi } from 'vitest';
import { showError, hideError, showToast, showConfirm, showSendModal } from '../scripts/ui.js';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';

describe('ui', () => {
  beforeEach(() => {
    createTestDOM();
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

    it('should resolve true when OK is clicked', async () => {
      const promise = showConfirm('Confirm?');
      const okBtn = document.getElementById('confirm-modal-ok');
      okBtn.click();
      const result = await promise;
      expect(result).toBe(true);
    });

    it('should resolve false when Cancel is clicked', async () => {
      const promise = showConfirm('Confirm?');
      const cancelBtn = document.getElementById('confirm-modal-cancel');
      cancelBtn.click();
      const result = await promise;
      expect(result).toBe(false);
    });

    it('should hide modal after OK is clicked', async () => {
      const promise = showConfirm('Confirm?');
      const okBtn = document.getElementById('confirm-modal-ok');
      okBtn.click();
      await promise;
      const modal = document.getElementById('confirm-modal');
      expect(modal.classList.contains('hidden')).toBe(true);
    });

    it('should hide modal after Cancel is clicked', async () => {
      const promise = showConfirm('Confirm?');
      const cancelBtn = document.getElementById('confirm-modal-cancel');
      cancelBtn.click();
      await promise;
      const modal = document.getElementById('confirm-modal');
      expect(modal.classList.contains('hidden')).toBe(true);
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

    it('should call cleanup after resolving', async () => {
      const promise = showConfirm('Test');
      const okBtn = document.getElementById('confirm-modal-ok');
      okBtn.click();
      await promise;
      // After resolution, clicking OK again should have no effect
      okBtn.click(); // No handler should remain
      const modal = document.getElementById('confirm-modal');
      expect(modal.classList.contains('hidden')).toBe(true);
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
});
