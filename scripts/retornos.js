import { DOM } from './dom.js';
import { state } from './state.js';
import { saveState, debouncedSave } from './persistence.js';
import { addBlurValidation } from './validation.js';
import { getRetornoFields } from './fields.js';
import { INPUT_CREATORS } from './iniciais.js';
import { ensureSelectOption } from './utils.js';
import { clearFieldError, showToast } from './ui.js';
import { updateFilledClass } from './filled-state.js';
import { collectRetorno } from './collectors.js';

export function renderRetorno() {
  const tipo = DOM.tipoOrdem?.value || '';

  const tipoLabel = DOM.tipoOrdem?.options[DOM.tipoOrdem.selectedIndex]?.text || '—';
  const tipoSpan = document.createElement('span');
  tipoSpan.className = 'text-base font-bold text-slate-900';
  tipoSpan.textContent = tipoLabel;
  DOM.retornoDesc.replaceChildren(tipoSpan);

  DOM.retornoCampos.innerHTML = '';

  if (!tipo) {
    DOM.retornoPlaceholder.style.display = '';
    return;
  }

  DOM.retornoPlaceholder.style.display = 'none';

  const fields = getRetornoFields(tipo);
  const linhas = agruparPorLinha(fields);

  linhas.forEach(camposLinha => {
    const isMultiCampo = camposLinha.length > 1;
    const rowDiv = document.createElement('div');
    rowDiv.className = isMultiCampo ? 'flex gap-3 mb-4' : 'mb-4';

    camposLinha.forEach(field => {
      const group = document.createElement('div');
      group.className = isMultiCampo ? 'field-group flex-1' : 'field-group';
      group.dataset.fieldNome = field.nome;

      if (field.condicional) {
        group.dataset.condicionalRef = field.condicional.campoRef;
        group.dataset.condicionalVal = field.condicional.valor;
        group.style.display = 'none';
      }

      const label = document.createElement('label');
      label.setAttribute('for', field.nome);
      label.className = 'floating-label';
      label.textContent = field.label;

      const creator = INPUT_CREATORS[field.tipo] ?? INPUT_CREATORS.text;
      const input = creator(field);
      input.id = field.nome;
      if (input.tagName !== 'SELECT') input.placeholder = ' ';
      input.setAttribute('data-required', '');
      input.setAttribute('aria-required', 'true');

      addBlurValidation(input);
      input.addEventListener('input', () => {
        state.retorno[field.nome] = input.value;
        debouncedSave();
      });
      input.addEventListener('change', () => {
        state.retorno[field.nome] = input.value;
        debouncedSave();
      });

      if (hasConditionalDependents(field.nome, fields)) {
        input.addEventListener('change', () => updateConditionalFields(fields));
      }

      const errorSpan = document.createElement('span');
      errorSpan.className = 'field-error';

      group.appendChild(input);
      group.appendChild(label);
      group.appendChild(errorSpan);
      rowDiv.appendChild(group);
    });

    DOM.retornoCampos.appendChild(rowDiv);
  });

  updateConditionalFields(fields);
}

function agruparPorLinha(fields) {
  const linhas = [];
  const mapa = new Map();

  fields.forEach(field => {
    // Symbol() garante que cada campo sem `linha` fique em sua própria linha,
    // evitando conflito com linhas numéricas definidas explicitamente.
    const linhaKey = field.linha ?? Symbol();
    if (!mapa.has(linhaKey)) {
      mapa.set(linhaKey, []);
      linhas.push(mapa.get(linhaKey));
    }
    mapa.get(linhaKey).push(field);
  });

  return linhas;
}

function hasConditionalDependents(nome, fields) {
  return fields.some(f => f.condicional?.campoRef === nome);
}

function updateConditionalFields(fields) {
  // Ocultar um condicional também limpa o erro do input: sem isso, o erro
  // reaparece stale (e infla o resumo) quando o campo volta a ser exibido.
  const hideGroup = (group, nome) => {
    group.style.display = 'none';
    delete state.retorno[nome];
    const input = group.querySelector('input, select, textarea');
    if (!input) return;
    input.value = '';
    updateFilledClass(input);
    input.classList.remove('error');
    clearFieldError(input);
  };

  fields.forEach(field => {
    if (!field.condicional) return;

    const group = DOM.retornoCampos.querySelector(`[data-field-nome="${field.nome}"]`);
    if (!group) return;

    const controlEl = document.getElementById(field.condicional.campoRef);
    if (!controlEl) return;

    // Se o campo de controle não tem valor selecionado (placeholder "Selecione"), manter oculto
    if (!controlEl.value) {
      hideGroup(group, field.nome);
      return;
    }

    const valores = Array.isArray(field.condicional.valor)
      ? field.condicional.valor
      : [field.condicional.valor];
    const match = valores.includes(controlEl.value);
    const show = field.condicional.negado ? !match : match;

    if (show) {
      group.style.display = '';
    } else {
      hideGroup(group, field.nome);
    }
  });
}

export function setRetornoData(data) {
  if (!data) return;

  Object.entries(data).forEach(([nome, value]) => {
    const el = document.getElementById(nome);
    if (el) {
      ensureSelectOption(el, value);
      el.value = value;
      updateFilledClass(el);
    }
  });

  const tipo = DOM.tipoOrdem?.value || '';
  if (tipo) {
    updateConditionalFields(getRetornoFields(tipo));
  }
}

export function handleTipoChange() {
  const tipo = DOM.tipoOrdem?.value || '';

  if (tipo === state.lastTipoOrdem) return;

  const prevTipo = state.lastTipoOrdem;
  const prevFields = prevTipo ? getRetornoFields(prevTipo) : null;
  const nextFields = tipo ? getRetornoFields(tipo) : null;
  const sameSchema = Boolean(prevTipo && tipo && prevFields === nextFields);
  const hadRetorno = Object.values(state.retorno || {}).some(
    v => v != null && String(v).trim() !== ''
  );

  state.lastTipoOrdem = tipo;
  state.iniciais['tipo-ordem'] = tipo;

  if (sameSchema) {
    const preserved = { ...state.retorno };
    renderRetorno();
    setRetornoData(preserved);
    collectRetorno();
  } else {
    state.retorno = {};
    renderRetorno();
    if (hadRetorno) showToast('O retorno anterior foi limpo porque o Tipo de Ordem mudou.', false);
  }

  saveState();
}
