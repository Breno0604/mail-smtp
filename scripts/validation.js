import { DOM } from './dom.js';
import { state } from './state.js';
import { hideError, setFieldError, clearFieldError, showAnexosModal } from './ui.js';
import { collectRetorno, getRetornoFieldGroups } from './collectors.js';
import { iniciaisFields as fieldsIniciais } from './fields.js';
import { parseCoordinates, isCoordinatesInRange } from './utils.js';
import {
  ATTACHMENTS_MIN,
  ATTACHMENTS_MAX,
  MAX_FILE_SIZE_BYTES,
  MAX_TOTAL_SIZE_BYTES,
  getAttachmentsTotalBytes,
  getAttachmentExcessMessage,
  getAttachmentFileSizeMessage,
  getAttachmentTotalExcessMessage,
} from './limits.js';

// ── helpers locais ────────────────────────────────────────────────────────────

function markError(el, msg) {
  el.classList.add('error');
  setFieldError(el, msg);
}

export function clearError(el) {
  el.classList.remove('error');
  clearFieldError(el);
}

function parseTimeToMinutes(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hora = Number(match[1]);
  const minuto = Number(match[2]);
  if (hora > 23 || minuto > 59) return null;
  return hora * 60 + minuto;
}

// ── Validações específicas por campo (configurável) ─────────────────────────
// Adicione novas regras aqui em vez de criar else-if no loop de validação.
const FIELD_VALIDATIONS = {
  descricao: {
    minLength: 5,
    maxLength: 2000,
    minMessage: 'Descrição deve ter no mínimo 5 caracteres',
    maxMessage: 'Descrição deve ter no máximo 2000 caracteres',
  },
  qtd_medidor_bt: {
    pattern: /^[1-9]\d*$/,
    patternMessage: 'Quantidade deve ser um número inteiro maior que zero',
  },
};

export const COORDINATES_MESSAGE = 'Formato inválido. Use -3.12345678,-38.41567890';

export const COORDINATES_RANGE_MESSAGE =
  'Coordenadas fora dos limites permitidos (latitude até -90 e longitude até -180, ambas negativas).';

/**
 * Valida o campo de coordenadas direto no DOM.
 * Exportado para que o envio reaplique a regra como última barreira,
 * independentemente do caminho que disparou o envio.
 * @returns {boolean} se o valor está no formato e dentro dos limites
 */
export function validateCoordinates() {
  const coordEl = document.getElementById('coordenadas');
  // Falha fechada: sem o widget, valida o valor que será enviado em vez de
  // liberar o envio (antes, um campo ausente do DOM pulava a regra).
  const stored = state.iniciais?.coordenadas;
  const value = coordEl ? coordEl.value : typeof stored === 'string' ? stored : '';

  const fail = message => {
    if (coordEl) markError(coordEl, message);
    return false;
  };

  if (value.trim() === '') return fail('Campo obrigatório');

  const coords = parseCoordinates(value);
  if (!coords) return fail(COORDINATES_MESSAGE);

  if (!isCoordinatesInRange(coords)) return fail(COORDINATES_RANGE_MESSAGE);

  if (coordEl) clearError(coordEl);
  return true;
}

// ── validadores por seção (Strategy pattern) ─────────────────────────────────

