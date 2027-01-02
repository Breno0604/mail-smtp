const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { describeAlert } = require('./alert-messages.cjs');

const SMTP_TIMEOUTS = { connectionTimeout: 4000, greetingTimeout: 4000, socketTimeout: 8000 };
// SMTP real leva ~2,4 s por envio; 2,5 s derrubava alertas legítimos.
const ALERT_SEND_TIMEOUT_MS = 6000;
const DISPATCH_TIMEOUT_MS = 1000;
const CODE_COOLDOWN_MS = 30 * 60 * 1000;
// APP_ERROR é repetitivo: a mesma assinatura só volta a gerar e-mail após
// 12h nesta instância; assinaturas diferentes continuam alertando.
const APP_ERROR_COOLDOWN_MS = 12 * 60 * 60 * 1000;
const APP_ERROR_SIGNATURE_MESSAGE_MAX = 120;
const WINDOW_MS = 60 * 60 * 1000;
const WINDOW_MAX = 5;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SMTP_CODES = new Set([
  'EAUTH',
  'ECONNECTION',
  'ETIMEDOUT',
  'ESOCKET',
  'EDNS',
  'EENVELOPE',
  'EPROTOCOL',
  'EMESSAGE',
  'ECONNRESET',
  'EPIPE',
]);
const ALLOWED_CODES = new Set([
  ...[...SMTP_CODES].map(code => `SMTP_${code}`),
  'SMTP_OTHER',
  'CONFIG',
  'COORDS_REJECTED',
  'UNEXPECTED',
  'SEND_NETWORK',
  'SEND_TIMEOUT',
  'COMPRESS_FAILED',
  'IDB_QUOTA',
  'IDB_FAILED',
  'DUP_CHECK_FAILED',
  'RESTORE_FAILED',
  'SW_FAILED',
  'SENT_STATUS_FAILED',
  'SEND_ATTEMPT_FAILED',
  'ATTACHMENTS_SAVE_FAILED',
  'STARTUP_CLEANUP_FAILED',
  'SW_CACHE_FAILED',
  'RESTORE_ATTACHMENTS_FAILED',
  'APP_ERROR',
  'SEND_SLOW',
  'PAYLOAD_REJECTED',
]);
// Códigos somente-log: reconhecidos para telemetria de clientes antigos em
// cache, mas nunca geram e-mail. SEND_SLOW é redundante porque o servidor já
// registra SEND_OK com durMs/smtpMs/bytes/attachments a cada envio concluído.
// A supressão é aplicada em sendAlert e notifyServerError, além dos handlers.
const LOG_ONLY_CODES = new Set(['SEND_SLOW']);

function isLogOnlyCode(code) {
  return LOG_ONLY_CODES.has(code);
}

function log(level, entry) {
  console.log(JSON.stringify({ level, ts: new Date().toISOString(), ...entry }));
}

function headerOf(event, name) {
  const headers = event?.headers || {};
  const wanted = String(name).toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === wanted) return value == null ? '' : String(value);
  }
  return '';
}

function requestIdOf(event) {
  return headerOf(event, 'x-nf-request-id');
}

