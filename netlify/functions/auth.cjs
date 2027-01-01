// Rota /api/auth: login por matrícula, verificação/renovação da sessão e logout.
const { log, headerOf, requestIdOf } = require('./alerting.cjs');
const {
  MATRICULA_RE,
  parseLoginConfig,
  findAccountByMatricula,
  createSessionToken,
  getSessionAccount,
  buildSessionCookie,
  buildClearCookie,
  createLoginThrottle,
} = require('./auth-session.cjs');

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};
const MAX_BODY_BYTES = 1024;
const FAILURE_DELAY_MS = 200;
const loginThrottle = createLoginThrottle();

function json(statusCode, body, headers = {}) {
  return {
    statusCode,
    headers: { ...JSON_HEADERS, ...headers },
    body: JSON.stringify(body),
  };
}

function clientKey(event) {
  const direct = headerOf(event, 'x-nf-client-connection-ip') || headerOf(event, 'client-ip');
  if (direct) return direct;
  const forwarded = headerOf(event, 'x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return 'local';
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function handleLogin(event) {
  const requestId = requestIdOf(event);
  const rawBody = event.body || '';
  if (Buffer.byteLength(rawBody, 'utf-8') > MAX_BODY_BYTES) {
    return json(400, { error: 'Requisição inválida.' });
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return json(400, { error: 'Requisição inválida.' });
  }

  const key = clientKey(event);
  if (loginThrottle.isBlocked(key)) {
    log('warn', { code: 'AUTH_THROTTLED', requestId });
    return json(429, { error: 'Muitas tentativas. Aguarde um pouco e tente novamente.' });
  }

  const matricula = typeof body?.matricula === 'string' ? body.matricula.trim() : '';
  const accounts = parseLoginConfig(process.env.TECNICOS_MATRICULAS);
  const account = MATRICULA_RE.test(matricula)
    ? findAccountByMatricula(accounts, matricula)
    : null;

  if (!account) {
    loginThrottle.registerFailure(key);
    if (accounts.length === 0) {
      log('error', { code: 'AUTH_CONFIG_INVALID', requestId });
    }
    log('warn', { code: 'AUTH_FAILED', requestId });
    await wait(FAILURE_DELAY_MS);
    return json(401, { error: 'Matrícula inválida.' });
  }

  let token;
  try {
    token = createSessionToken(account);
  } catch {
    log('error', { code: 'AUTH_SESSION_FAILED', requestId });
    return json(500, { error: 'Não foi possível iniciar a sessão.' });
  }

  // Só conta como sucesso depois que a sessão foi realmente criada.
  loginThrottle.registerSuccess(key);
  log('info', { code: 'AUTH_OK', requestId });
  return json(200, { tecnico: account.nome }, { 'Set-Cookie': buildSessionCookie(token) });
}

exports.handler = async event => {
  const method = event?.httpMethod || 'GET';

  if (method === 'POST') {
    return handleLogin(event);
  }

  if (method === 'GET') {
    const account = getSessionAccount(event);
    if (!account) return json(401, { error: 'Sessão expirada.' });
    const token = createSessionToken(account);
    return json(200, { tecnico: account.nome }, { 'Set-Cookie': buildSessionCookie(token) });
  }

  if (method === 'DELETE') {
    return {
      statusCode: 204,
      headers: { 'Cache-Control': 'no-store', 'Set-Cookie': buildClearCookie() },
      body: '',
    };
  }

  return json(405, { error: 'Método não permitido.' }, { Allow: 'GET, POST, DELETE' });
};
