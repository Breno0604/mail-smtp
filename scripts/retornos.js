import { DOM } from './dom.js';
import { state } from './state.js';
import { saveState } from './persistence.js';
import { addBlurValidation } from './validation.js';
import { getRetornoFields } from './fields.js';
import { INPUT_CREATORS } from './iniciais.js';
import { ensureSelectOption } from './utils.js';
import { clearFieldError, showToast } from './ui.js';
import { updateFilledClass } from './filled-state.js';
import { collectRetorno, getRetornoFieldGroups } from './collectors.js';

// Campo do retorno que é exibido na seção 5 (Revisão), acima da pré-visualização
// do e-mail. Continua em state.retorno (coleta, validação, e-mail, histórico).
const REVISAO_FIELD_NAMES = new Set(['descricao']);

export function renderRetorno() {
  const tipo = DOM.tipoOrdem?.value || '';

  const tipoLabel = tipo ? DOM.tipoOrdem.options[DOM.tipoOrdem.selectedIndex]?.text || tipo : '—';
  const tipoSpan = document.createElement('span');
  tipoSpan.className = 'text-base font-bold text-text';
  tipoSpan.textContent = tipoLabel;
  DOM.retornoDesc.replaceChildren(tipoSpan);

  DOM.retornoCampos.innerHTML = '';
  DOM.revisaoCampos.innerHTML = '';
  DOM.retornoInfo.classList.add('hidden');

  if (!tipo) {
    DOM.retornoPlaceholder.style.display = '';
    return;
  }

  DOM.retornoPlaceholder.style.display = 'none';

  const fields = getRetornoFields(tipo);
  const retornoFields = fields.filter(field => !REVISAO_FIELD_NAMES.has(field.nome));
  const revisaoFields = fields.filter(field => REVISAO_FIELD_NAMES.has(field.nome));

  renderFieldRows(DOM.retornoCampos, retornoFields, fields);
  renderFieldRows(DOM.revisaoCampos, revisaoFields, fields);

  // Tipos cujo retorno tem apenas a descrição: a seção Retorno só aponta onde ela está.
  if (retornoFields.length === 0) {
    DOM.retornoInfo.classList.remove('hidden');
  }

  updateConditionalFields(fields);
}

function renderFieldRows(container, fields, allFields) {
  agruparPorLinha(fields).forEach(camposLinha => {
    const isMultiCampo = camposLinha.length > 1;
    const rowDiv = document.createElement('div');
    rowDiv.className = isMultiCampo ? 'flex gap-3 mb-4' : 'mb-4';

    camposLinha.forEach(field => {
      rowDiv.appendChild(createFieldGroup(field, isMultiCampo, allFields));
    });

    container.appendChild(rowDiv);
  });
}

function createFieldGroup(field, isMultiCampo, allFields) {
  const group = document.createElement('div');
  group.className = isMultiCampo ? 'field-group flex-1' : 'field-group';
  group.dataset.fieldNome = field.nome;

  if (field.condicional) {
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
  // Persistência e preview são delegados aos listeners globais de app.js.
  const syncState = () => {
    state.retorno[field.nome] = input.value;
  };
  input.addEventListener('input', syncState);
  input.addEventListener('change', syncState);

  if (hasConditionalDependents(field.nome, allFields)) {
    input.addEventListener('change', () => updateConditionalFields(allFields));
  }

  const errorSpan = document.createElement('span');
  errorSpan.className = 'field-error';

  group.appendChild(input);
  group.appendChild(label);
  group.appendChild(errorSpan);
  return group;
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

  const groups = new Map(getRetornoFieldGroups().map(group => [group.dataset.fieldNome, group]));

  fields.forEach(field => {
    if (!field.condicional) return;

    const group = groups.get(field.nome);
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
  // Compara o conteúdo do schema: tipos diferentes podem compartilhar a mesma
  // forma de campos em arrays distintos e não devem apagar o retorno digitado.
  const sameSchema =
    Boolean(prevTipo && tipo) && JSON.stringify(prevFields) === JSON.stringify(nextFields);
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
