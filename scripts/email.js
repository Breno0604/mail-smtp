import { DOM } from './dom.js';
import { getRetornoFields } from './fields.js';
import { collectAllData } from './collectors.js';
import { EQUIPMENT_KEYS } from './equipment-keys.js';
import { formatDate } from './utils.js';
import { retornoTemplates } from './data/retorno-templates.js';

/**
 * Normaliza texto: remove acentos (inclui a cedilha, que o NFD separa em c + U+0327)
 * e converte para MAIÚSCULAS.
 */
function normalizeText(str) {
  if (typeof str !== 'string' || !str) return str;
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

// Build EQUIP_LABELS from EQUIPMENT_KEYS (single source of truth)
const EQUIP_LABELS = {};
EQUIPMENT_KEYS.forEach(e => {
  EQUIP_LABELS[e.key] = e.label;
});

export function matchCondition(condicao, data) {
  if (!condicao) return true;
  if (Array.isArray(condicao)) {
    return condicao.every(c => matchCondition(c, data));
  }
  const valorCampo = data.retorno?.[condicao.campo] ?? '';
  let result;
  if (condicao.valor !== undefined) {
    const valores = Array.isArray(condicao.valor) ? condicao.valor : [condicao.valor];
    result = valores.includes(valorCampo);
  } else if (condicao.diferenteDe !== undefined) {
    result = valorCampo !== condicao.diferenteDe;
  } else {
    return false;
  }
  return condicao.negado ? !result : result;
}

// Valor preenchido = tem conteúdo após remover espaços (pré-visualização). A
// validação estrita continua acontecendo só no envio.
function isFilled(value) {
  return value !== undefined && value !== null && String(value).trim() !== '';
}

function lookupPlaceholder(nome, data) {
  return data.retorno?.[nome] ?? data.iniciais?.[nome];
}

function resolvePlaceholders(texto, data) {
  return texto.replace(/\{([^{}]+)\}/g, (_match, nome) => {
    const valor = lookupPlaceholder(nome, data);
    if (valor === undefined || valor === null || valor === '') return '(nao preenchido)';
    return String(valor);
  });
}

// Blocos com vários placeholders (frases montadas com vários campos) só aparecem
// quando todos eles estão preenchidos.
function blockIsFilled(texto, data) {
  return [...texto.matchAll(/\{([^{}]+)\}/g)].every(([, nome]) =>
    isFilled(lookupPlaceholder(nome, data))
  );
}

export function applyRetornoTemplate(tipo, data, { onlyFilled = false } = {}) {
  const template = retornoTemplates[tipo];
  if (!template) return null;

  const variante = template.find(v => matchCondition(v.condicao, data));
  if (!variante) return null;

  const texto = variante.blocos
    .filter(bloco => matchCondition(bloco.condicao, data))
    .filter(bloco => !onlyFilled || blockIsFilled(bloco.texto, data))
    .map(bloco => resolvePlaceholders(bloco.texto, data))
    .join('\n');

  return onlyFilled ? texto.trim() : texto;
}

// onlyFilled: modo pré-visualização — omite estruturalmente os itens não preenchidos.
// Sem a opção, o corpo do e-mail enviado é gerado exatamente como antes.
export function composeEmail(data, { onlyFilled = false } = {}) {
  let body = '';

  const headerFields = [
    { nome: 'tipo-ordem', label: 'TIPO' },
    { nome: 'os', label: 'OS' },
    { nome: 'uc', label: 'UC' },
    { nome: 'municipio', label: 'MUNICIPIO' },
    { nome: 'notificado', label: 'NOTIFICADO' },
    { nome: 'placa', label: 'PLACA' },
    { nome: 'coordenadas', label: 'COORDENADAS' },
  ];

  headerFields.forEach(field => {
    const raw = data.iniciais?.[field.nome] || '';
    if (onlyFilled && !isFilled(raw)) return;
    body += `${field.label}: ${normalizeText(raw || '\u2014')}\n`;
  });

  body += '\n';

  const partFilter = onlyFilled ? isFilled : Boolean;

  const lider = data.iniciais?.lider || '';
  const parceiro = data.iniciais?.parceiro || '';
  const tecnicos = [lider, parceiro].filter(partFilter).join(' E ');
  if (!onlyFilled || isFilled(tecnicos)) {
    body += `TECNICOS: ${normalizeText(tecnicos || '\u2014')}\n`;
  }

  const dataRaw = data.iniciais?.data || '';
  const horaInicio = data.iniciais?.hora_inicio || '';
  const horaFim = data.iniciais?.hora_fim || '';
  const dataFormatada = dataRaw ? formatDate(dataRaw, { dateOnly: true }) : '';
  const dataParts = [dataFormatada, horaInicio, horaFim ? `AS ${horaFim}` : ''].filter(partFilter);
  const dataTexto = dataParts.join(' ');
  if (!onlyFilled || isFilled(dataTexto)) {
    body += `DATA: ${normalizeText(dataTexto || '\u2014')}\n`;
  }

  if (data.equipamentos.instaladoEquip === 'SIM') {
    const installedItems = Object.keys(data.equipamentos.instalados)
      .filter(
        key => data.equipamentos.instalados[key] && data.equipamentos.instalados[key].trim() !== ''
      )
      .map(
        key => `${EQUIP_LABELS[key] || key}: ${normalizeText(data.equipamentos.instalados[key])}`
      );

    if (installedItems.length > 0) {
      body += '\nEQUIPAMENTOS INSTALADOS:';
      body += '\n' + installedItems.join('\n');
    }
  }

  if (data.equipamentos.retiradoEquip === 'SIM') {
    const removedItems = Object.keys(data.equipamentos.retirados)
      .filter(
        key => data.equipamentos.retirados[key] && data.equipamentos.retirados[key].trim() !== ''
      )
      .map(
        key => `${EQUIP_LABELS[key] || key}: ${normalizeText(data.equipamentos.retirados[key])}`
      );

    if (removedItems.length > 0) {
      body += '\n\nEQUIPAMENTOS RETIRADOS:';
      body += '\n' + removedItems.join('\n') + '\n';
    }
  }

  const tipo = data.iniciais?.['tipo-ordem'] || '';

  const textoPersonalizado = applyRetornoTemplate(tipo, data, { onlyFilled });

  if (textoPersonalizado) {
    body += '\n\n' + normalizeText(textoPersonalizado) + '\n';
  } else {
    const retornoFields = getRetornoFields(tipo);
    const visibleFields = retornoFields.filter(
      field =>
        data.retorno &&
        field.nome in data.retorno &&
        (!onlyFilled || isFilled(data.retorno[field.nome]))
    );
    if (visibleFields.length > 0) {
      body += '\n\n';
      visibleFields.forEach(field => {
        const val = data.retorno[field.nome];
        body += `${normalizeText(field.label)}: ${normalizeText(val || '(nao preenchido)')}\n`;
      });
      body += '\n';
    }
  }

  return onlyFilled ? body.trim() : body;
}

export function updateLivePreview() {
  const data = collectAllData();
  const preview = composeEmail(data, { onlyFilled: true });
  DOM.previewCorpo.textContent = preview;
  DOM.emailPreview.classList.toggle('hidden', preview === '');
}
