const { log } = require('./alerting.cjs');

// 20s cobre o cold start do Apps Script e a espera do lock (5s). Sem retry:
// uma requisição abortada pode ter sido gravada pelo Google e duplicaria a linha.
const HISTORY_SHEET_TIMEOUT_MS = 20000;
const KNOWN_SCRIPT_REASONS = new Set(['unauthorized', 'invalid row', 'error']);

const HISTORY_FIELDS = [
  { key: 'lider', label: 'Líder' },
  { key: 'parceiro', label: 'Parceiro' },
  { key: 'municipio', label: 'Município' },
  { key: 'coordenadas', label: 'Coordenadas' },
  { key: 'uc', label: 'UC' },
  { key: 'os', label: 'OS' },
  { key: 'notificado', label: 'Notificado' },
  { key: 'placa', label: 'Placa' },
  { key: 'data', label: 'Data' },
  { key: 'hora_inicio', label: 'Início' },
  { key: 'hora_fim', label: 'Fim' },
  { key: 'tipo-ordem', label: 'Tipo de Ordem' },
];

const HISTORY_HEADERS = [...HISTORY_FIELDS.map(field => field.label), 'Retorno'];

// Únicos textos iniciados por "-" que permanecem sem escape: números negativos
// puros (ex.: -42) e coordenadas (ex.: -3.12345678,-38.41567890). O padrão é
// ancorado de ponta a ponta, então "-2+3+cmd|calc" e "-.5+cmd" não passam.
const PURE_NUMBER_OR_COORDINATES = /^-\d+(?:\.\d+)?(?:,-?\d+(?:\.\d+)?)?$/;

// Neutraliza fórmulas (Sheets/CSV injection) sem alterar coordenadas negativas
// legítimas nem o placeholder "-".
function escapeFormulaInjection(text) {
  if (text === '-' || PURE_NUMBER_OR_COORDINATES.test(text)) return text;
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

function normalizeCell(value) {
  if (value === null || value === undefined) return '-';
  const text = String(value).replace(/\s+/g, ' ').trim();
  return text ? escapeFormulaInjection(text) : '-';
}

function formatDateBr(value) {
  if (typeof value !== 'string') return value;
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return value;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function buildHistoryRow(iniciais, review) {
  const source = iniciais && typeof iniciais === 'object' ? iniciais : {};
  return [
    ...HISTORY_FIELDS.map(field =>
      normalizeCell(field.key === 'data' ? formatDateBr(source[field.key]) : source[field.key])
    ),
    normalizeCell(review),
  ];
}

// A gravação no histórico é opcional e best-effort: nenhuma falha pode
// interromper ou alterar a resposta de um envio já confirmado.
async function appendHistoryRow({ iniciais, review, requestId } = {}) {
  const url = process.env.HISTORY_SHEET_URL;
  const token = process.env.HISTORY_SHEET_TOKEN;
  if (!url || !token) {
    log('warn', {
      code: 'HISTORY_SHEET_FAILED',
      requestId,
      reason: 'missing_config',
      field: !url ? 'HISTORY_SHEET_URL' : 'HISTORY_SHEET_TOKEN',
    });
    return false;
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, row: buildHistoryRow(iniciais, review) }),
      signal: AbortSignal.timeout(HISTORY_SHEET_TIMEOUT_MS),
    });
    const result = (await response.text()).trim();
    if (!response.ok || result !== 'ok') {
      log('warn', {
        code: 'HISTORY_SHEET_FAILED',
        requestId,
        status: response.status,
        ...(KNOWN_SCRIPT_REASONS.has(result) ? { reason: result } : {}),
      });
      return false;
    }
    return true;
  } catch (error) {
    log('warn', { code: 'HISTORY_SHEET_FAILED', requestId, errCode: error?.name });
    return false;
  }
}

module.exports = {
  HISTORY_HEADERS,
  HISTORY_SHEET_TIMEOUT_MS,
  buildHistoryRow,
  appendHistoryRow,
};
