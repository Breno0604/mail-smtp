import { DOM } from './dom.js';
import { debouncedSave } from './persistence.js';
import { addBlurValidation, validateCoordinates } from './validation.js';
import { showConfirm, showToast, clearFieldError, setFieldError } from './ui.js';
import { iniciaisFields } from './fields.js';
import {
  captureCoordinatesDetailed,
  formatCoordinateInput,
  geolocationErrorMessage,
} from './utils.js';
import { openTimePicker } from './timepicker.js';
import { openDatePicker } from './datepicker.js';
import { INPUT_CLASS, SELECT_CLASS } from './styles.js';
import { getTecnicoAutenticado } from './auth.js';

const linhaConfig = {
  1: 'linha-lider-parceiro grid grid-cols-2 gap-3 mb-4',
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

  const coordStatus = document.createElement('span');
  coordStatus.className = 'coord-status';
  coordStatus.setAttribute('role', 'status');
  coordStatus.setAttribute('aria-live', 'polite');

  let captureInFlight = false;
  let statusTimer = null;

  const showCoordStatus = (text, type = '') => {
    if (statusTimer) {
      clearTimeout(statusTimer);
      statusTimer = null;
    }
    coordStatus.textContent = text;
    coordStatus.classList.remove('success', 'error');
    if (type) coordStatus.classList.add(type);
  };

  const clearStatusLater = delay => {
    statusTimer = setTimeout(() => {
      coordStatus.textContent = '';
      coordStatus.classList.remove('success', 'error');
      statusTimer = null;
    }, delay);
  };

  const setCapturing = active => {
    refreshBtn.disabled = active;
    refreshBtn.classList.toggle('is-loading', active);
    if (active) refreshBtn.setAttribute('aria-busy', 'true');
    else refreshBtn.removeAttribute('aria-busy');
  };

  refreshBtn.addEventListener('click', async e => {
    e.preventDefault();
    if (captureInFlight || refreshBtn.disabled) return;
    captureInFlight = true;
    refreshBtn.disabled = true;

    try {
      // Confirma apenas quando há um valor que será substituído.
      if (input.value.trim() !== '') {
        const confirmed = await showConfirm(
          'Deseja atualizar as coordenadas GPS? A localização atual será substituída.',
          'Atualizar',
          { title: 'Atualizar coordenadas' }
        );
        if (!confirmed) return;
      }

      setCapturing(true);
      showCoordStatus('Capturando GPS...');
      const result = await captureCoordinatesDetailed();

      if (result.ok) {
        showCoordStatus('Coordenadas atualizadas', 'success');
        showToast('Coordenadas atualizadas com sucesso.', true);
        clearStatusLater(2500);
      } else {
        showCoordStatus('');
        showToast(geolocationErrorMessage(result.error), false);
      }
    } finally {
      captureInFlight = false;
      setCapturing(false);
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

  // O rótulo flutuante fica logo após o input, no mesmo wrap do botão.
  // O span de erro fica fora do wrap para não deslocar o ícone (top:50% relativo ao
  // wrap); findFieldErrorSpan (ui.js) o busca dentro de .coord-wrapper.
  const inputWrap = document.createElement('div');
  inputWrap.className = 'coord-input-wrap';
  inputWrap.appendChild(input);
  inputWrap.appendChild(label);
  inputWrap.appendChild(refreshBtn);

  coordWrapper.className = 'coord-wrapper field-group';
  coordWrapper.appendChild(inputWrap);
  coordWrapper.appendChild(coordStatus);
  coordWrapper.appendChild(coordError);
  return coordWrapper;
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

// Preenche o Líder com o técnico logado apenas se o campo ainda estiver vazio.
// O campo continua editável; nome fora da lista é adicionado (vem do servidor).
export function preencherLiderComTecnico(
  nome = getTecnicoAutenticado(),
  { emitirEvento = false } = {}
) {
  const nomeLimpo = typeof nome === 'string' ? nome.trim() : '';
  const select = document.getElementById('lider');
  if (!select || !nomeLimpo || select.value) return false;

  const alvo = nomeLimpo.toUpperCase();
  let option = Array.from(select.options).find(
    opt => opt.value && opt.value.trim().toUpperCase() === alvo
  );
  if (!option) {
    option = document.createElement('option');
    option.value = nomeLimpo;
    option.textContent = nomeLimpo;
    select.appendChild(option);
  }
  select.value = option.value;
  if (emitirEvento) {
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  return true;
}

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
    label.className = 'floating-label';
    label.textContent = field.label;

    // Tipo especial: coordenadas tem layout próprio
    if (field.tipo === 'coordinates') {
      const group = createCoordinatesGroup(field, label);
      wrapper.appendChild(group);
      return;
    }

    const creator = INPUT_CREATORS[field.tipo] ?? createTextInput;
    const input = creator(field);
    input.id = field.nome;
    // Espaço em branco é o gatilho de :placeholder-shown; exemplos úteis ficam
    // visíveis só no foco (CSS). Select não usa placeholder nativo.
    if (input.tagName !== 'SELECT') {
      input.placeholder = FIELD_PLACEHOLDERS[field.nome] ?? ' ';
    }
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
    group.className = 'field-group';
    if (field.tipo === 'date') {
      // Label logo após o input (floating label); erro e placeholder custom
      // "dd/mm/aaaa" (visível só no foco) ficam dentro do mesmo wrap.
      const dateWrap = document.createElement('div');
      dateWrap.className = 'date-input-wrap';
      const datePlaceholder = document.createElement('span');
      datePlaceholder.className = 'date-placeholder';
      datePlaceholder.setAttribute('aria-hidden', 'true');
      datePlaceholder.textContent = FIELD_PLACEHOLDERS[field.nome] ?? field.label;
      dateWrap.appendChild(input);
      dateWrap.appendChild(label);
      dateWrap.appendChild(errorSpan);
      dateWrap.appendChild(datePlaceholder);
      group.appendChild(dateWrap);
    } else {
      group.appendChild(input);
      group.appendChild(label);
      group.appendChild(errorSpan);
    }
    wrapper.appendChild(group);
  });
}
