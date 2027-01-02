const { parseLoginConfig } = require('./auth-session.cjs');

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

function parseTecnicos(raw) {
  if (typeof raw !== 'string') return [];
  const seen = new Set();
  const nomes = [];
  raw.split(',').forEach(part => {
    // Aspas em volta do valor ou de cada nome (padrão de .env) são removidas.
    const nome = part.trim().replace(/^["']+|["']+$/g, '');
    if (!nome) return;
    const key = nome.toUpperCase();
    if (seen.has(key)) return;
    seen.add(key);
    nomes.push(nome);
  });
  return nomes;
}

function hashTecnicos(nomes) {
  const source = nomes.join('\n');
  let hash = 0x811c9dc5;
  for (let i = 0; i < source.length; i++) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

// Junta TECNICOS com os nomes que têm login; o nome do cadastro de login vira
// a grafia canônica para o campo Líder encontrar a opção.
function mergeTecnicos(nomes, loginNomes = []) {
  const loginCanonical = new Map();
  for (const nome of loginNomes) {
    const trimmed = String(nome || '').trim();
    const key = trimmed.toUpperCase();
    if (key && !loginCanonical.has(key)) loginCanonical.set(key, trimmed);
  }
  const seen = new Set();
  const result = [];
  const add = nome => {
    const trimmed = String(nome || '').trim();
    const key = trimmed.toUpperCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    result.push(loginCanonical.get(key) || trimmed);
  };
  for (const nome of nomes || []) add(nome);
  for (const nome of loginNomes || []) add(nome);
  return result;
}

exports.parseTecnicos = parseTecnicos;
exports.hashTecnicos = hashTecnicos;
exports.mergeTecnicos = mergeTecnicos;

exports.handler = async event => {
  const method = event?.httpMethod;
  if (method && method !== 'GET' && method !== 'HEAD') {
    return {
      statusCode: 405,
      headers: { ...JSON_HEADERS, Allow: 'GET, HEAD' },
      body: JSON.stringify({ error: 'Método não permitido' }),
    };
  }

  const nomesLogin = parseLoginConfig(process.env.TECNICOS_MATRICULAS).map(conta => conta.nome);
  const tecnicos = mergeTecnicos(parseTecnicos(process.env.TECNICOS), nomesLogin);
  const hash = hashTecnicos(tecnicos);
  const body = {
    tecnicos,
    hash,
    version: hash,
    updatedAt: new Date().toISOString(),
  };

  return {
    statusCode: 200,
    headers: JSON_HEADERS,
    body: method === 'HEAD' ? '' : JSON.stringify(body),
  };
};
