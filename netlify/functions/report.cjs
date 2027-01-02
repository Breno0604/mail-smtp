const {
  log,
  headerOf,
  referenceIdOf,
  createThrottle,
  extractAlertDetails,
  buildAlert,
  sendAlert,
  isLogOnlyCode,
} = require('./alerting.cjs');

const CLIENT_CODES = new Set([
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
  // Legado: clientes antigos em cache ainda relatam SEND_SLOW. O relato é
  // aceito para log/telemetria, mas nunca gera e-mail (ver isLogOnlyCode).
  'SEND_SLOW',
]);

const throttle = createThrottle();
const REPORT_WINDOW_MS = 60 * 1000;
const REPORT_MAX_PER_IP = 10;
const ipHits = new Map();

function clientIp(event) {
  const direct = headerOf(event, 'x-nf-client-connection-ip') || headerOf(event, 'client-ip');
  if (direct) return direct;
  const forwarded = headerOf(event, 'x-forwarded-for');
  // O primeiro segmento do x-forwarded-for é controlado pelo cliente; o último
  // é o hop mais próximo (o proxy que de fato atendeu a requisição).
  if (forwarded) return forwarded.split(',').pop().trim();
  return 'local';
}

function allowIp(ip, now = Date.now()) {
  const entry = ipHits.get(ip);
  if (!entry || now - entry.start >= REPORT_WINDOW_MS) {
    if (ipHits.size > 2000) ipHits.delete(ipHits.keys().next().value);
    ipHits.set(ip, { start: now, count: 1 });
    return true;
  }
  if (entry.count >= REPORT_MAX_PER_IP) return false;
  entry.count += 1;
  return true;
}

exports.handler = async event => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: '' };

  try {
    const rawBody = event.body || '';
    if (Buffer.byteLength(rawBody, 'utf-8') > 2048) return { statusCode: 204, body: '' };

    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return { statusCode: 204, body: '' };
    }

    const { code } = payload || {};
    if (typeof code !== 'string' || !CLIENT_CODES.has(code)) {
      return { statusCode: 204, body: '' };
    }

    const details = extractAlertDetails({
      ...(payload || {}),
      requestId: referenceIdOf(event, payload.requestId),
    });

    // O limite por IP vem antes do caminho somente-log: senão um flood de
    // códigos somente-log (ex.: SEND_SLOW) nunca seria limitado.
    if (!allowIp(clientIp(event))) return { statusCode: 204, body: '' };

    if (isLogOnlyCode(code)) {
      log('error', { code: 'CLIENT_ALERT', alertCode: code, ...details });
      log('info', { code: 'ALERT_EMAIL_SUPPRESSED', alertCode: code, reason: 'log_only' });
      return { statusCode: 204, body: '' };
    }

    if (!throttle.allow(code, details)) return { statusCode: 204, body: '' };

    log('error', { code: 'CLIENT_ALERT', alertCode: code, ...details });

    await sendAlert(buildAlert({ code, origin: 'cliente', details }));
    return { statusCode: 204, body: '' };
  } catch (error) {
    log('error', { code: 'ALERT_HANDLER_FAILED', message: error?.message });
    return { statusCode: 204, body: '' };
  }
};