function validateSection1() {
  // Passo único pelo DOM: coleta valores + refs de todos os campos
  const data = {};
  let valid = true;

  fieldsIniciais.forEach(field => {
    const el = document.getElementById(field.nome);
    if (!el) return;
    data[field.nome] = el.value;

    if (!field.obrigatorio) return;
    if (!data[field.nome] || data[field.nome].trim() === '') {
      markError(el, 'Campo obrigatório');
      valid = false;
    } else {
      clearError(el);
    }
  });

  // Validações especiais usando os dados já coletados (rodam mesmo com
  // obrigatório vazio, para marcar formato inválido na mesma passada)
  let hasSpecialError = false;

  // Validação de UC: apenas números, 5 a 10 dígitos
  const ucEl = document.getElementById('uc');
  if (ucEl && data.uc) {
    if (!/^\d+$/.test(data.uc)) {
      markError(ucEl, 'UC deve conter apenas números');
      hasSpecialError = true;
    } else if (data.uc.length < 5 || data.uc.length > 10) {
      markError(ucEl, 'UC deve ter entre 5 e 10 dígitos');
      hasSpecialError = true;
    } else {
      clearError(ucEl);
    }
  }

  // Validação de OS: apenas números e letra A (somente no início), 5 a 10 caracteres
  const osEl = document.getElementById('os');
  if (osEl && data.os) {
    if (!/^A?\d+$/.test(data.os)) {
      markError(osEl, 'OS deve conter apenas números e a letra A (apenas no início)');
      hasSpecialError = true;
    } else if (data.os.length < 5 || data.os.length > 10) {
      markError(osEl, 'OS deve ter entre 5 e 10 caracteres');
      hasSpecialError = true;
    } else {
      clearError(osEl);
    }
  }

  const dataEl = document.getElementById('data');
  if (dataEl && data.data) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data.data);
    let selectedDate = null;
    if (match) {
      const ano = Number(match[1]);
      const mes = Number(match[2]);
      const dia = Number(match[3]);
      const parsed = new Date(ano, mes - 1, dia);
      if (
        parsed.getFullYear() === ano &&
        parsed.getMonth() === mes - 1 &&
        parsed.getDate() === dia
      ) {
        selectedDate = parsed;
      }
    }
    if (!selectedDate) {
      markError(dataEl, 'Data inválida.');
      hasSpecialError = true;
    } else {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (selectedDate > today) {
        markError(dataEl, 'Data não pode ser futura.');
        hasSpecialError = true;
      } else {
        clearError(dataEl);
      }
    }
  }

  const horaInicioEl = document.getElementById('hora_inicio');
  const horaFimEl = document.getElementById('hora_fim');
  const inicioMinutos =
    horaInicioEl && data.hora_inicio ? parseTimeToMinutes(data.hora_inicio) : null;
  const fimMinutos = horaFimEl && data.hora_fim ? parseTimeToMinutes(data.hora_fim) : null;
  if (horaInicioEl && data.hora_inicio) {
    if (inicioMinutos === null) {
      markError(horaInicioEl, 'Horário inválido. Use HH:MM');
      hasSpecialError = true;
    } else {
      clearError(horaInicioEl);
    }
  }
  if (horaFimEl && data.hora_fim) {
    if (fimMinutos === null) {
      markError(horaFimEl, 'Horário inválido. Use HH:MM');
      hasSpecialError = true;
    } else {
      clearError(horaFimEl);
    }
  }
  if (inicioMinutos !== null && fimMinutos !== null) {
    // Permitir overnight (ex: 23:00 → 01:00), mas impedir duração zero (ex: 10:00 → 10:00)
    if (fimMinutos === inicioMinutos) {
      markError(horaFimEl, 'Hora fim deve ser diferente da hora início.');
      hasSpecialError = true;
    }
  }

  // Coordenadas: formato e limites geográficos obrigatórios
  if (!validateCoordinates()) {
    hasSpecialError = true;
  }

  if (!valid || hasSpecialError) {
    return false;
  }

  // Update state preservando chaves legadas
  state.iniciais = { ...state.iniciais, ...data };
  return true;
}

/**
 * Validate a single equipment group (instalados or retirados).
 * Checks that all visible numeric inputs in the group are filled with a
 * positive integer (same rule as qtd_medidor_bt).
 * @param {'instalados'|'retirados'} tipo - The equipment group type
 * @param {HTMLElement} selectEl - The control select element to mark error on
 * @returns {boolean} Whether the group passed validation
 */
function validateEquipmentGroup(tipo, selectEl) {
  const inputs = document.querySelectorAll(`#campos-${tipo} input[type="number"]`);
  let hasAtLeastOneFilled = false;
  let hasError = false;

  if (inputs.length === 0) {
    markError(selectEl, 'Selecione e preencha pelo menos um equipamento');
    return false;
  }

  inputs.forEach(input => {
    if (!input.value || input.value.trim() === '') {
      markError(input, 'Campo obrigatório');
      hasError = true;
    } else if (!/^[1-9]\d*$/.test(input.value.trim())) {
      markError(input, 'Informe um número inteiro maior que zero.');
      hasError = true;
    } else {
      clearError(input);
      hasAtLeastOneFilled = true;
    }
  });

  if (!hasAtLeastOneFilled) {
    hasError = true;
  }

  return !hasError;
}

function validateSection2() {
  const instaladoSelect = DOM.instaladoEquip;
  const retiradoSelect = DOM.retiradoEquip;

  let hasError = false;

  // Validate control selects (required fields)
  if (!instaladoSelect.value || instaladoSelect.value.trim() === '') {
    markError(instaladoSelect, 'Campo obrigatório');
    hasError = true;
  } else {
    clearError(instaladoSelect);
  }

  if (!retiradoSelect.value || retiradoSelect.value.trim() === '') {
    markError(retiradoSelect, 'Campo obrigatório');
    hasError = true;
  } else {
    clearError(retiradoSelect);
  }

  const instalado = instaladoSelect.value || state.equipamentos.instaladoEquip;
  const retirado = retiradoSelect.value || state.equipamentos.retiradoEquip;

  // If both NAO or empty (not selected yet), no further validation needed for equipment fields
  if ((instalado === 'NAO' || instalado === '') && (retirado === 'NAO' || retirado === '')) {
    return !hasError;
  }

  if (instalado === 'SIM') {
    if (!validateEquipmentGroup('instalados', DOM.instaladoEquip)) {
      hasError = true;
    }
  }

  if (retirado === 'SIM') {
    if (!validateEquipmentGroup('retirados', DOM.retiradoEquip)) {
      hasError = true;
    }
  }

  return !hasError;
}

