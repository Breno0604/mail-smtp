import { describe, it, expect, beforeEach } from 'vitest';
import {
  renderEquipamentos,
  toggleSectionVisibility,
  toggleFieldVisibility,
  updateFieldValue,
} from '../scripts/equipment.js';
import { validateSection } from '../scripts/validation.js';
import { createTestDOM } from './helpers/dom-fixture.js';
import { state } from '../scripts/state.js';
import { EQUIPMENT_KEYS } from '../scripts/equipment-keys.js';

function renderedKeys(tipo) {
  return Array.from(document.querySelectorAll(`#campos-${tipo} > [data-equip]`)).map(
    el => el.dataset.equip
  );
}

describe('equipment', () => {
  beforeEach(() => {
    createTestDOM();
    state.equipamentos = {
      instaladoEquip: 'NAO',
      retiradoEquip: 'NAO',
      instalados: {
        medidor: '',
        conjunto: '',
        display: '',
        tc_fase_a: '',
        tc_fase_b: '',
        tc_fase_c: '',
        tp_fase_a: '',
        tp_fase_b: '',
        tp_fase_c: '',
      },
      retirados: {
        medidor: '',
        conjunto: '',
        display: '',
        tc_fase_a: '',
        tc_fase_b: '',
        tc_fase_c: '',
        tp_fase_a: '',
        tp_fase_b: '',
        tp_fase_c: '',
      },
      checkboxes: {
        instalados: {
          medidor: false,
          conjunto: false,
          display: false,
          tc_fase_a: false,
          tc_fase_b: false,
          tc_fase_c: false,
          tp_fase_a: false,
          tp_fase_b: false,
          tp_fase_c: false,
        },
        retirados: {
          medidor: false,
          conjunto: false,
          display: false,
          tc_fase_a: false,
          tc_fase_b: false,
          tc_fase_c: false,
          tp_fase_a: false,
          tp_fase_b: false,
          tp_fase_c: false,
        },
      },
    };
    state.attachments = [];
  });

  describe('renderEquipamentos', () => {
    it('should render checkboxes for instalados section', () => {
      renderEquipamentos();
      const checkboxes = document.querySelectorAll('#checkboxes-instalados .equip-checkbox');
      expect(checkboxes.length).toBe(9);
    });

    it('should render checkboxes for retirados section', () => {
      renderEquipamentos();
      const checkboxes = document.querySelectorAll('#checkboxes-retirados .equip-checkbox');
      expect(checkboxes.length).toBe(9);
    });

    it('should label each checkbox correctly', () => {
      renderEquipamentos();
      const labels = document.querySelectorAll('#checkboxes-instalados label');
      expect(labels[0].textContent).toBe('MEDIDOR');
      expect(labels[1].textContent).toBe('CONJUNTO');
      expect(labels[2].textContent).toBe('DISPLAY');
    });

    it('should restore checked state from state', () => {
      state.equipamentos.checkboxes.instalados.medidor = true;
      state.equipamentos.instalados.medidor = '123';
      renderEquipamentos();
      const checkbox = document.querySelector('[data-tipo="instalados"][data-equip="medidor"]');
      expect(checkbox.checked).toBe(true);
    });
  });

  describe('toggleSectionVisibility', () => {
    it('should show section when select value is SIM', () => {
      document.getElementById('instalado-equip').value = 'SIM';
      toggleSectionVisibility('instalados');
      const section = document.getElementById('sec-equip-instalados');
      expect(section.classList.contains('hidden')).toBe(false);
    });

    it('should hide section when select value is NAO', () => {
      document.getElementById('instalado-equip').value = 'SIM';
      toggleSectionVisibility('instalados');
      document.getElementById('instalado-equip').value = 'NAO';
      toggleSectionVisibility('instalados');
      const section = document.getElementById('sec-equip-instalados');
      expect(section.classList.contains('hidden')).toBe(true);
    });

    it('should update state.instaladoEquip when toggling', () => {
      document.getElementById('instalado-equip').value = 'SIM';
      toggleSectionVisibility('instalados');
      expect(state.equipamentos.instaladoEquip).toBe('SIM');

      document.getElementById('instalado-equip').value = 'NAO';
      toggleSectionVisibility('instalados');
      expect(state.equipamentos.instaladoEquip).toBe('NAO');
    });
  });

  describe('toggleFieldVisibility', () => {
    it('should show field input when checkbox is checked', () => {
      renderEquipamentos();
      toggleFieldVisibility('instalados', 'medidor', true);
      const field = document.querySelector('#campos-instalados [data-equip="medidor"]');
      expect(field).toBeTruthy();
    });

    it('should hide field input when checkbox is unchecked', () => {
      renderEquipamentos();
      toggleFieldVisibility('instalados', 'medidor', true);
      toggleFieldVisibility('instalados', 'medidor', false);
      const field = document.querySelector('#campos-instalados [data-equip="medidor"]');
      expect(field).toBeNull();
    });

    it('should update checkbox state on toggle', () => {
      renderEquipamentos();
      toggleFieldVisibility('instalados', 'medidor', true);
      expect(state.equipamentos.checkboxes.instalados.medidor).toBe(true);
      toggleFieldVisibility('instalados', 'medidor', false);
      expect(state.equipamentos.checkboxes.instalados.medidor).toBe(false);
    });

    it('should clear field value when unchecking', () => {
      state.equipamentos.instalados.medidor = '123';
      renderEquipamentos();
      toggleFieldVisibility('instalados', 'medidor', true);
      toggleFieldVisibility('instalados', 'medidor', false);
      expect(state.equipamentos.instalados.medidor).toBe('');
    });
  });

  describe('ordem fixa dos campos exibidos', () => {
    const fixedOrder = EQUIPMENT_KEYS.map(equip => equip.key);

    it('should render instalados fields in fixed order regardless of checkbox order', () => {
      renderEquipamentos();
      [...fixedOrder].reverse().forEach(key => toggleFieldVisibility('instalados', key, true));
      expect(renderedKeys('instalados')).toEqual(fixedOrder);
    });

    it('should render retirados fields in fixed order regardless of checkbox order', () => {
      renderEquipamentos();
      [...fixedOrder].reverse().forEach(key => toggleFieldVisibility('retirados', key, true));
      expect(renderedKeys('retirados')).toEqual(fixedOrder);
    });

    it('should keep fixed position after unchecking and checking a field again', () => {
      renderEquipamentos();
      toggleFieldVisibility('instalados', 'medidor', true);
      toggleFieldVisibility('instalados', 'conjunto', true);
      toggleFieldVisibility('instalados', 'medidor', false);
      toggleFieldVisibility('instalados', 'medidor', true);
      expect(renderedKeys('instalados')).toEqual(['medidor', 'conjunto']);
    });

    it('should restore fixed order from saved state with unordered checkbox keys', () => {
      state.equipamentos.instaladoEquip = 'SIM';
      state.equipamentos.checkboxes.instalados = {
        tp_fase_c: true,
        medidor: true,
        tc_fase_a: true,
      };

      renderEquipamentos();

      expect(renderedKeys('instalados')).toEqual(['medidor', 'tc_fase_a', 'tp_fase_c']);
    });
  });

  describe('updateFieldValue', () => {
    it('should update state when field value changes', () => {
      updateFieldValue('instalados', 'medidor', '555');
      expect(state.equipamentos.instalados.medidor).toBe('555');
    });

    it('should update retirados field values', () => {
      updateFieldValue('retirados', 'display', '999');
      expect(state.equipamentos.retirados.display).toBe('999');
    });
  });

  describe('full render and restore cycle', () => {
    it('should restore field values from state after render', () => {
      state.equipamentos.instaladoEquip = 'SIM';
      state.equipamentos.checkboxes.instalados.medidor = true;
      state.equipamentos.checkboxes.instalados.conjunto = true;
      state.equipamentos.instalados.medidor = '111';
      state.equipamentos.instalados.conjunto = '222';

      renderEquipamentos();

      const instaladoCheckbox = document.querySelector(
        '[data-tipo="instalados"][data-equip="medidor"]'
      );
      expect(instaladoCheckbox.checked).toBe(true);

      const conjInput = document.querySelector('#campos-instalados [data-equip="conjunto"] input');
      expect(conjInput.value).toBe('222');
      expect(conjInput.classList.contains('is-filled')).toBe(true);
    });
  });

  describe('limpeza do estado de erro em Equipamentos', () => {
    function markError(el) {
      el.classList.add('error');
      el.setAttribute('aria-invalid', 'true');
    }

    it('limpa o erro do select estático ao escolher uma opção', () => {
      renderEquipamentos();
      const instalado = document.getElementById('instalado-equip');
      const retirado = document.getElementById('retirado-equip');
      markError(instalado);
      markError(retirado);

      instalado.value = 'SIM';
      instalado.dispatchEvent(new Event('change', { bubbles: true }));
      expect(instalado.classList.contains('error')).toBe(false);
      expect(instalado.hasAttribute('aria-invalid')).toBe(false);

      retirado.value = 'NAO';
      retirado.dispatchEvent(new Event('change', { bubbles: true }));
      expect(retirado.classList.contains('error')).toBe(false);
      expect(retirado.hasAttribute('aria-invalid')).toBe(false);
    });

    it('limpa o erro do campo numérico no input', () => {
      renderEquipamentos();
      toggleFieldVisibility('instalados', 'medidor', true);
      const input = document.querySelector('#campos-instalados input[type="number"]');
      markError(input);

      input.value = '12';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(input.classList.contains('error')).toBe(false);
      expect(input.hasAttribute('aria-invalid')).toBe(false);
    });

    it('limpa o erro do campo numérico no change', () => {
      renderEquipamentos();
      toggleFieldVisibility('instalados', 'medidor', true);
      const input = document.querySelector('#campos-instalados input[type="number"]');
      markError(input);

      input.value = '7';
      input.dispatchEvent(new Event('change', { bubbles: true }));
      expect(input.classList.contains('error')).toBe(false);
    });

    it('renderEquipamentos limpa o erro dos selects de controle', () => {
      renderEquipamentos();
      const instalado = document.getElementById('instalado-equip');
      const retirado = document.getElementById('retirado-equip');
      markError(instalado);
      markError(retirado);

      renderEquipamentos();

      expect(instalado.classList.contains('error')).toBe(false);
      expect(retirado.classList.contains('error')).toBe(false);
      expect(instalado.hasAttribute('aria-invalid')).toBe(false);
    });

    it('mantém a regra do grupo SIM na revalidação', () => {
      renderEquipamentos();
      const instalado = document.getElementById('instalado-equip');
      const retirado = document.getElementById('retirado-equip');
      instalado.value = 'SIM';
      toggleSectionVisibility('instalados');
      retirado.value = 'NAO';
      state.equipamentos.retiradoEquip = 'NAO';

      expect(validateSection(2)).toBe(false);
      expect(instalado.classList.contains('error')).toBe(true);

      // A limpeza reativa não aprova o grupo incompleto
      instalado.dispatchEvent(new Event('change', { bubbles: true }));
      expect(instalado.classList.contains('error')).toBe(false);

      expect(validateSection(2)).toBe(false);
      expect(instalado.classList.contains('error')).toBe(true);
    });
  });

  describe('mensagens de erro visíveis em Equipamentos', () => {
    const errorSpanFor = el => el.parentElement.querySelector('.field-error');

    it('mostra "Campo obrigatório" quando nenhum equipamento foi selecionado', () => {
      renderEquipamentos();
      const instalado = document.getElementById('instalado-equip');
      document.getElementById('retirado-equip').value = 'NAO';
      instalado.value = '';

      expect(validateSection(2)).toBe(false);
      const span = errorSpanFor(instalado);
      expect(span.textContent).toBe('Campo obrigatório');
      expect(span.classList.contains('show')).toBe(true);
    });

    it('mostra "Selecione e preencha pelo menos um equipamento" com SIM sem checkbox marcado', () => {
      renderEquipamentos();
      const instalado = document.getElementById('instalado-equip');
      instalado.value = 'SIM';
      document.getElementById('retirado-equip').value = 'NAO';

      expect(validateSection(2)).toBe(false);
      expect(errorSpanFor(instalado).textContent).toBe(
        'Selecione e preencha pelo menos um equipamento'
      );
    });

    it('mostra "Campo obrigatório" na quantidade vazia do campo dinâmico', () => {
      renderEquipamentos();
      toggleFieldVisibility('instalados', 'medidor', true);
      document.getElementById('instalado-equip').value = 'SIM';
      document.getElementById('retirado-equip').value = 'NAO';

      expect(validateSection(2)).toBe(false);
      const input = document.querySelector('#campos-instalados input[type="number"]');
      expect(errorSpanFor(input).textContent).toBe('Campo obrigatório');
    });

    it('mostra "Informe um número inteiro maior que zero." para quantidade inválida', () => {
      renderEquipamentos();
      toggleFieldVisibility('instalados', 'medidor', true);
      document.getElementById('instalado-equip').value = 'SIM';
      document.getElementById('retirado-equip').value = 'NAO';
      const input = document.querySelector('#campos-instalados input[type="number"]');

      ['0', '1.5', '-2'].forEach(value => {
        input.value = value;
        expect(validateSection(2)).toBe(false);
        expect(errorSpanFor(input).textContent).toBe('Informe um número inteiro maior que zero.');
      });
    });

    it('limpa a mensagem quando a quantidade passa a ser válida', () => {
      renderEquipamentos();
      toggleFieldVisibility('instalados', 'medidor', true);
      document.getElementById('instalado-equip').value = 'SIM';
      document.getElementById('retirado-equip').value = 'NAO';
      const input = document.querySelector('#campos-instalados input[type="number"]');
      input.value = '0';
      expect(validateSection(2)).toBe(false);

      input.value = '3';
      expect(validateSection(2)).toBe(true);
      expect(errorSpanFor(input).textContent).toBe('');
      expect(errorSpanFor(input).classList.contains('show')).toBe(false);
    });
  });

  describe('clearSection on hide', () => {
    it('should clear all fields when hiding section', () => {
      state.equipamentos.instaladoEquip = 'SIM';
      state.equipamentos.checkboxes.instalados.medidor = true;
      state.equipamentos.checkboxes.instalados.display = true;
      state.equipamentos.instalados.medidor = '111';
      state.equipamentos.instalados.display = '222';
      renderEquipamentos();

      // Hide section
      document.getElementById('instalado-equip').value = 'NAO';
      toggleSectionVisibility('instalados');

      // State should be cleared
      expect(state.equipamentos.instalados.medidor).toBe('');
      expect(state.equipamentos.instalados.display).toBe('');
      expect(state.equipamentos.checkboxes.instalados.medidor).toBe(false);
      expect(state.equipamentos.checkboxes.instalados.display).toBe(false);

      // DOM fields should be removed
      const campos = document.getElementById('campos-instalados');
      expect(campos.innerHTML).toBe('');
    });
  });
});
