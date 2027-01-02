import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  validateSection,
  validateAll,
  validateCoordinates,
  addBlurValidation,
  COORDINATES_MESSAGE,
  COORDINATES_RANGE_MESSAGE,
} from '../scripts/validation.js';
import { DOM } from '../scripts/dom.js';
import { createTestDOM } from './helpers/dom-fixture.js';
import { state, createDefaultEquipamentos } from '../scripts/state.js';
import { renderIniciais } from '../scripts/iniciais.js';
import { renderRetorno } from '../scripts/retornos.js';

const errorSpanFor = el => el.parentElement.querySelector('.field-error');

describe('validation', () => {
  function setupDOM() {
    createTestDOM();
  }

  function setupEquipmentDOM(instaladoValue, retiradoValue, instaladosData, retiradosData) {
    // Set select values in DOM
    DOM.instaladoEquip.value = instaladoValue || '';
    DOM.retiradoEquip.value = retiradoValue || '';

    // Set state
    state.equipamentos.instaladoEquip = instaladoValue || 'NAO';
    state.equipamentos.retiradoEquip = retiradoValue || 'NAO';
    state.equipamentos.instalados = instaladosData || {
      medidor: '',
      conjunto: '',
      display: '',
      tc_fase_a: '',
      tc_fase_b: '',
      tc_fase_c: '',
      tp_fase_a: '',
      tp_fase_b: '',
      tp_fase_c: '',
    };
    state.equipamentos.retirados = retiradosData || {
      medidor: '',
      conjunto: '',
      display: '',
      tc_fase_a: '',
      tc_fase_b: '',
      tc_fase_c: '',
      tp_fase_a: '',
      tp_fase_b: '',
      tp_fase_c: '',
    };

    // Create input fields in DOM for checked checkboxes
    const camposInstalados = document.getElementById('campos-instalados');
    const camposRetirados = document.getElementById('campos-retirados');
    camposInstalados.innerHTML = '';
    camposRetirados.innerHTML = '';

    // Simulate checkbox states based on what has values
    if (instaladoValue === 'SIM') {
      Object.entries(state.equipamentos.instalados).forEach(([key, val]) => {
        if (val && val.trim() !== '') {
          const wrapper = document.createElement('div');
          wrapper.setAttribute('data-equip', key);
          const input = document.createElement('input');
          input.type = 'number';
          input.setAttribute('data-tipo', 'instalados');
          input.setAttribute('data-equip', key);
          input.value = val;
          wrapper.appendChild(input);
          camposInstalados.appendChild(wrapper);
        }
      });
    }

    if (retiradoValue === 'SIM') {
      Object.entries(state.equipamentos.retirados).forEach(([key, val]) => {
        if (val && val.trim() !== '') {
          const wrapper = document.createElement('div');
          wrapper.setAttribute('data-equip', key);
          const input = document.createElement('input');
          input.type = 'number';
          input.setAttribute('data-tipo', 'retirados');
          input.setAttribute('data-equip', key);
          input.value = val;
          wrapper.appendChild(input);
          camposRetirados.appendChild(wrapper);
        }
      });
    }
  }

  function fillAllRequiredFields() {
    // renderIniciais creates all the fields
    renderIniciais();
    // DOM.tipoOrdem now has a getter that queries the DOM live.
    // No reassignment needed – the getter finds the element automatically.

    document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
    document.getElementById('parceiro').value = 'ANTONIO MAURIELLTON DE ARAUJO MARTINS';
    document.getElementById('municipio').value = 'FORTALEZA';
    document.getElementById('uc').value = '12345';
    document.getElementById('os').value = '67890';
    document.getElementById('notificado').value = 'SIM';
    document.getElementById('placa').value = 'RIE0D84';
    document.getElementById('tipo-ordem').value = 'ADEQUACAO SMF';
    document.getElementById('data').value = '2024-03-15';
    document.getElementById('hora_inicio').value = '08:00';
    document.getElementById('hora_fim').value = '17:00';
    document.getElementById('coordenadas').value = '-3.1245,-38.4156';
  }

  beforeEach(() => {
    setupDOM();
    state.iniciais = {};
    state.iniciaisValido = false;
    state.retorno = {};
    state.equipamentos = createDefaultEquipamentos();
    state.equipamentos.instaladoEquip = 'NAO';
    state.equipamentos.retiradoEquip = 'NAO';
  });

  describe('validateSection(1) - Iniciais', () => {
    it('should return false when all required fields are empty', () => {
      renderIniciais();
      const result = validateSection(1);
      expect(result).toBe(false);
    });

    it('should hide global error when required fields are empty (per-field shown)', () => {
      renderIniciais();
      validateSection(1);
      const errorMsg = document.getElementById('error-msg');
      expect(errorMsg.style.display).toBe('none');
      expect(errorMsg.textContent).toBe('');
    });

    it('should return true when all required fields are filled with valid data', () => {
      fillAllRequiredFields();
      const result = validateSection(1);
      expect(result).toBe(true);
    });

    it('should hide error when validation passes', () => {
      fillAllRequiredFields();
      validateSection(1);
      const errorMsg = document.getElementById('error-msg');
      expect(errorMsg.style.display).toBe('none');
    });

    it('should add error class to empty required fields', () => {
      renderIniciais();
      validateSection(1);
      const fieldsWithRequired = [
        'lider',
        'parceiro',
        'municipio',
        'uc',
        'os',
        'notificado',
        'placa',
        'data',
        'hora_inicio',
        'hora_fim',
        'tipo-ordem',
      ];
      fieldsWithRequired.forEach(name => {
        const el = document.getElementById(name);
        if (el) {
          expect(el.classList.contains('error')).toBe(true);
        }
      });
    });

    it('should remove error class from filled fields', () => {
      fillAllRequiredFields();
      validateSection(1);
      document.querySelectorAll('.error').forEach(el => {
        expect(el.classList.contains('error')).toBe(false);
      });
    });

    it('should return false if data is a future date', () => {
      fillAllRequiredFields();
      const futureDate = new Date();
      futureDate.setFullYear(futureDate.getFullYear() + 1);
      const year = futureDate.getFullYear();
      const month = String(futureDate.getMonth() + 1).padStart(2, '0');
      const day = String(futureDate.getDate()).padStart(2, '0');
      document.getElementById('data').value = `${year}-${month}-${day}`;
      const result = validateSection(1);
      expect(result).toBe(false);
    });

    it('should return true if hora_fim < hora_inicio (overnight)', () => {
      fillAllRequiredFields();
      document.getElementById('hora_inicio').value = '23:00';
      document.getElementById('hora_fim').value = '01:00';
      const result = validateSection(1);
      expect(result).toBe(true);
    });

    it('should return false if hora_fim equals hora_inicio', () => {
      fillAllRequiredFields();
      document.getElementById('hora_inicio').value = '10:00';
      document.getElementById('hora_fim').value = '10:00';
      const result = validateSection(1);
      expect(result).toBe(false);
    });

    it('should pass when hora_fim is greater than hora_inicio', () => {
      fillAllRequiredFields();
      document.getElementById('hora_inicio').value = '08:00';
      document.getElementById('hora_fim').value = '17:00';
      document.getElementById('data').value = '2024-03-15';
      const result = validateSection(1);
      expect(result).toBe(true);
    });

    it('should show inline error span on empty required field', () => {
      renderIniciais();
      validateSection(1);
      const lider = document.getElementById('lider');
      const errorSpan = errorSpanFor(lider);
      expect(errorSpan.classList.contains('field-error')).toBe(true);
      expect(errorSpan.classList.contains('show')).toBe(true);
      expect(errorSpan.textContent).toBe('Campo obrigatório');
    });

    it('should hide inline error span on filled field', () => {
      fillAllRequiredFields();
      validateSection(1);
      const lider = document.getElementById('lider');
      const errorSpan = errorSpanFor(lider);
      expect(errorSpan.classList.contains('show')).toBe(false);
    });

    it('should show "Data não pode ser futura" inline on future date', () => {
      fillAllRequiredFields();
      const futureDate = new Date();
      futureDate.setFullYear(futureDate.getFullYear() + 1);
      const year = futureDate.getFullYear();
      const month = String(futureDate.getMonth() + 1).padStart(2, '0');
      const day = String(futureDate.getDate()).padStart(2, '0');
      document.getElementById('data').value = `${year}-${month}-${day}`;
      validateSection(1);
      const dataEl = document.getElementById('data');
      const errorSpan = errorSpanFor(dataEl);
      expect(errorSpan.textContent).toContain('futura');
    });

    it('should show "Hora fim" inline error when hora_fim equals hora_inicio', () => {
      fillAllRequiredFields();
      document.getElementById('hora_inicio').value = '10:00';
      document.getElementById('hora_fim').value = '10:00';
      validateSection(1);
      const horaFim = document.getElementById('hora_fim');
      const errorSpan = errorSpanFor(horaFim);
      expect(errorSpan.textContent).toContain('Hora fim');
    });

    it('should not show error when hora_fim < hora_inicio (overnight)', () => {
      fillAllRequiredFields();
      document.getElementById('hora_inicio').value = '23:00';
      document.getElementById('hora_fim').value = '01:00';
      validateSection(1);
      const horaFim = document.getElementById('hora_fim');
      const errorSpan = errorSpanFor(horaFim);
      expect(errorSpan.textContent).toBe('');
    });

    // ── Validação de UC (5 a 10 dígitos, apenas números) ──

    it('should reject UC with non-numeric characters', () => {
      renderIniciais();
      document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
      document.getElementById('parceiro').value = 'ANTONIO MAURIELLTON DE ARAUJO MARTINS';
      document.getElementById('municipio').value = 'FORTALEZA';
      document.getElementById('uc').value = 'ABC12';
      document.getElementById('os').value = '67890';
      document.getElementById('notificado').value = 'SIM';
      document.getElementById('placa').value = 'RIE0D84';
      document.getElementById('tipo-ordem').value = 'ADEQUACAO SMF';
      document.getElementById('data').value = '2024-03-15';
      document.getElementById('hora_inicio').value = '08:00';
      document.getElementById('hora_fim').value = '17:00';
      document.getElementById('coordenadas').value = '-3.1245,-38.4156';
      const result = validateSection(1);
      expect(result).toBe(false);
      const ucEl = document.getElementById('uc');
      const errorSpan = errorSpanFor(ucEl);
      expect(errorSpan.textContent).toContain('apenas números');
    });

    it('should reject UC with fewer than 5 digits', () => {
      renderIniciais();
      document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
      document.getElementById('parceiro').value = 'ANTONIO MAURIELLTON DE ARAUJO MARTINS';
      document.getElementById('municipio').value = 'FORTALEZA';
      document.getElementById('uc').value = '1234';
      document.getElementById('os').value = '67890';
      document.getElementById('notificado').value = 'SIM';
      document.getElementById('placa').value = 'RIE0D84';
      document.getElementById('tipo-ordem').value = 'ADEQUACAO SMF';
      document.getElementById('data').value = '2024-03-15';
      document.getElementById('hora_inicio').value = '08:00';
      document.getElementById('hora_fim').value = '17:00';
      document.getElementById('coordenadas').value = '-3.1245,-38.4156';
      const result = validateSection(1);
      expect(result).toBe(false);
      const ucEl = document.getElementById('uc');
      const errorSpan = errorSpanFor(ucEl);
      expect(errorSpan.textContent).toContain('entre 5 e 10');
    });

    it('should reject UC with more than 10 digits', () => {
      renderIniciais();
      document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
      document.getElementById('parceiro').value = 'ANTONIO MAURIELLTON DE ARAUJO MARTINS';
      document.getElementById('municipio').value = 'FORTALEZA';
      document.getElementById('uc').value = '12345678901';
      document.getElementById('os').value = '67890';
      document.getElementById('notificado').value = 'SIM';
      document.getElementById('placa').value = 'RIE0D84';
      document.getElementById('tipo-ordem').value = 'ADEQUACAO SMF';
      document.getElementById('data').value = '2024-03-15';
      document.getElementById('hora_inicio').value = '08:00';
      document.getElementById('hora_fim').value = '17:00';
      document.getElementById('coordenadas').value = '-3.1245,-38.4156';
      const result = validateSection(1);
      expect(result).toBe(false);
      const ucEl = document.getElementById('uc');
      const errorSpan = errorSpanFor(ucEl);
      expect(errorSpan.textContent).toContain('entre 5 e 10');
    });

    it('should accept UC with exactly 5 digits', () => {
      renderIniciais();
      document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
      document.getElementById('parceiro').value = 'ANTONIO MAURIELLTON DE ARAUJO MARTINS';
      document.getElementById('municipio').value = 'FORTALEZA';
      document.getElementById('uc').value = '12345';
      document.getElementById('os').value = '67890';
      document.getElementById('notificado').value = 'SIM';
      document.getElementById('placa').value = 'RIE0D84';
      document.getElementById('tipo-ordem').value = 'ADEQUACAO SMF';
      document.getElementById('data').value = '2024-03-15';
      document.getElementById('hora_inicio').value = '08:00';
      document.getElementById('hora_fim').value = '17:00';
      document.getElementById('coordenadas').value = '-3.1245,-38.4156';
      const result = validateSection(1);
      expect(result).toBe(true);
      expect(document.getElementById('uc').classList.contains('error')).toBe(false);
    });

    it('should accept UC with exactly 10 digits', () => {
      renderIniciais();
      document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
      document.getElementById('parceiro').value = 'ANTONIO MAURIELLTON DE ARAUJO MARTINS';
      document.getElementById('municipio').value = 'FORTALEZA';
      document.getElementById('uc').value = '1234567890';
      document.getElementById('os').value = '67890';
      document.getElementById('notificado').value = 'SIM';
      document.getElementById('placa').value = 'RIE0D84';
      document.getElementById('tipo-ordem').value = 'ADEQUACAO SMF';
      document.getElementById('data').value = '2024-03-15';
      document.getElementById('hora_inicio').value = '08:00';
      document.getElementById('hora_fim').value = '17:00';
      document.getElementById('coordenadas').value = '-3.1245,-38.4156';
      const result = validateSection(1);
      expect(result).toBe(true);
    });

    // ── Validação de OS (5 a 10 caracteres, números e A no início) ──

    it('should reject OS with non-numeric non-A characters', () => {
      renderIniciais();
      document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
      document.getElementById('parceiro').value = 'ANTONIO MAURIELLTON DE ARAUJO MARTINS';
      document.getElementById('municipio').value = 'FORTALEZA';
      document.getElementById('uc').value = '12345';
      document.getElementById('os').value = '6789B';
      document.getElementById('notificado').value = 'SIM';
      document.getElementById('placa').value = 'RIE0D84';
      document.getElementById('tipo-ordem').value = 'ADEQUACAO SMF';
      document.getElementById('data').value = '2024-03-15';
      document.getElementById('hora_inicio').value = '08:00';
      document.getElementById('hora_fim').value = '17:00';
      document.getElementById('coordenadas').value = '-3.1245,-38.4156';
      const result = validateSection(1);
      expect(result).toBe(false);
      const osEl = document.getElementById('os');
      const errorSpan = errorSpanFor(osEl);
      expect(errorSpan.textContent).toContain('apenas números');
    });

    it('should reject OS with A not at the start', () => {
      renderIniciais();
      document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
      document.getElementById('parceiro').value = 'ANTONIO MAURIELLTON DE ARAUJO MARTINS';
      document.getElementById('municipio').value = 'FORTALEZA';
      document.getElementById('uc').value = '12345';
      document.getElementById('os').value = '1234A';
      document.getElementById('notificado').value = 'SIM';
      document.getElementById('placa').value = 'RIE0D84';
      document.getElementById('tipo-ordem').value = 'ADEQUACAO SMF';
      document.getElementById('data').value = '2024-03-15';
      document.getElementById('hora_inicio').value = '08:00';
      document.getElementById('hora_fim').value = '17:00';
      document.getElementById('coordenadas').value = '-3.1245,-38.4156';
      const result = validateSection(1);
      expect(result).toBe(false);
      const osEl = document.getElementById('os');
      const errorSpan = errorSpanFor(osEl);
      expect(errorSpan.textContent).toContain('apenas números');
    });

    it('should reject OS with fewer than 5 characters', () => {
      renderIniciais();
      document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
      document.getElementById('parceiro').value = 'ANTONIO MAURIELLTON DE ARAUJO MARTINS';
      document.getElementById('municipio').value = 'FORTALEZA';
      document.getElementById('uc').value = '12345';
      document.getElementById('os').value = '1234';
      document.getElementById('notificado').value = 'SIM';
      document.getElementById('placa').value = 'RIE0D84';
      document.getElementById('tipo-ordem').value = 'ADEQUACAO SMF';
      document.getElementById('data').value = '2024-03-15';
      document.getElementById('hora_inicio').value = '08:00';
      document.getElementById('hora_fim').value = '17:00';
      document.getElementById('coordenadas').value = '-3.1245,-38.4156';
      const result = validateSection(1);
      expect(result).toBe(false);
      const osEl = document.getElementById('os');
      const errorSpan = errorSpanFor(osEl);
      expect(errorSpan.textContent).toContain('entre 5 e 10 caracteres');
    });

    it('should reject OS with more than 10 characters', () => {
      renderIniciais();
      document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
      document.getElementById('parceiro').value = 'ANTONIO MAURIELLTON DE ARAUJO MARTINS';
      document.getElementById('municipio').value = 'FORTALEZA';
      document.getElementById('uc').value = '12345';
      document.getElementById('os').value = '12345678901';
      document.getElementById('notificado').value = 'SIM';
      document.getElementById('placa').value = 'RIE0D84';
      document.getElementById('tipo-ordem').value = 'ADEQUACAO SMF';
      document.getElementById('data').value = '2024-03-15';
      document.getElementById('hora_inicio').value = '08:00';
      document.getElementById('hora_fim').value = '17:00';
      document.getElementById('coordenadas').value = '-3.1245,-38.4156';
      const result = validateSection(1);
      expect(result).toBe(false);
      const osEl = document.getElementById('os');
      const errorSpan = errorSpanFor(osEl);
      expect(errorSpan.textContent).toContain('entre 5 e 10 caracteres');
    });

    it('should accept OS starting with A followed by numbers (5-10 total)', () => {
      renderIniciais();
      document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
      document.getElementById('parceiro').value = 'ANTONIO MAURIELLTON DE ARAUJO MARTINS';
      document.getElementById('municipio').value = 'FORTALEZA';
      document.getElementById('uc').value = '12345';
      document.getElementById('os').value = 'A1234';
      document.getElementById('notificado').value = 'SIM';
      document.getElementById('placa').value = 'RIE0D84';
      document.getElementById('tipo-ordem').value = 'ADEQUACAO SMF';
      document.getElementById('data').value = '2024-03-15';
      document.getElementById('hora_inicio').value = '08:00';
      document.getElementById('hora_fim').value = '17:00';
      document.getElementById('coordenadas').value = '-3.1245,-38.4156';
      const result = validateSection(1);
      expect(result).toBe(true);
    });

    it('should accept OS with only numbers (5-10 dígitos)', () => {
      renderIniciais();
      document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
      document.getElementById('parceiro').value = 'ANTONIO MAURIELLTON DE ARAUJO MARTINS';
      document.getElementById('municipio').value = 'FORTALEZA';
      document.getElementById('uc').value = '12345';
      document.getElementById('os').value = '67890';
      document.getElementById('notificado').value = 'SIM';
      document.getElementById('placa').value = 'RIE0D84';
      document.getElementById('tipo-ordem').value = 'ADEQUACAO SMF';
      document.getElementById('data').value = '2024-03-15';
      document.getElementById('hora_inicio').value = '08:00';
      document.getElementById('hora_fim').value = '17:00';
      document.getElementById('coordenadas').value = '-3.1245,-38.4156';
      const result = validateSection(1);
      expect(result).toBe(true);
    });

    it('should reject empty coordinates', () => {
      fillAllRequiredFields();
      document.getElementById('coordenadas').value = '';
      const result = validateSection(1);
      expect(result).toBe(false);
      expect(document.getElementById('coordenadas').classList.contains('error')).toBe(true);
      expect(document.querySelector('.coord-wrapper .field-error').textContent).toBe(
        'Campo obrigatório'
      );
    });

    it('should reject coordinates without the mandatory negative signs', () => {
      fillAllRequiredFields();
      document.getElementById('coordenadas').value = '3.1245,-38.4156';
      const result = validateSection(1);
      expect(result).toBe(false);
      expect(document.querySelector('.coord-wrapper .field-error').textContent).toContain(
        'Formato inválido'
      );
    });

    it('should reject coordinates with space after the comma', () => {
      fillAllRequiredFields();
      document.getElementById('coordenadas').value = '-3.1245, -38.4156';
      expect(validateSection(1)).toBe(false);
      expect(document.querySelector('.coord-wrapper .field-error').textContent).toContain(
        'Formato inválido'
      );
    });

    it('should reject coordinates with more than 8 decimal places', () => {
      fillAllRequiredFields();
      document.getElementById('coordenadas').value = '-3.123456789,-38.4156';
      expect(validateSection(1)).toBe(false);
    });

    it('should reject coordinates without the decimal point', () => {
      fillAllRequiredFields();
      document.getElementById('coordenadas').value = '-3,-38.4156';
      expect(validateSection(1)).toBe(false);
    });

    it('should accept coordinates in the required format', () => {
      fillAllRequiredFields();
      document.getElementById('coordenadas').value = '-3.1245,-38.4156';
      expect(validateSection(1)).toBe(true);
      expect(document.getElementById('coordenadas').classList.contains('error')).toBe(false);
      expect(document.querySelector('.coord-wrapper .field-error').textContent).toBe('');
    });

    it('should accept the eight-decimal format from the spec', () => {
      fillAllRequiredFields();
      document.getElementById('coordenadas').value = '-3.12345678,-38.41567890';
      expect(validateSection(1)).toBe(true);
    });

    it('should reject incomplete coordinates', () => {
      fillAllRequiredFields();
      const el = document.getElementById('coordenadas');
      ['-3.1245,', '-3.1245', '-3.1245,-', ',-38.4156'].forEach(value => {
        el.value = value;
        expect(validateSection(1)).toBe(false);
      });
    });

    it('should reject coordinates without the comma separator', () => {
      fillAllRequiredFields();
      document.getElementById('coordenadas').value = '-3.1245-38.4156';
      expect(validateSection(1)).toBe(false);
    });

    it('should reject coordinates with letters or extra signs', () => {
      fillAllRequiredFields();
      const el = document.getElementById('coordenadas');
      ['-3.12a5,-38.4156', '--3.1245,-38.4156', '-3.1245,-+38.4156'].forEach(value => {
        el.value = value;
        expect(validateSection(1)).toBe(false);
      });
    });

    it('should reject latitude or longitude outside the allowed limits with the range message', () => {
      fillAllRequiredFields();
      const el = document.getElementById('coordenadas');
      [
        '-91.12345678,-38.41567890',
        '-3.12345678,-190.41567890',
        '-3.12345678,-180.4156789',
      ].forEach(value => {
        el.value = value;
        expect(validateSection(1)).toBe(false);
        expect(document.querySelector('.coord-wrapper .field-error').textContent).toBe(
          COORDINATES_RANGE_MESSAGE
        );
      });
    });

    it('should reject latitude with more than two integer digits as invalid format', () => {
      fillAllRequiredFields();
      const el = document.getElementById('coordenadas');
      el.value = '-190.12345678,-38.41567890';

      expect(validateSection(1)).toBe(false);
      expect(document.querySelector('.coord-wrapper .field-error').textContent).toBe(
        COORDINATES_MESSAGE
      );
    });

    it('should explain the expected format in the inline error', () => {
      fillAllRequiredFields();
      document.getElementById('coordenadas').value = '3.1245,-38.4156';
      validateSection(1);
      expect(document.querySelector('.coord-wrapper .field-error').textContent).toBe(
        COORDINATES_MESSAGE
      );
    });

    it('should use the exact short message required by the spec', () => {
      expect(COORDINATES_MESSAGE).toBe('Formato inválido. Use -3.12345678,-38.41567890');

      fillAllRequiredFields();
      document.getElementById('coordenadas').value = '3.1245,-38.4156';
      validateSection(1);

      expect(document.querySelector('.coord-wrapper .field-error').textContent).toBe(
        'Formato inválido. Use -3.12345678,-38.41567890'
      );
    });

    it('should expose validateCoordinates for the send-time revalidation', () => {
      fillAllRequiredFields();
      const el = document.getElementById('coordenadas');
      el.value = '-3.12345678,-38.41567890';
      expect(validateCoordinates()).toBe(true);
      el.value = '-3.1245, -38.4156';
      expect(validateCoordinates()).toBe(false);
      expect(el.classList.contains('error')).toBe(true);
    });

    it('should fail closed when the coordinates widget is not in the DOM', () => {
      fillAllRequiredFields();
      document.getElementById('coordenadas').remove();

      state.iniciais = { coordenadas: '3.1245,-38.4156' };
      expect(validateCoordinates()).toBe(false);

      state.iniciais = { coordenadas: '-3.12345678,-38.41567890' };
      expect(validateCoordinates()).toBe(true);

      state.iniciais = {};
      expect(validateCoordinates()).toBe(false);
    });

    it('should keep the coordinates explanation visible alongside other errors', () => {
      fillAllRequiredFields();
      document.getElementById('uc').value = 'abc';
      document.getElementById('coordenadas').value = '3.1245,-38.4156';

      expect(validateAll()).toBe(false);

      expect(document.querySelector('.coord-wrapper .field-error').textContent).toBe(
        COORDINATES_MESSAGE
      );
      expect(document.getElementById('coordenadas').classList.contains('error')).toBe(true);
    });
  });

  describe('validateSection(2) - Equipamentos', () => {
    const emptyGroup = {
      medidor: '',
      conjunto: '',
      display: '',
      tc_fase_a: '',
      tc_fase_b: '',
      tc_fase_c: '',
      tp_fase_a: '',
      tp_fase_b: '',
      tp_fase_c: '',
    };

    it('should return true when both control fields are NAO', () => {
      setupEquipmentDOM('NAO', 'NAO');
      const result = validateSection(2);
      expect(result).toBe(true);
    });

    it('should return false when instalado select is empty', () => {
      setupEquipmentDOM('', 'NAO');
      const result = validateSection(2);
      expect(result).toBe(false);
    });

    it('should return false when retirado select is empty', () => {
      setupEquipmentDOM('NAO', '');
      const result = validateSection(2);
      expect(result).toBe(false);
    });

    it('should return false when instalado is SIM but no equipment fields filled', () => {
      setupEquipmentDOM('SIM', 'NAO', {
        medidor: '',
        conjunto: '',
        display: '',
        tc_fase_a: '',
        tc_fase_b: '',
        tc_fase_c: '',
        tp_fase_a: '',
        tp_fase_b: '',
        tp_fase_c: '',
      });
      const result = validateSection(2);
      expect(result).toBe(false);
    });

    it('should return true when instalado is SIM with at least one value', () => {
      setupEquipmentDOM('SIM', 'NAO', {
        medidor: '12345',
        conjunto: '',
        display: '',
        tc_fase_a: '',
        tc_fase_b: '',
        tc_fase_c: '',
        tp_fase_a: '',
        tp_fase_b: '',
        tp_fase_c: '',
      });
      const result = validateSection(2);
      expect(result).toBe(true);
    });

    it('should return false when retirado is SIM but no equipment fields filled', () => {
      setupEquipmentDOM('NAO', 'SIM', undefined, {
        medidor: '',
        conjunto: '',
        display: '',
        tc_fase_a: '',
        tc_fase_b: '',
        tc_fase_c: '',
        tp_fase_a: '',
        tp_fase_b: '',
        tp_fase_c: '',
      });
      const result = validateSection(2);
      expect(result).toBe(false);
    });

    it('should return true when retirado is SIM with at least one value', () => {
      setupEquipmentDOM('NAO', 'SIM', undefined, {
        display: '67890',
        medidor: '',
        conjunto: '',
        tc_fase_a: '',
        tc_fase_b: '',
        tc_fase_c: '',
        tp_fase_a: '',
        tp_fase_b: '',
        tp_fase_c: '',
      });
      const result = validateSection(2);
      expect(result).toBe(true);
    });

    it('should hide global error when validation finds empty fields', () => {
      setupEquipmentDOM('SIM', 'NAO', {
        medidor: '',
        conjunto: '',
        display: '',
        tc_fase_a: '',
        tc_fase_b: '',
        tc_fase_c: '',
        tp_fase_a: '',
        tp_fase_b: '',
        tp_fase_c: '',
      });
      validateSection(2);
      const errorMsg = document.getElementById('error-msg');
      expect(errorMsg.style.display).toBe('none');
      expect(errorMsg.textContent).toBe('');
    });

    it('should return true for valid equipment with both instalado and retirado', () => {
      setupEquipmentDOM(
        'SIM',
        'SIM',
        {
          medidor: '111',
          conjunto: '',
          display: '',
          tc_fase_a: '',
          tc_fase_b: '',
          tc_fase_c: '',
          tp_fase_a: '',
          tp_fase_b: '',
          tp_fase_c: '',
        },
        {
          display: '222',
          medidor: '',
          conjunto: '',
          tc_fase_a: '',
          tc_fase_b: '',
          tc_fase_c: '',
          tp_fase_a: '',
          tp_fase_b: '',
          tp_fase_c: '',
        }
      );
      const result = validateSection(2);
      expect(result).toBe(true);
    });

    // O select manda: o estado pode estar defasado entre a troca do select e o
    // próximo collectEquipamentos().
    it('should use the select value over a stale state value (NAO wins over old SIM)', () => {
      setupEquipmentDOM('NAO', 'NAO');
      state.equipamentos.instaladoEquip = 'SIM';

      expect(validateSection(2)).toBe(true);
      expect(DOM.instaladoEquip.classList.contains('error')).toBe(false);
    });

    it('should require equipment fields when the select is SIM even if state still says NAO', () => {
      setupEquipmentDOM('SIM', 'NAO', emptyGroup);
      state.equipamentos.instaladoEquip = 'NAO';

      expect(validateSection(2)).toBe(false);
      expect(DOM.instaladoEquip.classList.contains('error')).toBe(true);
    });

    it('should keep an empty ("Selecione") select invalid even when the old state says SIM', () => {
      setupEquipmentDOM('', 'NAO', emptyGroup);
      state.equipamentos.instaladoEquip = 'SIM';

      expect(validateSection(2)).toBe(false);
      expect(DOM.instaladoEquip.classList.contains('error')).toBe(true);
      expect(DOM.retiradoEquip.classList.contains('error')).toBe(false);
    });

    it('should reject equipment quantities that are not positive integers', () => {
      ['0', '1.5', '-2'].forEach(value => {
        setupEquipmentDOM('SIM', 'NAO', { ...emptyGroup, medidor: value });
        expect(validateSection(2)).toBe(false);
      });

      setupEquipmentDOM('SIM', 'NAO', { ...emptyGroup, medidor: '1' });
      expect(validateSection(2)).toBe(true);
    });
  });

  describe('validateSection(3) - Retorno', () => {
    beforeEach(() => {
      // tipo-ordem already exists from createTestDOM()
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
    });

    it('should return false when textarea with data-required is empty', () => {
      renderRetorno();
      const result = validateSection(3);
      expect(result).toBe(false);
    });

    it('should return true when textarea with data-required is filled', () => {
      renderRetorno();
      const textarea = document.getElementById('descricao');
      textarea.value = 'Some description text';
      const result = validateSection(3);
      expect(result).toBe(true);
    });

    it('should hide global error when retorno field is empty (per-field shown)', () => {
      renderRetorno();
      validateSection(3);
      const errorMsg = document.getElementById('error-msg');
      expect(errorMsg.style.display).toBe('none');
      expect(errorMsg.textContent).toBe('');
    });

    it('should add error class to empty textarea', () => {
      renderRetorno();
      validateSection(3);
      const textarea = document.getElementById('descricao');
      expect(textarea.classList.contains('error')).toBe(true);
    });

    it('should remove error class when value is present', () => {
      renderRetorno();
      const textarea = document.getElementById('descricao');
      textarea.value = 'filled';
      validateSection(3);
      expect(textarea.classList.contains('error')).toBe(false);
    });

    it('should show inline error "Campo obrigatório" on empty retorno', () => {
      renderRetorno();
      validateSection(3);
      const textarea = document.getElementById('descricao');
      const errorSpan = errorSpanFor(textarea);
      expect(errorSpan.classList.contains('field-error')).toBe(true);
      expect(errorSpan.classList.contains('show')).toBe(true);
      expect(errorSpan.textContent).toBe('Campo obrigatório');
    });

    // ── Validação de tamanho da Descrição do Serviço ──

    it('should reject descricao with fewer than 5 characters', () => {
      renderRetorno();
      const textarea = document.getElementById('descricao');
      textarea.value = 'abcd';
      const result = validateSection(3);
      expect(result).toBe(false);
      const errorSpan = errorSpanFor(textarea);
      expect(errorSpan.textContent).toContain('no mínimo 5');
    });

    it('should reject descricao with more than 2000 characters', () => {
      renderRetorno();
      const textarea = document.getElementById('descricao');
      textarea.value = 'x'.repeat(2001);
      const result = validateSection(3);
      expect(result).toBe(false);
      const errorSpan = errorSpanFor(textarea);
      expect(errorSpan.textContent).toContain('no máximo 2000');
    });

    it('should accept descricao with exactly 5 characters', () => {
      renderRetorno();
      const textarea = document.getElementById('descricao');
      textarea.value = 'abcde';
      const result = validateSection(3);
      expect(result).toBe(true);
      expect(textarea.classList.contains('error')).toBe(false);
    });

    it('should accept descricao with exactly 2000 characters', () => {
      renderRetorno();
      const textarea = document.getElementById('descricao');
      textarea.value = 'x'.repeat(2000);
      const result = validateSection(3);
      expect(result).toBe(true);
      expect(textarea.classList.contains('error')).toBe(false);
    });

    it('should reject descricao with only spaces (caught by required check before min)', () => {
      renderRetorno();
      const textarea = document.getElementById('descricao');
      textarea.value = '   ';
      const result = validateSection(3);
      expect(result).toBe(false);
      const errorSpan = errorSpanFor(textarea);
      expect(errorSpan.textContent).toContain('Campo obrigatório');
    });

    it('should mark the retorno field and the Revisão descricao with their own messages', () => {
      DOM.tipoOrdem.value = 'CORTE POR FALTA DE PAGAMENTO';
      renderRetorno();
      const situacao = document.getElementById('situacao_corte');
      const textarea = document.getElementById('descricao');
      expect(textarea.closest('#revisao-campos')).toBeTruthy();

      expect(validateSection(3)).toBe(false);
      expect(errorSpanFor(situacao).textContent).toBe('Campo obrigatório');
      expect(errorSpanFor(textarea).textContent).toBe('Campo obrigatório');

      // Com a situação preenchida, um min curto na descrição continua nela —
      // e não apaga o erro do outro campo.
      situacao.value = 'CLIENTE CORTADO';
      textarea.value = 'abc';
      expect(validateSection(3)).toBe(false);
      expect(situacao.classList.contains('error')).toBe(false);
      expect(errorSpanFor(textarea).textContent).toContain('no mínimo 5');
    });
  });

  describe('validateSection(4) - Anexos', () => {
    it('should return false when there are fewer than 2 attachments', () => {
      state.attachments = [];
      const result = validateSection(4);
      expect(result).toBe(false);
    });

    it('should return true when attachments are within limits', () => {
      state.attachments = [
        new File(['x'.repeat(100)], 'img1.jpg', { type: 'image/jpeg' }),
        new File(['x'.repeat(200)], 'img2.jpg', { type: 'image/jpeg' }),
      ];
      const result = validateSection(4);
      expect(result).toBe(true);
    });

    it('should return false when there are more than 12 attachments', () => {
      state.attachments = [];
      for (let i = 0; i < 13; i++) {
        state.attachments.push(new File(['x'], `f-${i}.jpg`, { type: 'image/jpeg' }));
      }
      const result = validateSection(4);
      expect(result).toBe(false);
    });

    it('should show specific excess text in the modal when there are more than 12 attachments', () => {
      state.attachments = [];
      for (let i = 0; i < 14; i++) {
        state.attachments.push(new File(['x'], `f-${i}.jpg`, { type: 'image/jpeg' }));
      }
      validateSection(4);
      const modal = document.getElementById('anexos-modal');
      expect(modal.classList.contains('hidden')).toBe(false);
      const modalText = document.getElementById('anexos-modal-text');
      expect(modalText.textContent).toBe(
        'Limite de 12 anexos excedido. Remova 2 anexos para enviar.'
      );
      expect(document.getElementById('error-msg').style.display).toBe('none');
    });

    it('should return false when an attachment exceeds 8 MB', () => {
      state.attachments = [
        new File(['x'.repeat(9 * 1024 * 1024)], 'big.jpg', { type: 'image/jpeg' }),
      ];
      const result = validateSection(4);
      expect(result).toBe(false);
    });

    it('mostra no modal o nome do arquivo acima de 8 MB sem banner no topo', () => {
      state.attachments = [
        new File(['x'.repeat(100)], 'normal.jpg', { type: 'image/jpeg' }),
        new File(['x'.repeat(9 * 1024 * 1024)], 'huge-photo.jpg', { type: 'image/jpeg' }),
      ];
      validateSection(4);
      expect(document.getElementById('anexos-modal').classList.contains('hidden')).toBe(false);
      expect(document.getElementById('anexos-modal-text').textContent).toContain('huge-photo.jpg');
      expect(document.getElementById('anexos-modal-text').textContent).toContain(
        'Remova-os para enviar'
      );
      expect(document.getElementById('error-msg').style.display).toBe('none');
    });

    it('bloqueia com modal específico quando o total passa de 4 MB', () => {
      const chunk = new Uint8Array(1500 * 1024);
      state.attachments = [
        new File([chunk], 'a.jpg', { type: 'image/jpeg' }),
        new File([chunk], 'b.jpg', { type: 'image/jpeg' }),
        new File([chunk], 'c.jpg', { type: 'image/jpeg' }),
      ];
      const result = validateSection(4);
      expect(result).toBe(false);
      const modalText = document.getElementById('anexos-modal-text').textContent;
      expect(modalText).toBe(
        'Os anexos somam 4,4 MB e excedem o limite total de 4 MB. Remova anexos para enviar.'
      );
      expect(document.getElementById('error-msg').style.display).toBe('none');
    });
  });

  describe('validateSection(5) - Revis\u00E3o', () => {
    it('should always return true', () => {
      const result = validateSection(5);
      expect(result).toBe(true);
    });
  });

  describe('validateAll', () => {
    beforeEach(() => {
      state.attachments = [];
    });

    function setupAllSections() {
      // Sections already exist from createTestDOM()
      renderIniciais();

      // tipo-ordem already exists from createTestDOM()
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
    }

    it('should return false when section 1 has empty required fields', () => {
      setupAllSections();
      const result = validateAll();
      expect(result).toBe(false);
    });

    it('should return false when equipment control selects are empty', () => {
      setupAllSections();
      fillAllRequiredFields();
      // Make equipment controls explicitly empty (default first-option is 'NAO')
      DOM.instaladoEquip.value = '';
      DOM.retiradoEquip.value = '';
      state.equipamentos.instaladoEquip = '';
      state.equipamentos.retiradoEquip = '';
      const result = validateAll();
      expect(result).toBe(false);
    });

    it('should return true when all sections pass', () => {
      setupAllSections();
      fillAllRequiredFields();
      // Fill equipment controls
      DOM.instaladoEquip.value = 'NAO';
      DOM.retiradoEquip.value = 'NAO';
      state.equipamentos.instaladoEquip = 'NAO';
      state.equipamentos.retiradoEquip = 'NAO';
      state.attachments = [
        new File(['a'], 'img1.jpg', { type: 'image/jpeg' }),
        new File(['b'], 'img2.jpg', { type: 'image/jpeg' }),
      ];
      const result = validateAll();
      expect(result).toBe(true);
    });

    it('should hide global error when all fields are valid', () => {
      setupAllSections();
      fillAllRequiredFields();
      DOM.instaladoEquip.value = 'NAO';
      DOM.retiradoEquip.value = 'NAO';
      state.equipamentos.instaladoEquip = 'NAO';
      state.equipamentos.retiradoEquip = 'NAO';
      DOM.errorMsg.textContent = 'Previous error';
      DOM.errorMsg.style.display = 'block';
      expect(DOM.errorMsg.style.display).toBe('block');
      state.attachments = [
        new File(['a'], 'img1.jpg', { type: 'image/jpeg' }),
        new File(['b'], 'img2.jpg', { type: 'image/jpeg' }),
      ];
      expect(validateAll()).toBe(true);
      expect(DOM.errorMsg.style.display).toBe('none');
      expect(DOM.errorMsg.textContent).toBe('');
    });
  });

  describe('validateAll - foco único no primeiro campo inválido', () => {
    beforeEach(() => {
      state.attachments = [];
    });

    function setupAllSections() {
      renderIniciais();
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
    }

    function setEquipmentNAO() {
      DOM.instaladoEquip.value = 'NAO';
      DOM.retiradoEquip.value = 'NAO';
      state.equipamentos.instaladoEquip = 'NAO';
      state.equipamentos.retiradoEquip = 'NAO';
    }

    function fillSection1Except(...emptyIds) {
      const values = {
        lider: 'ANDRE DE SOUSA CARVALHO',
        parceiro: 'ANTONIO MAURIELLTON DE ARAUJO MARTINS',
        municipio: 'FORTALEZA',
        coordenadas: '-3.1245,-38.4156',
        uc: '12345',
        os: '67890',
        notificado: 'SIM',
        placa: 'RIE0D84',
        data: '2024-03-15',
        hora_inicio: '08:00',
        hora_fim: '17:00',
      };
      Object.entries(values).forEach(([id, value]) => {
        document.getElementById(id).value = emptyIds.includes(id) ? '' : value;
      });
    }

    function visibleErrorCount() {
      return document.querySelectorAll('.error').length;
    }

    it('should highlight only the first visible invalid field', () => {
      setupAllSections();
      setEquipmentNAO();
      fillSection1Except('lider', 'parceiro', 'municipio');

      expect(validateAll()).toBe(false);

      expect(document.getElementById('lider').classList.contains('error')).toBe(true);
      expect(document.getElementById('parceiro').classList.contains('error')).toBe(false);
      expect(document.getElementById('municipio').classList.contains('error')).toBe(false);
      expect(visibleErrorCount()).toBe(1);
      expect(document.querySelectorAll('.field-error.show').length).toBe(1);
    });

    it('should not show the pending-fields banner when validation fails', () => {
      setupAllSections();
      setEquipmentNAO();
      fillSection1Except('lider', 'parceiro');

      DOM.errorMsg.textContent = 'Previous error';
      DOM.errorMsg.style.display = 'block';

      expect(validateAll()).toBe(false);
      expect(DOM.errorMsg.style.display).toBe('none');
      expect(DOM.errorMsg.textContent).toBe('');
    });

    it('should focus on the first invalid field', () => {
      setupAllSections();
      fillAllRequiredFields();
      document.getElementById('lider').value = '';
      validateAll();

      const lider = document.getElementById('lider');
      expect(document.activeElement).toBe(lider);
    });

    it('should highlight the next invalid field after the first one is fixed', () => {
      setupAllSections();
      fillAllRequiredFields();
      setEquipmentNAO();
      document.getElementById('lider').value = '';
      document.getElementById('parceiro').value = '';
      validateAll();

      const lider = document.getElementById('lider');
      const parceiro = document.getElementById('parceiro');
      expect(lider.classList.contains('error')).toBe(true);
      expect(parceiro.classList.contains('error')).toBe(false);
      expect(visibleErrorCount()).toBe(1);
      expect(document.activeElement).toBe(lider);

      // Preenche o primeiro campo e envia novamente
      lider.value = 'ANDRE DE SOUSA CARVALHO';
      expect(validateAll()).toBe(false);

      expect(lider.classList.contains('error')).toBe(false);
      expect(parceiro.classList.contains('error')).toBe(true);
      expect(visibleErrorCount()).toBe(1);
      expect(document.activeElement).toBe(parceiro);
      expect(DOM.errorMsg.style.display).toBe('none');
    });

    it('should maintain scrollIntoView behavior on the first error', () => {
      setupAllSections();

      const scrollSpy = vi
        .spyOn(HTMLElement.prototype, 'scrollIntoView')
        .mockImplementation(() => {});

      validateAll();

      expect(scrollSpy).toHaveBeenCalledTimes(1);
      expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });

      scrollSpy.mockRestore();
    });

    it('should focus and scroll to the descricao field in the Revisão section when only it is missing', () => {
      fillAllRequiredFields();
      renderRetorno();
      setEquipmentNAO();
      const scrollSpy = vi
        .spyOn(HTMLElement.prototype, 'scrollIntoView')
        .mockImplementation(() => {});

      expect(validateAll()).toBe(false);

      const descricao = document.getElementById('descricao');
      expect(descricao.closest('#revisao-campos')).toBeTruthy();
      expect(descricao.classList.contains('error')).toBe(true);
      expect(document.activeElement).toBe(descricao);
      expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
      scrollSpy.mockRestore();
    });

    it('should keep validating later sections and highlight the next section error after the first is fixed', () => {
      setupAllSections();
      fillAllRequiredFields();
      // Section 1 error (lider) + section 2 errors (equipment selects left empty)
      document.getElementById('lider').value = '';
      DOM.instaladoEquip.value = '';
      DOM.retiradoEquip.value = '';
      state.equipamentos.instaladoEquip = '';
      state.equipamentos.retiradoEquip = '';

      expect(validateAll()).toBe(false);

      const lider = document.getElementById('lider');
      expect(lider.classList.contains('error')).toBe(true);
      expect(DOM.instaladoEquip.classList.contains('error')).toBe(false);
      expect(DOM.retiradoEquip.classList.contains('error')).toBe(false);
      expect(visibleErrorCount()).toBe(1);
      expect(document.activeElement).toBe(lider);

      // Corrige o primeiro campo: o próximo inválido visível vem da seção 2
      lider.value = 'ANDRE DE SOUSA CARVALHO';
      expect(validateAll()).toBe(false);

      expect(lider.classList.contains('error')).toBe(false);
      expect(DOM.instaladoEquip.classList.contains('error')).toBe(true);
      expect(DOM.retiradoEquip.classList.contains('error')).toBe(false);
      expect(visibleErrorCount()).toBe(1);
      expect(document.activeElement).toBe(DOM.instaladoEquip);
    });

    it('should not open the attachments modal when fields are invalid', () => {
      setupAllSections();
      state.attachments = [];

      expect(validateAll()).toBe(false);

      expect(document.getElementById('anexos-modal').classList.contains('hidden')).toBe(true);
      expect(DOM.errorMsg.style.display).toBe('none');
      expect(DOM.errorMsg.textContent).toBe('');
    });

    it('should validate attachments when all fields are valid', () => {
      setupAllSections();
      fillAllRequiredFields();
      setEquipmentNAO();
      state.attachments = [];

      expect(validateAll()).toBe(false);

      expect(document.getElementById('anexos-modal').classList.contains('hidden')).toBe(false);
      expect(DOM.errorMsg.style.display).toBe('none');
    });

    it('should ignore errors in hidden fields and never promote them later', () => {
      setupAllSections();
      fillAllRequiredFields();
      setEquipmentNAO();

      // Erro oculto por ancestor com display:none (coordenadas, 1º no DOM)
      document.getElementById('coordenadas').value = '3.1245,-38.4156';
      document.querySelector('.coord-wrapper').style.display = 'none';

      // Erro oculto por ancestor com classe hidden (parceiro)
      document.getElementById('parceiro').value = '';
      document.getElementById('parceiro').parentElement.classList.add('hidden');

      // Único erro visível
      document.getElementById('lider').value = '';

      expect(validateAll()).toBe(false);

      const lider = document.getElementById('lider');
      expect(lider.classList.contains('error')).toBe(true);
      expect(document.activeElement).toBe(lider);
      expect(document.getElementById('coordenadas').classList.contains('error')).toBe(false);
      expect(document.getElementById('parceiro').classList.contains('error')).toBe(false);
      expect(visibleErrorCount()).toBe(1);

      // Ao devolver os campos ocultos à tela, o erro antigo não vira destaque
      document.querySelector('.coord-wrapper').style.display = '';
      document.getElementById('parceiro').parentElement.classList.remove('hidden');
      expect(visibleErrorCount()).toBe(1);
      expect(lider.classList.contains('error')).toBe(true);
    });

    it('should detect invalid UC/OS and highlight them in document order', () => {
      setupAllSections();
      setEquipmentNAO();
      fillSection1Except('lider');
      document.getElementById('uc').value = 'ABC12';
      document.getElementById('os').value = '6789B';

      expect(validateAll()).toBe(false);

      const lider = document.getElementById('lider');
      expect(lider.classList.contains('error')).toBe(true);
      expect(document.activeElement).toBe(lider);
      expect(visibleErrorCount()).toBe(1);

      // Corrige o líder: a UC (formato inválido) passa a ser a destacada
      lider.value = 'ANDRE DE SOUSA CARVALHO';
      expect(validateAll()).toBe(false);

      const ucEl = document.getElementById('uc');
      expect(ucEl.classList.contains('error')).toBe(true);
      expect(errorSpanFor(ucEl).textContent).toContain('apenas números');
      expect(document.activeElement).toBe(ucEl);
      expect(visibleErrorCount()).toBe(1);

      // Corrige a UC: a OS (formato inválido) passa a ser a destacada
      ucEl.value = '12345';
      expect(validateAll()).toBe(false);

      const osEl = document.getElementById('os');
      expect(osEl.classList.contains('error')).toBe(true);
      expect(errorSpanFor(osEl).textContent).toContain('apenas números');
      expect(document.activeElement).toBe(osEl);
      expect(visibleErrorCount()).toBe(1);
    });

    it('should highlight the first invalid field in document order, not marking order', () => {
      setupAllSections();
      setEquipmentNAO();
      fillSection1Except();
      // A UC é marcada na validação especial antes das coordenadas, mas as
      // coordenadas aparecem antes da UC na tela.
      document.getElementById('coordenadas').value = 'abc';
      document.getElementById('uc').value = 'ABC12';

      expect(validateAll()).toBe(false);

      const coordenadas = document.getElementById('coordenadas');
      const uc = document.getElementById('uc');
      expect(coordenadas.classList.contains('error')).toBe(true);
      expect(coordenadas.getAttribute('aria-invalid')).toBe('true');
      const coordSpan =
        coordenadas.closest('.coord-wrapper')?.querySelector('.field-error') ||
        errorSpanFor(coordenadas);
      expect(coordSpan.textContent).toBe(COORDINATES_MESSAGE);
      expect(document.activeElement).toBe(coordenadas);
      expect(uc.classList.contains('error')).toBe(false);
      expect(uc.hasAttribute('aria-invalid')).toBe(false);
      expect(errorSpanFor(uc).classList.contains('show')).toBe(false);
      expect(visibleErrorCount()).toBe(1);
    });
  });

  describe('addBlurValidation', () => {
    it('should add error class on blur when field is empty and required', () => {
      const input = document.createElement('input');
      input.setAttribute('required', '');
      document.body.appendChild(input);
      addBlurValidation(input);
      input.focus();
      input.blur();
      expect(input.classList.contains('error')).toBe(true);
    });

    it('should not add error class on blur when field has value', () => {
      const input = document.createElement('input');
      input.setAttribute('required', '');
      input.value = 'test value';
      document.body.appendChild(input);
      addBlurValidation(input);
      input.focus();
      input.blur();
      expect(input.classList.contains('error')).toBe(false);
    });

    it('should remove error class on input', () => {
      const input = document.createElement('input');
      input.setAttribute('required', '');
      input.classList.add('error');
      document.body.appendChild(input);
      addBlurValidation(input);
      input.dispatchEvent(new Event('input'));
      expect(input.classList.contains('error')).toBe(false);
    });

    it('should remove error class on change when value is filled', () => {
      const input = document.createElement('input');
      input.setAttribute('required', '');
      input.classList.add('error');
      input.value = 'new value';
      document.body.appendChild(input);
      addBlurValidation(input);
      input.dispatchEvent(new Event('change'));
      expect(input.classList.contains('error')).toBe(false);
    });

    it('should handle data-required attribute', () => {
      const input = document.createElement('input');
      input.setAttribute('data-required', '');
      document.body.appendChild(input);
      addBlurValidation(input);
      input.focus();
      input.blur();
      expect(input.classList.contains('error')).toBe(true);
    });

    it('should show inline error span on blur when field has field-error sibling', () => {
      const input = document.createElement('input');
      input.setAttribute('required', '');
      document.body.appendChild(input);
      const errorSpan = document.createElement('span');
      errorSpan.className = 'field-error';
      input.insertAdjacentElement('afterend', errorSpan);
      addBlurValidation(input);
      input.focus();
      input.blur();
      expect(errorSpan.classList.contains('show')).toBe(true);
      expect(errorSpan.textContent).toBe('Campo obrigatório');
    });

    it('should hide inline error span on input', () => {
      const input = document.createElement('input');
      input.setAttribute('required', '');
      document.body.appendChild(input);
      const errorSpan = document.createElement('span');
      errorSpan.className = 'field-error';
      errorSpan.classList.add('show');
      errorSpan.textContent = 'Campo obrigatório';
      input.insertAdjacentElement('afterend', errorSpan);
      addBlurValidation(input);
      input.value = 'filled';
      input.dispatchEvent(new Event('input'));
      expect(errorSpan.classList.contains('show')).toBe(false);
      expect(errorSpan.textContent).toBe('');
    });

    it('should hide inline error span on change when value is filled', () => {
      const input = document.createElement('input');
      input.setAttribute('required', '');
      document.body.appendChild(input);
      const errorSpan = document.createElement('span');
      errorSpan.className = 'field-error';
      errorSpan.classList.add('show');
      errorSpan.textContent = 'Campo obrigatório';
      input.insertAdjacentElement('afterend', errorSpan);
      addBlurValidation(input);
      input.value = 'new value';
      input.dispatchEvent(new Event('change'));
      expect(errorSpan.classList.contains('show')).toBe(false);
      expect(errorSpan.textContent).toBe('');
    });
  });

  describe('validateSection populates state', () => {
    it('should populate state.iniciais after valid section 1', () => {
      fillAllRequiredFields();
      validateSection(1);
      expect(state.iniciais.lider).toBe('ANDRE DE SOUSA CARVALHO');
      expect(state.iniciais.uc).toBe('12345');
      expect(state.iniciais.os).toBe('67890');
      expect(state.iniciais.coordenadas).toBeDefined();
    });

    it('should not populate state.iniciais when section 1 validation fails', () => {
      renderIniciais();
      validateSection(1);
      expect(state.iniciais.lider).toBeUndefined();
    });

    it('should validate section 2 with valid installed equipment', () => {
      setupEquipmentDOM('SIM', 'NAO', {
        medidor: '111',
        conjunto: '',
        display: '',
        tc_fase_a: '',
        tc_fase_b: '',
        tc_fase_c: '',
        tp_fase_a: '',
        tp_fase_b: '',
        tp_fase_c: '',
      });
      const result = validateSection(2);
      expect(result).toBe(true);
    });

    it('should populate state.retorno after valid section 3', () => {
      // tipo-ordem already exists from createTestDOM()
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      renderRetorno();
      const textarea = document.getElementById('descricao');
      textarea.value = 'descricao valida';
      validateSection(3);
      expect(state.retorno.descricao).toBe('descricao valida');
    });

    it('should not populate state.retorno when section 3 validation fails', () => {
      // tipo-ordem already exists from createTestDOM()
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      renderRetorno();
      validateSection(3);
      expect(state.retorno.descricao).toBeUndefined();
    });
  });
});
