// scripts/telemetry.js — alertas operacionais do cliente; fire-and-forget, nunca lança.
import { state } from './state.js';

export const CLIENT_CODES = new Set([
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
]);

const DEDUPE_MS = 6 * 60 * 60 * 1000;
const MAX_PER_SESSION = 3;

let sessionCount = 0;

function readLastSent(key) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, max);
}

function markSent(key, now) {
  try {
    localStorage.setItem(key, String(now));
  } catch {
    // Sem storage, vale só o limite de sessão.
  }
}

export function logClientEvent(code, details = {}) {
  try {
    if (typeof code !== 'string' || !CLIENT_CODES.has(code)) return;
    if (typeof fetch !== 'function') return;
    if (sessionCount >= MAX_PER_SESSION) return;

    const now = Date.now();
    const key = `telemetry:${code}`;
    const lastSent = readLastSent(key);
    if (lastSent !== null && now - lastSent < DEDUPE_MS) return;

    const payload = { code };
    const requestId = cleanText(details?.requestId, 100);
    if (requestId) payload.requestId = requestId;
    if (typeof navigator !== 'undefined' && navigator.userAgent) {
      payload.ua = String(navigator.userAgent).slice(0, 200);
    }
    if (Number.isFinite(details?.ms)) payload.ms = details.ms;
    if (Number.isFinite(details?.bytes)) payload.bytes = details.bytes;
    const action = cleanText(details?.action, 120);
    if (action) payload.action = action;
    const message = cleanText(details?.message, 200);
    if (message) payload.message = message;
    const errCode = cleanText(details?.errCode, 100);
    if (errCode) payload.errCode = errCode;

    const iniciais = state.iniciais || {};
    const uc = cleanText(iniciais.uc, 30);
    if (uc) payload.uc = uc;
    const os = cleanText(iniciais.os, 40);
    if (os) payload.os = os;
    const data = cleanText(iniciais.data, 20);
    if (data) payload.data = data;

    sessionCount += 1;
    markSent(key, now);

    fetch('/api/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Telemetria nunca pode afetar o fluxo do usuário.
  }
}
