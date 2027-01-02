import { state } from './state.js';
import { debouncedSave } from './persistence.js';
import { INPUT_CLASS } from './styles.js';
import { EQUIPMENT_KEYS } from './equipment-keys.js';
import { updateFilledClass } from './filled-state.js';
import { addBlurValidation, clearError } from './validation.js';

const CONTROL_SELECT_IDS = ['instalado-equip', 'retirado-equip'];
const wiredControlSelects = new WeakSet();

/**
 * Limpa o erro dos selects de controle (reset/restauração não herdam o vermelho
 * de um envio anterior) e liga a limpeza reativa uma única vez por elemento.
 */
function prepareControlSelects() {
  CONTROL_SELECT_IDS.forEach(id => {
    const select = document.getElementById(id);
    if (!select) return;
    clearError(select);
    if (wiredControlSelects.has(select)) return;
    wiredControlSelects.add(select);
    addBlurValidation(select);
  });
}

/**
 * Render all equipment checkboxes into the DOM
 */
export function renderEquipamentos() {
  renderCheckboxes('instalados');
  renderCheckboxes('retirados');
  prepareControlSelects();
  // Clear stale field inputs before restoring from state
  const camposInstalados = document.getElementById('campos-instalados');
  const camposRetirados = document.getElementById('campos-retirados');
  if (camposInstalados) camposInstalados.innerHTML = '';
  if (camposRetirados) camposRetirados.innerHTML = '';
  restoreCheckboxStates();
  restoreFieldStates();
}

function renderCheckboxes(tipo) {
  const container = document.getElementById(`checkboxes-${tipo}`);
  if (!container) return;
  container.innerHTML = '';

  // Grid de 3 colunas usando classe CSS customizada (Tailwind estático não tem grid-cols-3)
  container.className = 'equip-checkboxes-grid';

  EQUIPMENT_KEYS.forEach(equip => {
    const wrapper = document.createElement('label');
    wrapper.setAttribute('for', `checkbox-${tipo}-${equip.key}`);
    wrapper.className = 'equip-option';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = `checkbox-${tipo}-${equip.key}`;
    checkbox.setAttribute('data-tipo', tipo);
    checkbox.setAttribute('data-equip', equip.key);
    checkbox.className = 'equip-checkbox';

    const label = document.createElement('span');
    label.className = 'equip-option-label';
    label.textContent = equip.label;

    wrapper.appendChild(checkbox);
    wrapper.appendChild(label);
    container.appendChild(wrapper);
  });
}

function restoreCheckboxStates() {
  ['instalados', 'retirados'].forEach(tipo => {
    Object.keys(state.equipamentos.checkboxes[tipo]).forEach(key => {
      if (state.equipamentos.checkboxes[tipo][key]) {
        const checkbox = document.querySelector(`[data-tipo="${tipo}"][data-equip="${key}"]`);
        if (checkbox) {
          checkbox.checked = true;
          showField(tipo, key);
        }
      }
    });
  });
}

function restoreFieldStates() {
  ['instalados', 'retirados'].forEach(tipo => {
    Object.keys(state.equipamentos[tipo]).forEach(key => {
      const wrapper = document.querySelector(`#campos-${tipo} [data-equip="${key}"]`);
      if (wrapper) {
        const input = wrapper.querySelector('input');
        if (input) {
          input.value = state.equipamentos[tipo][key] || '';
          updateFilledClass(input);
        }
      }
    });
  });
}

/**
 * Toggle section visibility based on the control select value
 * @param {'instalados'|'retirados'} tipo - Section type
 */
export function toggleSectionVisibility(tipo) {
  const selectId = tipo === 'instalados' ? 'instalado-equip' : 'retirado-equip';
  const sectionId = `sec-equip-${tipo}`;
  const value = document.getElementById(selectId).value;
  const section = document.getElementById(sectionId);

  if (value === 'SIM') {
    section.classList.remove('hidden');
    state.equipamentos[tipo === 'instalados' ? 'instaladoEquip' : 'retiradoEquip'] = 'SIM';
  } else if (value === 'NAO') {
    section.classList.add('hidden');
    state.equipamentos[tipo === 'instalados' ? 'instaladoEquip' : 'retiradoEquip'] = 'NAO';
    clearSection(tipo);
  } else {
    // Value is empty ("Selecione") - keep section hidden but don't set to NAO
    section.classList.add('hidden');
    state.equipamentos[tipo === 'instalados' ? 'instaladoEquip' : 'retiradoEquip'] = '';
    clearSection(tipo);
  }

  debouncedSave();
}

