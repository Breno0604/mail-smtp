const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

function parseTecnicos(raw) {
  if (typeof raw !== 'string') return [];
  const seen = new Set();
  const nomes = [];
  raw.split(',').forEach(part => {
    const nome = part.trim();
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

exports.parseTecnicos = parseTecnicos;
exports.hashTecnicos = hashTecnicos;

exports.handler = async event => {
  const method = event?.httpMethod;
  if (method && method !== 'GET' && method !== 'HEAD') {
    return {
      statusCode: 405,
      headers: { ...JSON_HEADERS, Allow: 'GET, HEAD' },
      body: JSON.stringify({ error: 'Método não permitido' }),
    };
  }

  const tecnicos = parseTecnicos(process.env.TECNICOS);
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
