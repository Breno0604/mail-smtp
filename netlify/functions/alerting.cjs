const crypto = require('crypto');
const nodemailer = require('nodemailer');

const SMTP_TIMEOUTS = { connectionTimeout: 4000, greetingTimeout: 4000, socketTimeout: 8000 };
// SMTP real leva ~2,4 s por envio; 2,5 s derrubava alertas legítimos.
const ALERT_SEND_TIMEOUT_MS = 6000;
const DISPATCH_TIMEOUT_MS = 1000;
const CODE_COOLDOWN_MS = 30 * 60 * 1000;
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

function createTransport() {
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

function createThrottle(now = Date.now) {
  let windowStart = null;
  let count = 0;
  const lastByCode = new Map();
  return {
    allow(code) {
      const t = now();
      if (windowStart === null || t - windowStart >= WINDOW_MS) {
        windowStart = t;
        count = 0;
      }
      if (count >= WINDOW_MAX) return false;
      const last = lastByCode.get(code);
      if (last !== undefined && t - last < CODE_COOLDOWN_MS) return false;
      count += 1;
      lastByCode.set(code, t);
      return true;
    },
  };
}

function sanitizeLine(value, max) {
  return String(value).replace(/[\r\n]+/g, ' ').slice(0, max);
}

function buildAlert({ code, origin, details = {} }) {
  const subject = `[mail-mvp][ALERTA] ${code}`;
  const lines = [
    '[mail-mvp] Alerta automático',
    `Quando: ${new Date().toISOString()}`,
    `Código: ${code}`,
    `Origem: ${sanitizeLine(origin || 'servidor', 50)}`,
  ];
  if (typeof details.requestId === 'string' && details.requestId) {
    lines.push(`Request ID: ${sanitizeLine(details.requestId, 100)}`);
  }
  if (typeof details.errCode === 'string' && details.errCode) {
    lines.push(`Erro: ${sanitizeLine(details.errCode, 100)}`);
  }
  if (typeof details.message === 'string' && details.message) {
    lines.push(`Detalhe: ${sanitizeLine(details.message, 200)}`);
  }
  const context = [];
  const durMs = Number.isFinite(details.durMs) ? details.durMs : details.ms;
  if (Number.isFinite(durMs)) context.push(`durMs=${durMs}`);
  if (Number.isFinite(details.bytes)) context.push(`bytes=${details.bytes}`);
  const attachments = Array.isArray(details.attachments)
    ? details.attachments.length
    : details.attachments;
  if (Number.isFinite(attachments)) context.push(`anexos=${attachments}`);
  if (typeof details.ua === 'string' && details.ua) {
    context.push(`ua=${sanitizeLine(details.ua, 120)}`);
  }
  if (context.length > 0) lines.push(`Contexto: ${context.join(' ')}`);
  lines.push('Ação: verificar os últimos logs da função no Netlify e a configuração SMTP.');
  return { code, subject, text: lines.join('\n') };
}

async function sendAlert(alert, deps = {}) {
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
  if (!process.env.URL) return false;
  if (!payload || !ALLOWED_CODES.has(payload.code)) return false;
  let timer;
  try {
    const fetchFn = deps.fetch || fetch;
    const url = `${String(process.env.URL).replace(/\/+$/, '')}/.netlify/functions/alert-background`;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Alert dispatch timed out')), DISPATCH_TIMEOUT_MS);
    });
    await Promise.race([
      fetchFn(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-alert-key': process.env.SMTP_PASS || '',
        },
        body: JSON.stringify({
          code: payload.code,
          requestId: payload.requestId,
          errCode: payload.errCode,
          message: payload.message,
          durMs: payload.durMs,
          bytes: payload.bytes,
          attachments: payload.attachments,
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
  headerOf,
  safeEqual,
  createTransport,
  classifySmtpError,
  adminEmails,
  createThrottle,
  buildAlert,
  sendAlert,
  notifyServerError,
  ALLOWED_CODES,
  SMTP_TIMEOUTS,
};
