const { log, createThrottle, buildAlert, sendAlert } = require('./alerting.cjs');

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
  'SEND_SLOW',
]);

const throttle = createThrottle();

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

    if (!throttle.allow(code)) return { statusCode: 204, body: '' };

    const details = {};
    if (typeof payload.requestId === 'string') {
      details.requestId = payload.requestId.slice(0, 100);
    }
    if (typeof payload.ua === 'string') details.ua = payload.ua;
    if (Number.isFinite(payload.ms)) details.ms = payload.ms;
    if (Number.isFinite(payload.bytes)) details.bytes = payload.bytes;

    await sendAlert(buildAlert({ code, origin: 'cliente', details }));
    return { statusCode: 204, body: '' };
  } catch (error) {
    log('error', { code: 'ALERT_HANDLER_FAILED', message: error?.message });
    return { statusCode: 204, body: '' };
  }
};
