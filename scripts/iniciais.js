import { DOM } from './dom.js';
import { debouncedSave } from './persistence.js';
import { addBlurValidation, validateCoordinates } from './validation.js';
import { showConfirm, showToast, clearFieldError, setFieldError } from './ui.js';
import { iniciaisFields } from './fields.js';
import { captureCoordinates, formatCoordinateInput } from './utils.js';
import { openTimePicker } from './timepicker.js';
import { openDatePicker } from './datepicker.js';
import { INPUT_CLASS, SELECT_CLASS } from './styles.js';

const linhaConfig = {
  3: 'linha-municipio-coordenadas grid grid-cols-2 gap-3 mb-4',
  4: 'grid grid-cols-2 gap-3 mb-4',
  5: 'grid grid-cols-2 gap-3 mb-4',
  6: 'linha-data gap-3 mb-4',
};

const FIELD_PLACEHOLDERS = {
  data: 'dd/mm/aaaa',
  hora_inicio: 'hh:mm',
  hora_fim: 'hh:mm',
  uc: '00000',
  os: '00000',
};

// ── criadores de campo por tipo ───────────────────────────────────────────────

function createSelectInput(field) {
  const input = document.createElement('select');
  input.className = SELECT_CLASS;
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Selecione';
  input.appendChild(placeholder);
  (field.opcoes || []).forEach(opt => {
    const option = document.createElement('option');
    option.value = opt;
    option.textContent = opt;
    input.appendChild(option);
  });
  return input;
}

function createNumberInput() {
  const input = document.createElement('input');
  input.type = 'text';
  input.inputMode = 'numeric';
  input.pattern = '[0-9]*';
  input.className = INPUT_CLASS;
  return input;
}

// O seletor nativo nunca abre: a data é escolhida no modal da aplicação,
// mas o campo segue type="date" para manter o contrato ISO (YYYY-MM-DD).
function createDateInput(field) {
  const input = document.createElement('input');
  input.type = 'date';
  input.readOnly = true;
  input.className = INPUT_CLASS;

  const openPicker = () => {
    openDatePicker({ title: field?.label || 'Data', value: input.value }).then(selected => {
      if (selected === null) {
        input.focus();
        return;
      }
      input.value = selected;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  };

  input.addEventListener('click', event => {
    event.preventDefault();
    openPicker();
  });
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    openPicker();
  });

  return input;
}

// O seletor nativo nunca abre: o horário é escolhido no modal da aplicação.
function createTimeInput(field) {
  const input = document.createElement('input');
  input.type = 'text';
  input.readOnly = true;
  input.className = INPUT_CLASS + ' time-input';

  const openPicker = () => {
    openTimePicker({ title: field.label, value: input.value }).then(selected => {
      if (selected === null) {
        input.focus();
        return;
      }
      input.value = selected;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  };

  input.addEventListener('click', openPicker);
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    openPicker();
  });

  return input;
}

function createTextInput() {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = INPUT_CLASS;
  return input;
}

function createTextareaInput() {
  const input = document.createElement('textarea');
  input.rows = 4;
  input.className = INPUT_CLASS + ' resize-y min-h-[80px]';
  return input;
}