function clearSection(tipo) {
  // Reset all checkbox states
  Object.keys(state.equipamentos.checkboxes[tipo]).forEach(key => {
    state.equipamentos.checkboxes[tipo][key] = false;
    state.equipamentos[tipo][key] = '';
  });

  // Remove all field elements
  const container = document.getElementById(`campos-${tipo}`);
  if (container) container.innerHTML = '';

  // Uncheck all checkboxes in DOM
  const checkboxes = document.querySelectorAll(`[data-tipo="${tipo}"]`);
  checkboxes.forEach(cb => {
    cb.checked = false;
  });
}

/**
 * Toggle field visibility based on checkbox state
 * @param {'instalados'|'retirados'} tipo - Section type
 * @param {string} equipKey - Equipment key
 * @param {boolean} checked - Whether checkbox is checked
 */
export function toggleFieldVisibility(tipo, equipKey, checked) {
  state.equipamentos.checkboxes[tipo][equipKey] = checked;

  if (checked) {
    showField(tipo, equipKey);
  } else {
    hideField(tipo, equipKey);
    state.equipamentos[tipo][equipKey] = '';
  }

  debouncedSave();
}

function showField(tipo, equipKey) {
  const container = document.getElementById(`campos-${tipo}`);
  if (!container) return;

  // Avoid duplicates
  if (container.querySelector(`[data-equip="${equipKey}"]`)) return;

  const equip = EQUIPMENT_KEYS.find(e => e.key === equipKey);
  if (!equip) return;

  const wrapper = document.createElement('div');
  wrapper.className = 'field-group mb-4';
  wrapper.setAttribute('data-equip', equipKey);

  const inputId = `equip-${tipo}-${equipKey}`;

  const label = document.createElement('label');
  label.className = 'floating-label';
  label.htmlFor = inputId;
  label.textContent = equip.label;

  const errorSpan = document.createElement('span');
  errorSpan.className = 'field-error';

  const input = document.createElement('input');
  input.type = 'number';
  input.id = inputId;
  input.setAttribute('data-tipo', tipo);
  input.setAttribute('data-equip', equipKey);
  input.className = INPUT_CLASS;
  input.placeholder = ' ';

  wrapper.appendChild(input);
  wrapper.appendChild(label);
  wrapper.appendChild(errorSpan);
  addBlurValidation(input);
  insertFieldInFixedOrder(container, wrapper, equipKey);

  // Restore value if exists
  if (state.equipamentos[tipo][equipKey]) {
    input.value = state.equipamentos[tipo][equipKey];
    updateFilledClass(input);
  }
}

/**
 * Insere o campo na posição definida por EQUIPMENT_KEYS, independentemente
 * da ordem em que os checkboxes foram marcados.
 * @param {HTMLElement} container - Container dos campos (#campos-instalados ou #campos-retirados)
 * @param {HTMLElement} wrapper - Wrapper do campo a inserir
 * @param {string} equipKey - Equipment key do campo inserido
 */
function insertFieldInFixedOrder(container, wrapper, equipKey) {
  const position = EQUIPMENT_KEYS.findIndex(equip => equip.key === equipKey);
  const nextField = Array.from(container.children).find(child => {
    const childPosition = EQUIPMENT_KEYS.findIndex(equip => equip.key === child.dataset.equip);
    return childPosition > position;
  });

  if (nextField) {
    container.insertBefore(wrapper, nextField);
  } else {
    container.appendChild(wrapper);
  }
}

function hideField(tipo, equipKey) {
  const wrapper = document.querySelector(`#campos-${tipo} [data-equip="${equipKey}"]`);
  if (wrapper) {
    wrapper.remove();
  }
}

/**
 * Update a field value in state
 * @param {'instalados'|'retirados'} tipo - Section type
 * @param {string} equipKey - Equipment key
 * @param {string} value - New value
 */
export function updateFieldValue(tipo, equipKey, value) {
  state.equipamentos[tipo][equipKey] = value;
  debouncedSave();
}
