const {
  log,
  headerOf,
  safeEqual,
  createThrottle,
  buildAlert,
  sendAlert,
  ALLOWED_CODES,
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

    const { code, requestId, errCode, message, durMs, bytes, attachments } = payload || {};
    if (!ALLOWED_CODES.has(code)) {
      log('warn', { code: 'ALERT_DROPPED' });
      return { statusCode: 202, body: '' };
    }

    if (!throttle.allow(code)) {
      log('info', { code: 'ALERT_THROTTLED', alertCode: code });
      return { statusCode: 202, body: '' };
    }

    await sendAlert(
      buildAlert({
        code,
        origin: 'servidor',
        details: { requestId, errCode, message, durMs, bytes, attachments },
      }),
    );
    return { statusCode: 202, body: '' };
  } catch (error) {
    log('error', { code: 'ALERT_HANDLER_FAILED', message: error?.message });
    return { statusCode: 202, body: '' };
  }
};