function safeEqual(a, b) {
  if (!b) return false;
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function createTransport(options = {}) {
  const port = parseInt(process.env.SMTP_PORT || '465', 10);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
    tls: { rejectUnauthorized: false },
    ...SMTP_TIMEOUTS,
    ...options,
    // Nenhuma mensagem pode ler arquivo do servidor nem buscar URL externa
    // (path/href/raw nos anexos ou no html/text). O nodemailer força estes
    // valores do transporter sobre os dados da mensagem.
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}

function classifySmtpError(error) {
  return error?.code && SMTP_CODES.has(error.code) ? `SMTP_${error.code}` : 'UNEXPECTED';
}

function adminEmails() {
  try {
    const raw = process.env.email_admin || process.env.EMAIL_ADMIN || '';
    const seen = new Set();
    const result = [];
    for (const part of String(raw).split(',')) {
      const email = part.trim();
      if (!EMAIL_RE.test(email) || seen.has(email)) continue;
      seen.add(email);
      result.push(email);
      if (result.length >= 3) break;
    }
    return result;
  } catch {
    return [];
  }
}

function normalizeForSignature(value, max) {
  return cleanOptional(value, max).replace(/\s+/g, ' ').trim().toLowerCase();
}

function buildAlertSignature(code, details = {}) {
  if (code !== 'APP_ERROR') return code;
  const errCode = normalizeForSignature(details?.errCode, 100);
  const message = normalizeForSignature(details?.message, 200).slice(
    0,
    APP_ERROR_SIGNATURE_MESSAGE_MAX
  );
  return `APP_ERROR|${errCode}|${message}`;
}

function cooldownMsFor(code) {
  return code === 'APP_ERROR' ? APP_ERROR_COOLDOWN_MS : CODE_COOLDOWN_MS;
}

function createThrottle(now = Date.now) {
  let windowStart = null;
  let count = 0;
  const lastByKey = new Map();
  return {
    allow(code, details = {}) {
      // Defesa central: código somente-log nunca consome a janela nem passa.
      if (isLogOnlyCode(code)) return false;
      const t = now();
      if (windowStart === null || t - windowStart >= WINDOW_MS) {
        windowStart = t;
        count = 0;
      }
      if (count >= WINDOW_MAX) return false;
      const key = buildAlertSignature(code, details);
      const last = lastByKey.get(key);
      if (last !== undefined && t - last < cooldownMsFor(code)) return false;
      count += 1;
      lastByKey.set(key, t);
      return true;
    },
  };
}

function sanitizeLine(value, max) {
  return String(value)
    .replace(/[\r\n]+/g, ' ')
    .slice(0, max);
}

function cleanOptional(value, max) {
  if (typeof value !== 'string' && !(typeof value === 'number' && Number.isFinite(value))) {
    return '';
  }
  return sanitizeLine(value, max).trim();
}

function formatDateBr(value) {
  const clean = cleanOptional(value, 20);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : clean;
}

function describeDevice(ua) {
  return /Mobi|Android|iPhone|iPad|iPod/i.test(ua) ? 'celular/tablet' : 'computador';
}

function describeBrowser(ua) {
  if (/Edg\//.test(ua)) return 'Edge';
  if (/OPR\//.test(ua)) return 'Opera';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Chrome\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua)) return 'Safari';
  return '';
}

function referenceIdOf(event, provided) {
  const given = cleanOptional(provided, 100);
  if (given) return given;
  const fromHeader = cleanOptional(headerOf(event, 'x-nf-request-id'), 100);
  if (fromHeader) return fromHeader;
  return `local-${crypto.randomBytes(4).toString('hex')}`;
}

function extractAlertDetails(source = {}) {
  const input = source && typeof source === 'object' ? source : {};
  const details = {};
  const requestId = cleanOptional(input.requestId, 100);
  if (requestId) details.requestId = requestId;
  const uc = cleanOptional(input.uc, 30);
  if (uc) details.uc = uc;
  const os = cleanOptional(input.os, 40);
  if (os) details.os = os;
  const data = cleanOptional(input.data, 20);
  if (data) details.data = data;
  const action = cleanOptional(input.action, 120);
  if (action) details.action = action;
  const errCode = cleanOptional(input.errCode, 100);
  if (errCode) details.errCode = errCode;
  const message = cleanOptional(input.message, 200);
  if (message) details.message = message;
  const durMs = Number.isFinite(input.durMs)
    ? input.durMs
    : Number.isFinite(input.ms)
      ? input.ms
      : null;
  if (durMs !== null) details.durMs = durMs;
  if (Number.isFinite(input.bytes)) details.bytes = input.bytes;
  if (Number.isFinite(input.attachments)) details.attachments = input.attachments;
  const ua = cleanOptional(input.ua, 200);
  if (ua) details.ua = ua;
  return details;
}

function buildAlert({ code, origin, details = {} }) {
  const info = describeAlert(code);
  const subject = `[mail-mvp][ALERTA] ${code}`;
  const lines = [
    '[mail-mvp] Alerta automático',
    `Quando: ${new Date().toISOString()}`,
    `O que aconteceu: ${info.summary}`,
    `Código: ${code}`,
    `Origem: ${sanitizeLine(origin || 'servidor', 50)}`,
  ];
  const uc = cleanOptional(details?.uc, 30);
  if (uc) lines.push(`UC: ${uc}`);
  const os = cleanOptional(details?.os, 40);
  if (os) lines.push(`OS: ${os}`);
  const data = formatDateBr(details?.data);
  if (data) lines.push(`Data: ${data}`);
  const requestId = cleanOptional(details?.requestId, 100);
  if (requestId) lines.push(`Referência: ${requestId}`);
  const action = cleanOptional(details?.action, 120);
  if (action) lines.push(`O que estava fazendo: ${action}`);
  const errCode = cleanOptional(details?.errCode, 100);
  if (errCode) lines.push(`Erro: ${errCode}`);
  const message = cleanOptional(details?.message, 200);
  if (message) lines.push(`Detalhe: ${message}`);
  const durMs = Number.isFinite(details?.durMs) ? details.durMs : details?.ms;
  if (Number.isFinite(durMs)) lines.push(`Tempo: ${durMs} ms`);
  if (Number.isFinite(details?.bytes)) lines.push(`Tamanho: ${details.bytes} bytes`);
  const attachments = Array.isArray(details?.attachments)
    ? details.attachments.length
    : details?.attachments;
  if (Number.isFinite(attachments)) lines.push(`Anexos: ${attachments}`);
  const ua = cleanOptional(details?.ua, 300);
  if (ua) {
    lines.push(`Dispositivo: ${describeDevice(ua)}`);
    lines.push(`Navegador: ${describeBrowser(ua) || cleanOptional(ua, 80)}`);
  }
  lines.push(`Ação sugerida: ${info.hint}`);
  return { code, subject, text: lines.join('\n') };
}

async function sendAlert(alert, deps = {}) {
  if (isLogOnlyCode(alert?.code)) {
    log('info', { code: 'ALERT_EMAIL_SUPPRESSED', alertCode: alert.code, reason: 'log_only' });
    return false;
  }
  const to = adminEmails();
  if (to.length === 0) {
    log('error', { code: 'ADMIN_EMAIL_INVALID' });
    return false;
  }
  const from = process.env.SMTP_FROM;
  if (!from || !EMAIL_RE.test(from)) {
    log('error', { code: 'CONFIG', field: 'SMTP_FROM' });
    return false;
  }
  let timer;
  try {
    const transport = deps.transport || createTransport();
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error('Alert send timed out');
        error.code = 'ALERT_SEND_TIMEOUT';
        reject(error);
      }, ALERT_SEND_TIMEOUT_MS);
    });
    await Promise.race([
      transport.sendMail({ from, to, subject: alert.subject, text: alert.text }),
      timeout,
    ]);
    log('info', { code: 'ALERT_SENT', alertCode: alert.code });
    return true;
  } catch (error) {
    log('error', {
      code: 'ALERT_FAILED',
      alertCode: alert.code,
      errCode: error?.code,
    });
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function notifyServerError(payload, deps = {}) {
  if (payload && isLogOnlyCode(payload.code)) {
    log('info', {
      code: 'ALERT_EMAIL_SUPPRESSED',
      alertCode: payload.code,
      reason: 'log_only',
    });
    return false;
  }
  const baseUrl = process.env.URL;
  if (!baseUrl) {
    log('warn', { code: 'ALERT_DISPATCH_FAILED', reason: 'missing_config', field: 'URL' });
    return false;
  }
  const alertKey = process.env.ALERT_KEY || '';
  if (!alertKey) {
    log('warn', { code: 'ALERT_DISPATCH_FAILED', reason: 'missing_config', field: 'ALERT_KEY' });
    return false;
  }
  if (!payload || !ALLOWED_CODES.has(payload.code)) return false;
  let timer;
  try {
    const fetchFn = deps.fetch || fetch;
    const url = `${String(baseUrl).replace(/\/+$/, '')}/.netlify/functions/alert-background`;
    const details = extractAlertDetails(payload);
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Alert dispatch timed out')), DISPATCH_TIMEOUT_MS);
    });
    await Promise.race([
      fetchFn(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-alert-key': alertKey,
        },
        body: JSON.stringify({
          code: payload.code,
          ...details,
        }),
      }),
      timeout,
    ]);
    return true;
  } catch {
    log('warn', { code: 'ALERT_DISPATCH_FAILED', alertCode: payload.code });
    return false;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  log,
  requestIdOf,
  referenceIdOf,
  headerOf,
  safeEqual,
  createTransport,
  classifySmtpError,
  adminEmails,
  createThrottle,
  buildAlertSignature,
  isLogOnlyCode,
  extractAlertDetails,
  buildAlert,
  sendAlert,
  notifyServerError,
  ALLOWED_CODES,
  LOG_ONLY_CODES,
  APP_ERROR_COOLDOWN_MS,
  CODE_COOLDOWN_MS,
  SMTP_TIMEOUTS,
};