// Criador especial: widget de coordenadas com preenchimento manual e botão de localização.
// Retorna o group diretamente (já inclui o wrapper interno).
// O formato só é cobrado ao sair do campo ou no envio: enquanto digita, nada de erro.
function createCoordinatesGroup(field, label) {
  const coordWrapper = document.createElement('div');
  coordWrapper.className = 'coord-wrapper';

  const input = document.createElement('input');
  input.id = field.nome;
  input.type = 'text';
  // Teclado numérico no celular; o ponto decimal é digitado pelo usuário.
  input.inputMode = 'decimal';
  input.autocomplete = 'off';
  input.className = INPUT_CLASS;
  input.placeholder = '-3.4516,-38.4576';
  if (field.obrigatorio) {
    input.setAttribute('data-required', '');
    input.setAttribute('aria-required', 'true');
  }

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'coord-refresh';
  refreshBtn.innerHTML =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><polyline points="3 3 3 8 8 8"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><polyline points="16 16 21 16 21 21"/></svg>';
  refreshBtn.title = 'Atualizar coordenadas';
  refreshBtn.setAttribute('aria-label', 'Atualizar coordenadas');
  refreshBtn.addEventListener('click', async e => {
    e.preventDefault();

    // Confirma apenas quando há um valor que será substituído.
    if (input.value.trim() !== '') {
      const confirmed = await showConfirm(
        'Deseja atualizar as coordenadas GPS? A localização atual será substituída.',
        'Atualizar',
        { title: 'Atualizar coordenadas' }
      );
      if (!confirmed) return;
    }

    const ok = await captureCoordinates();
    if (!ok) {
      showToast(
        'Não foi possível obter a localização. Verifique a permissão do navegador e o formato -3.12345678,-38.41567890.',
        false
      );
    }
  });

  const coordError = document.createElement('span');
  coordError.className = 'field-error';

  const limparErroCoordenadas = () => {
    input.classList.remove('error');
    clearFieldError(input);
  };

  // Regra única (formato + limites), a mesma usada na seção 1 e no envio.
  const acusarSeInvalido = () => {
    if (input.value.trim() === '') return limparErroCoordenadas();
    validateCoordinates();
  };

  let previousValue = input.value;

  input.addEventListener('input', event => {
    // O aviso de formato só aparece ao sair do campo (ou no envio).
    limparErroCoordenadas();

    const inputType = typeof event?.inputType === 'string' ? event.inputType : '';
    const isDeletion =
      inputType.startsWith('delete') || (!inputType && input.value.length < previousValue.length);

    if (!isDeletion) {
      const cursor = input.selectionStart ?? input.value.length;
      const formatted = formatCoordinateInput(input.value, cursor);
      if (formatted.value !== input.value) {
        input.value = formatted.value;
        input.setSelectionRange(formatted.cursor, formatted.cursor);
      }
    }

    previousValue = input.value;
  });

  input.addEventListener('blur', () => {
    if (input.value.trim() === '') {
      input.classList.add('error');
      setFieldError(input, 'Campo obrigatório');
      return;
    }

    acusarSeInvalido();
  });

  // Rótulo acima do campo; o botão de localização fica dentro do campo.
  // Mantém `block` para o header ter a mesma altura do label dos demais campos.
  label.classList.remove('mb-1');
  const header = document.createElement('div');
  header.className = 'mb-1';
  header.appendChild(label);

  // O span de erro fica fora do wrap para não deslocar o ícone (top:50% relativo ao
  // wrap); findFieldErrorSpan (ui.js) o busca dentro de .coord-wrapper.
  const inputWrap = document.createElement('div');
  inputWrap.className = 'coord-input-wrap';
  inputWrap.appendChild(input);
  inputWrap.appendChild(refreshBtn);

  coordWrapper.appendChild(inputWrap);
  coordWrapper.appendChild(coordError);

  const group = document.createElement('div');
  group.appendChild(header);
  group.appendChild(coordWrapper);
  return group;
}

// Tabela de criadores — evita if/else if encadeados em renderIniciais
export const INPUT_CREATORS = {
  select: createSelectInput,
  number: createNumberInput,
  date: createDateInput,
  time: createTimeInput,
  text: createTextInput,
  textarea: createTextareaInput,
};

// ── funções exportadas ────────────────────────────────────────────────────────

export function renderIniciais() {
  DOM.iniciaisCampos.innerHTML = '';

  let currentLinha = null;
  let wrapper = null;

  iniciaisFields.forEach(field => {
    if (field.linha !== currentLinha) {
      const config = linhaConfig[field.linha] || 'mb-4';
      wrapper = document.createElement('div');
      wrapper.className = config;
      DOM.iniciaisCampos.appendChild(wrapper);
      currentLinha = field.linha;
    }

    const label = document.createElement('label');
    label.setAttribute('for', field.nome);
    label.className = 'block font-semibold text-[13px] text-slate-600 mb-1';
    label.innerHTML =
      field.label + (field.obrigatorio ? ' <span class="text-red-600">*</span>' : '');

    // Tipo especial: coordenadas tem layout próprio
    if (field.tipo === 'coordinates') {
      const group = createCoordinatesGroup(field, label);
      wrapper.appendChild(group);
      return;
    }

    const creator = INPUT_CREATORS[field.tipo] ?? createTextInput;
    const input = creator(field);
    input.id = field.nome;
    input.placeholder = FIELD_PLACEHOLDERS[field.nome] ?? field.label;
    if (field.obrigatorio) {
      input.setAttribute('data-required', '');
      input.setAttribute('aria-required', 'true');
    }

    // tipoOrdem tem getter no DOM que sempre consulta o DOM ao vivo.
    // Não é necessário (nem possível, pois DOM está congelado) reassigná-lo.

    addBlurValidation(input);
    input.addEventListener('input', debouncedSave);
    input.addEventListener('change', debouncedSave);

    const errorSpan = document.createElement('span');
    errorSpan.className = 'field-error';

    const group = document.createElement('div');
    group.appendChild(label);
    if (field.tipo === 'date') {
      // Placeholder custom ("dd/mm/aaaa") sobre o input vazio; o erro fica
      // logo após o input para preservar input.nextElementSibling.
      const dateWrap = document.createElement('div');
      dateWrap.className = 'date-input-wrap';
      const datePlaceholder = document.createElement('span');
      datePlaceholder.className = 'date-placeholder';
      datePlaceholder.setAttribute('aria-hidden', 'true');
      datePlaceholder.textContent = FIELD_PLACEHOLDERS[field.nome] ?? field.label;
      dateWrap.appendChild(input);
      dateWrap.appendChild(errorSpan);
      dateWrap.appendChild(datePlaceholder);
      group.appendChild(dateWrap);
    } else {
      group.appendChild(input);
      group.appendChild(errorSpan);
    }
    wrapper.appendChild(group);
  });
}
