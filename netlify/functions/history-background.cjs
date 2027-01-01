const { log, headerOf, referenceIdOf, safeEqual } = require('./alerting.cjs');
const { appendHistoryRow } = require('./history-sheet.cjs');

// O payload traz só os campos iniciais e o texto do e-mail (sem anexos).
const HISTORY_BACKGROUND_MAX_BODY_BYTES = 256 * 1024;

exports.handler = async event => {
  let requestId;
  try {
    if (event?.httpMethod !== 'POST') return { statusCode: 405, body: '' };

    const expected = process.env.ALERT_KEY || process.env.SMTP_PASS || '';
    const provided = headerOf(event, 'x-alert-key');
    if (!expected || !safeEqual(provided, expected)) {
      log('warn', { code: 'HISTORY_SHEET_FAILED', reason: 'unauthorized' });
      return { statusCode: 401, body: '' };
    }

    const rawBody = event.body || '';
    if (Buffer.byteLength(rawBody, 'utf-8') > HISTORY_BACKGROUND_MAX_BODY_BYTES) {
      log('warn', { code: 'HISTORY_SHEET_FAILED', reason: 'payload_too_large' });
      return { statusCode: 202, body: '' };
    }

    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      log('warn', { code: 'HISTORY_SHEET_FAILED', reason: 'invalid_json' });
      return { statusCode: 202, body: '' };
    }

    requestId = referenceIdOf(event, payload?.requestId);
    await appendHistoryRow({ iniciais: payload?.iniciais, review: payload?.review, requestId });
    return { statusCode: 202, body: '' };
  } catch (error) {
    log('warn', {
      code: 'HISTORY_SHEET_FAILED',
      requestId,
      reason: 'handler_error',
      errCode: error?.name,
    });
    return { statusCode: 202, body: '' };
  }
};

module.exports.HISTORY_BACKGROUND_MAX_BODY_BYTES = HISTORY_BACKGROUND_MAX_BODY_BYTES;
