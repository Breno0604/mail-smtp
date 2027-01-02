// Sessão de login por matrícula (técnicos) e identificação do acesso admin.
// Funções puras para facilitar testes e reaproveitamento (ex.: migração Cloudflare).
const crypto = require('node:crypto');
const { headerOf, log } = require('./alerting.cjs');

const LOGIN_COOKIE = 'mail_sessao';
const SESSION_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;
const MATRICULA_RE = /^\d{4,6}$/;
const SESSION_VERSION = 'v1';

function digest(value) {
  return crypto
    .createHash('sha256')
    .update(String(value ?? ''), 'utf8')
    .digest();
}

function safeEqualText(a, b) {
  return crypto.timingSafeEqual(digest(a), digest(b));
}

/** Remove aspas em volta do valor e de cada entrada (separadores ; , ou linha) */
function stripQuotes(value) {
  return String(value)
    .replace(/(^|[,;\n])\s*["']/g, '$1')
    .replace(/["']\s*(?=[,;\n]|$)/g, '');
}

/**
 * Lê TECNICOS_MATRICULAS: uma linha "Nome=matricula" por técnico.
 * Linhas inválidas e nomes/matrículas duplicados são descartados (o primeiro vale).
 */
function parseLoginConfig(raw) {
  const accounts = [];
  const seenNames = new Set();
  const seenMatriculas = new Set();
  if (typeof raw !== 'string' || !raw) return accounts;

  // Aceita uma linha por técnico e também uma linha só com ; , espaço ou pares
  // colados (o campo de segredo da Netlify é de linha única e pode remover as
  // quebras de linha ao colar). Escapes literais \n também são tratados.
  // Aspas em volta do valor ou de cada entrada (padrão de .env) são removidas.
  const unquoted = stripQuotes(
    raw
      .replace(/\\r\\n/g, '\n')
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\n')
  );
  const pattern = /([^=;,\r\n]+?)=\s*(\d{4,6})(?=\s*(?:[;,]|\p{L}|$))/gu;
  for (const match of unquoted.matchAll(pattern)) {
    const nome = match[1].trim().replace(/^["']+|["']+$/g, '');
    const matricula = match[2].trim();
    if (!nome || !MATRICULA_RE.test(matricula)) continue;
    const nameKey = nome.toUpperCase();
    if (seenNames.has(nameKey) || seenMatriculas.has(matricula)) continue;
    seenNames.add(nameKey);
    seenMatriculas.add(matricula);
    accounts.push({ nome, matricula });
  }
  return accounts;
}

function findAccountByMatricula(accounts, matricula) {
  if (typeof matricula !== 'string' || !MATRICULA_RE.test(matricula)) return null;
  let found = null;
  for (const account of accounts || []) {
    if (safeEqualText(account.matricula, matricula)) found = account;
  }
  return found;
}

function getSessionSecret() {
  const secret = process.env.SESSION_SECRET;
  return typeof secret === 'string' && secret.trim() ? secret : '';
}

function signPayload(payloadPart, matricula) {
  const secret = getSessionSecret();
  if (!secret) {
    log('error', { code: 'SESSION_SECRET_MISSING' });
    throw new Error('SESSION_SECRET não configurado.');
  }
  const key = crypto.createHmac('sha256', secret).update(String(matricula)).digest();
  return crypto.createHmac('sha256', key).update(payloadPart).digest('base64url');
}

function createSessionToken(account, now = Date.now()) {
  const expiresAt = Math.floor(now / 1000) + SESSION_MAX_AGE_SECONDS;
  const payload = { n: account.nome, e: expiresAt };
  const payloadPart = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signPayload(payloadPart, account.matricula);
  return `${SESSION_VERSION}.${payloadPart}.${signature}`;
}

function verifySessionToken(token, accounts, now = Date.now()) {
  if (typeof token !== 'string' || !token) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== SESSION_VERSION) return null;
  const [, payloadPart, signature] = parts;

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || typeof payload.n !== 'string' || typeof payload.e !== 'number') return null;
  if (payload.e <= Math.floor(now / 1000)) return null;

  const account = (accounts || []).find(item => item.nome === payload.n);
  if (!account) return null;
  if (!getSessionSecret()) {
    log('error', { code: 'SESSION_SECRET_MISSING' });
    return null;
  }
  const expected = signPayload(payloadPart, account.matricula);
  return safeEqualText(expected, signature) ? account : null;
}

function getSessionToken(event) {
  const raw = headerOf(event, 'cookie');
  if (!raw) return '';
  for (const part of raw.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() === LOGIN_COOKIE) {
      return part.slice(separator + 1).trim();
    }
  }
  return '';
}

function getSessionAccount(event, { accounts, now = Date.now() } = {}) {
  const list = accounts || parseLoginConfig(process.env.TECNICOS_MATRICULAS);
  const token = getSessionToken(event);
  if (!token) return null;
  return verifySessionToken(token, list, now);
}

function isAdminMatricula(matricula) {
  const admin = (process.env.MATRICULA_ADMIN || process.env.matricula_admin || '').trim();
  if (!admin || typeof matricula !== 'string' || !matricula) return false;
  return safeEqualText(matricula, admin);
}

function isAdminAccount(account) {
  return Boolean(account && isAdminMatricula(account.matricula));
}

function buildSessionCookie(token) {
  return `${LOGIN_COOKIE}=${token}; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
}

function buildClearCookie() {
  return `${LOGIN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

/**
 * Limite de tentativas por origem na memória da instância (parcial em serverless).
 * Após `maxFailures` erros dentro de `windowMs`, bloqueia a origem por `blockMs`.
 */
function createLoginThrottle({
  now = Date.now,
  maxFailures = 5,
  windowMs = 60 * 1000,
  blockMs = 60 * 1000,
  maxEntries = 5000,
} = {}) {
  const attempts = new Map();

  function pruneExpired(t) {
    for (const [k, entry] of attempts) {
      if (entry.blockedUntil && entry.blockedUntil <= t) {
        attempts.delete(k);
      } else if (!entry.blockedUntil && t - entry.firstAt >= windowMs) {
        attempts.delete(k);
      }
    }
    if (attempts.size >= maxEntries) {
      const oldestKey = attempts.keys().next().value;
      if (oldestKey !== undefined) attempts.delete(oldestKey);
    }
  }

  return {
    isBlocked(key) {
      const entry = attempts.get(key);
      if (!entry) return false;
      const t = now();
      if (entry.blockedUntil > t) return true;
      if (entry.blockedUntil && entry.blockedUntil <= t) {
        attempts.delete(key);
        return false;
      }
      if (t - entry.firstAt >= windowMs) {
        attempts.delete(key);
      }
      return false;
    },
    registerFailure(key) {
      const t = now();
      if (!attempts.has(key) && attempts.size >= maxEntries) {
        pruneExpired(t);
      }
      let entry = attempts.get(key);
      if (!entry || t - entry.firstAt >= windowMs) {
        entry = { count: 0, firstAt: t, blockedUntil: 0 };
      }
      entry.count += 1;
      if (entry.count >= maxFailures) {
        entry.blockedUntil = t + blockMs;
        entry.count = 0;
        entry.firstAt = t;
      }
      attempts.set(key, entry);
    },
    registerSuccess(key) {
      attempts.delete(key);
    },
    reset() {
      attempts.clear();
    },
  };
}

module.exports = {
  LOGIN_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  MATRICULA_RE,
  parseLoginConfig,
  findAccountByMatricula,
  createSessionToken,
  verifySessionToken,
  getSessionToken,
  getSessionAccount,
  isAdminMatricula,
  isAdminAccount,
  buildSessionCookie,
  buildClearCookie,
  createLoginThrottle,
};