function validateSection3() {
  const tipo = DOM.tipoOrdem?.value || '';
  if (!tipo) return true;

  // Iterar sobre todos os campos individuais usando [data-field-nome]
  // Isso funciona tanto para layout antigo (um campo por .mb-4) quanto novo (múltiplos campos por linha flex)
  const fieldGroups = getRetornoFieldGroups();
  let valid = true;

  fieldGroups.forEach(group => {
    // Skip hidden conditional fields
    if (group.style.display === 'none') return;

    const input = group.querySelector('input, select, textarea');
    if (!input) return;

    if (!input.value || input.value.trim() === '') {
      markError(input, 'Campo obrigatório');
      valid = false;
    } else {
      const rules = FIELD_VALIDATIONS[input.id];
      if (rules) {
        const trimmed = input.value.trim();
        if (rules.minLength && trimmed.length < rules.minLength) {
          markError(input, rules.minMessage);
          valid = false;
        } else if (rules.maxLength && input.value.length > rules.maxLength) {
          markError(input, rules.maxMessage);
          valid = false;
        } else if (rules.pattern && !rules.pattern.test(trimmed)) {
          markError(input, rules.patternMessage);
          valid = false;
        } else {
          clearError(input);
        }
      } else {
        clearError(input);
      }
    }
  });

  if (!valid) return false;

  // Update state
  collectRetorno();
  return true;
}

function validateSection4() {
  const count = state.attachments.length;
  if (count < ATTACHMENTS_MIN) {
    showAnexosModal();
    return false;
  }
  if (count > ATTACHMENTS_MAX) {
    showAnexosModal(getAttachmentExcessMessage(count));
    return false;
  }
  const oversized = state.attachments.filter(f => f.size > MAX_FILE_SIZE_BYTES);
  if (oversized.length > 0) {
    showAnexosModal(getAttachmentFileSizeMessage(oversized.map(f => f.name)));
    return false;
  }
  const totalBytes = getAttachmentsTotalBytes(state.attachments);
  if (totalBytes > MAX_TOTAL_SIZE_BYTES) {
    showAnexosModal(getAttachmentTotalExcessMessage(totalBytes));
    return false;
  }
  return true;
}

// Tabela de validadores — adicionar novas seções aqui sem tocar em validateSection()
const SECTION_VALIDATORS = {
  1: validateSection1,
  2: validateSection2,
  3: validateSection3,
  4: validateSection4,
  5: () => true, // seção de revisão — nenhum campo novo para validar
};

// ── API pública ───────────────────────────────────────────────────────────────

export function validateSection(n) {
  hideError();
  const validator = SECTION_VALIDATORS[n];
  if (!validator) return true;
  return validator();
}

/**
 * jsdom não tem layout (offsetParent é sempre null): visibilidade é
 * decidida apenas por display:none/hidden no elemento ou em ancestrais.
 */
function isVisible(el) {
  for (let node = el; node; node = node.parentElement) {
    if (node.style?.display === 'none' || node.classList?.contains('hidden')) return false;
    if (node === document.body) break;
  }
  return true;
}

/**
 * Mantém destacado apenas o primeiro campo inválido visível (ordem do
 * documento), focando e rolando até ele. Os demais erros — visíveis ou ocultos
 * — voltam ao estado normal: o usuário corrige um campo por vez e um erro
 * oculto não fica pendente para virar "primeiro" numa próxima validação.
 */
function highlightFirstVisibleError() {
  const errors = Array.from(document.querySelectorAll('.error'));
  const firstError = errors.find(isVisible) || null;
  errors.forEach(el => {
    if (el !== firstError) clearError(el);
  });
  if (!firstError) return;
  firstError.focus();
  firstError.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

export function validateAll() {
  hideError();

  const tipo = DOM.tipoOrdem?.value || '';
  const section1Ok = validateSection1();
  const section3Ok = tipo ? validateSection3() : true;
  const section2Ok = validateSection2();

  if (!(section1Ok && section3Ok && section2Ok)) {
    highlightFirstVisibleError();
    return false;
  }

  return validateSection4();
}

export function addBlurValidation(el) {
  el.addEventListener('blur', () => {
    if (el.hasAttribute('required') || el.hasAttribute('data-required')) {
      const empty = !el.value || el.value.trim() === '';
      if (empty) {
        markError(el, 'Campo obrigatório');
      } else {
        clearError(el);
      }
    }
  });
  el.addEventListener('input', () => clearError(el));
  el.addEventListener('change', () => {
    if (el.value && el.value.trim() !== '') clearError(el);
  });
}
