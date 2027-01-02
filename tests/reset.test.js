import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetForm } from '../scripts/reset.js';
import { renderPreviews } from '../scripts/attachments.js';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state, createDefaultEquipamentos } from '../scripts/state.js';

describe('reset', () => {
  beforeEach(() => {
    createTestDOM();

    // Set up populated state
    state.iniciais = { uc: '12345', os: '67890' };
    state.equipamentos = createDefaultEquipamentos();
    state.equipamentos.instaladoEquip = 'SIM';
    state.equipamentos.instalados.medidor = '1';
    state.equipamentos.checkboxes.instalados.medidor = true;
    state.attachments = [new File(['test'], 'test.jpg', { type: 'image/jpeg' })];
    state.lastTipoOrdem = 'ADEQUACAO SMF';
    state.currentUUID = 'test-uuid-123';
    state.iniciaisValido = true;
    state.status = 'changed';
    state._createdAt = '2024-01-01T00:00:00.000Z';
    state.retorno = { descricao: 'some description' };

    // Populate some DOM elements
    DOM.retornoCampos.innerHTML = '<p>retorno content</p>';
    DOM.revisaoCampos.innerHTML = '<p>descricao content</p>';
    DOM.retornoInfo.classList.remove('hidden');
    DOM.previewGrid.innerHTML = '<div class="preview-item">preview</div>';
    DOM.errorMsg.style.display = 'block';
    DOM.errorMsg.textContent = 'Some error';
    localStorage.setItem('currentUUID', 'test-uuid-123');
  });

  afterEach(() => {
    delete navigator.geolocation;
  });

  describe('resetForm', () => {
    it('resets state for a new form', () => {
      resetForm();

      expect(state.iniciais).not.toEqual({});
      expect(state.iniciais.uc).toBe('');
      expect(state.iniciais.os).toBe('');
      expect(state.iniciais.lider).toBe('');
      expect(state.iniciais['tipo-ordem']).toBe('');
      expect(state.status).toBe('draft');
      expect(state.equipamentos.instaladoEquip).toBe('');
      expect(state.equipamentos.retiradoEquip).toBe('');
      expect(state.equipamentos.instalados.medidor).toBe('');
      expect(state.equipamentos.checkboxes.instalados.medidor).toBe(false);
      expect(state.attachments).toEqual([]);
      expect(state.lastTipoOrdem).toBe('');
      expect(state.currentUUID).toBe('');
      expect(state._createdAt).toBeNull();
      expect(state.iniciaisValido).toBe(false);
    });

    it('clears form DOM, file count and error message', () => {
      resetForm();

      expect(DOM.retornoCampos.innerHTML).toBe('');
      expect(DOM.revisaoCampos.innerHTML).toBe('');
      expect(DOM.retornoInfo.classList.contains('hidden')).toBe(true);
      expect(DOM.checkboxesInstalados.children.length).toBeGreaterThan(0);
      expect(DOM.camposInstalados.innerHTML).toBe('');
      expect(DOM.camposRetirados.innerHTML).toBe('');
      expect(DOM.previewGrid.innerHTML).toBe('');
      expect(DOM.fileCount.textContent).toBe('0/12');
      expect(DOM.errorMsg.style.display).toBe('none');
    });

    it('removes currentUUID from localStorage', () => {
      resetForm();
      expect(localStorage.getItem('currentUUID')).toBeNull();
    });

    it('limpa o erro dos selects de equipamentos', () => {
      DOM.instaladoEquip.classList.add('error');
      DOM.retiradoEquip.classList.add('error');
      DOM.instaladoEquip.setAttribute('aria-invalid', 'true');

      resetForm();

      expect(DOM.instaladoEquip.classList.contains('error')).toBe(false);
      expect(DOM.retiradoEquip.classList.contains('error')).toBe(false);
      expect(DOM.instaladoEquip.hasAttribute('aria-invalid')).toBe(false);
    });

    it('remove is-filled dos selects estáticos de equipamentos', () => {
      DOM.instaladoEquip.value = 'SIM';
      DOM.instaladoEquip.classList.add('is-filled');
      DOM.retiradoEquip.value = 'NAO';
      DOM.retiradoEquip.classList.add('is-filled');

      resetForm();

      expect(DOM.instaladoEquip.value).toBe('');
      expect(DOM.instaladoEquip.classList.contains('is-filled')).toBe(false);
      expect(DOM.retiradoEquip.value).toBe('');
      expect(DOM.retiradoEquip.classList.contains('is-filled')).toBe(false);
      expect(document.getElementById('lider').classList.contains('is-filled')).toBe(false);
    });

    it('revoga as URLs de preview ao limpar a grade', () => {
      const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      state.attachments = [new File(['img'], 'foto.jpg', { type: 'image/jpeg' })];
      renderPreviews();
      expect(DOM.previewGrid.querySelectorAll('.preview-item')).toHaveLength(1);

      resetForm();

      expect(revokeSpy).toHaveBeenCalled();
      expect(DOM.previewGrid.innerHTML).toBe('');
      revokeSpy.mockRestore();
    });

    it('não solicita a localização ao iniciar um novo formulário', () => {
      const getCurrentPosition = vi.fn();
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: { getCurrentPosition },
      });

      resetForm();

      expect(getCurrentPosition).not.toHaveBeenCalled();
    });
  });
});
