const {
  log,
  headerOf,
  referenceIdOf,
  safeEqual,
  createThrottle,
  extractAlertDetails,
  buildAlert,
  sendAlert,
  ALLOWED_CODES,
  isLogOnlyCode,
} = require('./alerting.cjs');

const throttle = createThrottle();

exports.handler = async event => {
  try {
    if (event.httpMethod !== 'POST') return { statusCode: 405, body: '' };

    const expected = process.env.SMTP_PASS || '';
    const provided = headerOf(event, 'x-alert-key');
    if (!expected || !safeEqual(provided, expected)) {
      log('warn', { code: 'ALERT_UNAUTHORIZED' });
      return { statusCode: 401, body: '' };
    }

    const rawBody = event.body || '';
    if (Buffer.byteLength(rawBody, 'utf-8') > 4096) return { statusCode: 202, body: '' };

    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      log('warn', { code: 'ALERT_DROPPED' });
      return { statusCode: 202, body: '' };
    }

    const { code } = payload || {};
    if (!ALLOWED_CODES.has(code)) {
      log('warn', { code: 'ALERT_DROPPED' });
      return { statusCode: 202, body: '' };
    }

    const details = extractAlertDetails({
      ...(payload || {}),
      requestId: referenceIdOf(event, payload.requestId),
    });

    if (isLogOnlyCode(code)) {
      log('error', { code: 'SERVER_ALERT', alertCode: code, ...details });
      log('info', { code: 'ALERT_EMAIL_SUPPRESSED', alertCode: code, reason: 'log_only' });
      return { statusCode: 202, body: '' };
    }

    if (!throttle.allow(code, details)) {
      log('info', { code: 'ALERT_THROTTLED', alertCode: code });
      return { statusCode: 202, body: '' };
    }
    log('error', { code: 'SERVER_ALERT', alertCode: code, ...details });

    await sendAlert(buildAlert({ code, origin: 'servidor', details }));
    return { statusCode: 202, body: '' };
  } catch (error) {
    log('error', { code: 'ALERT_HANDLER_FAILED', message: error?.message });
    return { statusCode: 202, body: '' };
  }
};
