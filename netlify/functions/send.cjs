const {
  log,
  requestIdOf,
  createTransport,
  classifySmtpError,
  notifyServerError,
} = require('./alerting.cjs');

exports.handler = async event => {
  const startedAt = Date.now();
  const requestId = requestIdOf(event);

  if (event.httpMethod === 'GET') {
    return {
      statusCode: 200,
      body: JSON.stringify({
        status: 'ok',
        timestamp: new Date().toISOString(),
      }),
    };
  }

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  const { findCoordinatesError } = require('./validate-coordinates.cjs');

  try {
    // ── Segurança: limite de payload ────────────────────────────
    const rawBody = event.body || '';
    if (Buffer.byteLength(rawBody, 'utf-8') > 10 * 1024 * 1024) {
      log('warn', { code: 'PAYLOAD_413', requestId });
      await notifyServerError({
        code: 'PAYLOAD_REJECTED',
        requestId,
        bytes: Buffer.byteLength(rawBody, 'utf-8'),
      });
      return {
        statusCode: 413,
        body: JSON.stringify({ error: 'Payload excede o limite de 10 MB.' }),
      };
    }

    let body;
    try {
      body = JSON.parse(rawBody);
    } catch {
      log('warn', { code: 'BAD_JSON', requestId });
      return {
        statusCode: 400,
        body: JSON.stringify({ error: 'Requisição inválida.' }),
      };
    }
    const { subject, text, attachments } = body;

    if (!subject) {
      return { statusCode: 400, body: JSON.stringify({ error: "Campo 'subject' é obrigatório." }) };
    }

    if (!text || typeof text !== 'string') {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "Campo 'text' é obrigatório." }),
      };
    }

    // ── Segurança: coordenadas no formato exigido ──────────────
    // Barreira independente do cliente: mesmo uma versão antiga em cache
    // não consegue enviar coordenadas inválidas.
    const coordinatesError = findCoordinatesError(text);
    if (coordinatesError) {
      log('info', { code: 'COORDS_REJECTED', requestId });
      await notifyServerError({ code: 'COORDS_REJECTED', requestId });
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: coordinatesError }),
      };
    }

    const SMTP_FROM = process.env.SMTP_FROM;
    if (!SMTP_FROM || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(SMTP_FROM)) {
      await notifyServerError({ code: 'CONFIG', requestId });
      return {
        statusCode: 500,
        body: JSON.stringify({ error: 'SMTP_FROM inválido ou não configurado.' }),
      };
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const toList = (process.env.SMTP_TO || '')
      .split(',')
      .map(e => e.trim())
      .filter(e => e.length > 0);

    if (toList.length === 0) {
      await notifyServerError({ code: 'CONFIG', requestId });
      return { statusCode: 500, body: JSON.stringify({ error: 'SMTP_TO não configurado.' }) };
    }

    const invalid = toList.filter(e => !emailRegex.test(e));
    if (invalid.length > 0) {
      await notifyServerError({ code: 'CONFIG', requestId });
      return {
        statusCode: 500,
        body: JSON.stringify({ error: 'Configuração do servidor de email inválida.' }),
      };
    }

    if (attachments && attachments.length > 12) {
      log('info', { code: 'ATTACHMENTS_LIMIT', requestId });
      await notifyServerError({
        code: 'PAYLOAD_REJECTED',
        requestId,
        attachments: attachments.length,
      });
      return { statusCode: 400, body: JSON.stringify({ error: 'Máximo de 12 anexos permitido.' }) };
    }

    if (attachments) {
      for (const att of attachments) {
        // ── Segurança: sanitiza nome do arquivo ─────────────────
        att.filename = att.filename.replace(/[^a-zA-Z0-9._-]/g, '_');

        const size = Buffer.from(att.content, 'base64').length;
        if (size > 8 * 1024 * 1024) {
          log('warn', { code: 'ATTACHMENT_TOO_LARGE', requestId, bytes: size });
          await notifyServerError({ code: 'PAYLOAD_REJECTED', requestId, bytes: size });
          return {
            statusCode: 400,
            body: JSON.stringify({ error: `Anexo '${att.filename}' excede 8 MB.` }),
          };
        }
      }
    }

    const transporter = createTransport();

    const mailOptions = {
      from: SMTP_FROM,
      to: toList,
      subject,
      text: text || '',
      attachments: attachments || [],
    };

    const smtpStartedAt = Date.now();
    await transporter.sendMail(mailOptions);
    const smtpMs = Date.now() - smtpStartedAt;

    log('info', {
      code: 'SEND_OK',
      requestId,
      smtpMs,
      durMs: Date.now() - startedAt,
      bytes: Buffer.byteLength(rawBody, 'utf-8'),
      attachments: (attachments || []).length,
    });

    const responseBody = JSON.stringify({ success: true });
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: responseBody,
    };
  } catch (error) {
    const code = classifySmtpError(error);
    const durMs = Date.now() - startedAt;
    const bytes = Buffer.byteLength(event.body || '', 'utf-8');
    log('error', {
      code,
      requestId,
      errCode: error.code,
      message: error.message,
      durMs,
      bytes,
      stack: error.stack,
    });
    await notifyServerError({
      code,
      requestId,
      errCode: error.code,
      message: error.message,
      durMs,
      bytes,
    });
    const errorBody = JSON.stringify({ error: 'Erro interno ao enviar o email. Tente novamente.' });
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: errorBody,
    };
  }
};
