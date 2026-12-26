const {
  log,
  referenceIdOf,
  classifySmtpError,
  extractAlertDetails,
  notifyServerError,
  adminEmails,
} = require('./alerting.cjs');
const { getSendTransport } = require('./smtp-transport.cjs');
const { getSessionAccount, isAdminAccount } = require('./auth-session.cjs');
const { appendHistoryRow } = require('./history-sheet.cjs');

// O Netlify encerra funções síncronas em 10s; a folga mantém a resposta de
// sucesso dentro do limite mesmo se o Google travar.
const HISTORY_SHEET_START_LIMIT_MS = 7000;

async function reportFailure({
  level,
  logCode,
  alertCode,
  requestId,
  recordDetails,
  fields = {},
}) {
  const details = { action: 'enviando o email', ...fields, ...recordDetails };
  log(level, { code: logCode, requestId, ...details });
  await notifyServerError({ code: alertCode, requestId, ...details });
}

exports.handler = async event => {
  const startedAt = Date.now();
  const requestId = referenceIdOf(event);

  if (event.httpMethod === 'GET') {
    const warm = event?.queryStringParameters?.warm === '1';
    if (warm) {
      try {
        getSendTransport();
      } catch {
        // aquecimento é opcional e nunca deve falhar a resposta de saúde
      }
    }
    return {
      statusCode: 200,
      body: JSON.stringify({
        status: 'ok',
        ...(warm ? { warm: true } : {}),
        timestamp: new Date().toISOString(),
      }),
    };
  }

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  const sessionAccount = getSessionAccount(event);
  if (!sessionAccount) {
    log('warn', { code: 'AUTH_REQUIRED', requestId });
    return {
      statusCode: 401,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        error: 'Sessão expirada. Entre novamente com a matrícula.',
        code: 'AUTH_REQUIRED',
      }),
    };
  }

  const { findCoordinatesError } = require('./validate-coordinates.cjs');

  let recordDetails = {};
  let mailSendAttempted = false;
  try {
    // ── Segurança: limite de payload ────────────────────────────
    const rawBody = event.body || '';
    if (Buffer.byteLength(rawBody, 'utf-8') > 10 * 1024 * 1024) {
      const bytes = Buffer.byteLength(rawBody, 'utf-8');
      const message = 'Payload acima do limite de 10 MB.';
      await reportFailure({
        level: 'warn',
        logCode: 'PAYLOAD_413',
        alertCode: 'PAYLOAD_REJECTED',
        requestId,
        recordDetails,
        fields: { bytes, message },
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
    recordDetails = extractAlertDetails({
      uc: body?.uc,
      os: body?.os,
      data: body?.data,
    });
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
      await reportFailure({
        level: 'info',
        logCode: 'COORDS_REJECTED',
        alertCode: 'COORDS_REJECTED',
        requestId,
        recordDetails,
        fields: { message: coordinatesError },
      });
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: coordinatesError }),
      };
    }

    const SMTP_FROM = process.env.SMTP_FROM;
    if (!SMTP_FROM || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(SMTP_FROM)) {
      const message = 'SMTP_FROM inválido ou não configurado.';
      await reportFailure({
        level: 'error',
        logCode: 'CONFIG',
        alertCode: 'CONFIG',
        requestId,
        recordDetails,
        fields: { message },
      });
      return {
        statusCode: 500,
        body: JSON.stringify({ error: 'SMTP_FROM inválido ou não configurado.' }),
      };
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    // Acesso de teste identificado por MATRICULA_ADMIN envia para email_admin.
    const adminSession = isAdminAccount(sessionAccount);
    const toList = adminSession
      ? adminEmails()
      : (process.env.SMTP_TO || '')
          .split(',')
          .map(e => e.trim())
          .filter(e => e.length > 0);

    if (toList.length === 0) {
      const message = adminSession
        ? 'email_admin inválido ou não configurado.'
        : 'SMTP_TO não configurado.';
      await reportFailure({
        level: 'error',
        logCode: 'CONFIG',
        alertCode: 'CONFIG',
        requestId,
        recordDetails,
        fields: { message },
      });
      return { statusCode: 500, body: JSON.stringify({ error: message }) };
    }

    if (!adminSession) {
      const invalid = toList.filter(e => !emailRegex.test(e));
      if (invalid.length > 0) {
        const message = 'SMTP_TO contém endereço inválido.';
        await reportFailure({
          level: 'error',
          logCode: 'CONFIG',
          alertCode: 'CONFIG',
          requestId,
          recordDetails,
          fields: { message },
        });
        return {
          statusCode: 500,
          body: JSON.stringify({ error: 'Configuração do servidor de email inválida.' }),
        };
      }
    }

    if (attachments !== undefined && !Array.isArray(attachments)) {
      return { statusCode: 400, body: JSON.stringify({ error: "Campo 'attachments' inválido." }) };
    }

    if (attachments && attachments.length > 12) {
      const message = 'Mais de 12 anexos no envio.';
      await reportFailure({
        level: 'info',
        logCode: 'ATTACHMENTS_LIMIT',
        alertCode: 'PAYLOAD_REJECTED',
        requestId,
        recordDetails,
        fields: { attachments: attachments.length, message },
      });
      return { statusCode: 400, body: JSON.stringify({ error: 'Máximo de 12 anexos permitido.' }) };
    }

    if (attachments) {
      for (const att of attachments) {
        if (!att || typeof att.filename !== 'string' || typeof att.content !== 'string') {
          return { statusCode: 400, body: JSON.stringify({ error: 'Anexo inválido.' }) };
        }
        // ── Segurança: sanitiza nome do arquivo ─────────────────
        att.filename = att.filename.replace(/[^a-zA-Z0-9._-]/g, '_');

        const size = Buffer.from(att.content, 'base64').length;
        if (size > 8 * 1024 * 1024) {
          const message = 'Um anexo excede o limite de 8 MB.';
          await reportFailure({
            level: 'warn',
            logCode: 'ATTACHMENT_TOO_LARGE',
            alertCode: 'PAYLOAD_REJECTED',
            requestId,
            recordDetails,
            fields: { bytes: size, message },
          });
          return {
            statusCode: 400,
            body: JSON.stringify({ error: `Anexo '${att.filename}' excede 8 MB.` }),
          };
        }
      }
    }

    const transporter = getSendTransport();

    const mailOptions = {
      from: SMTP_FROM,
      to: toList,
      subject,
      text: text || '',
      attachments: attachments || [],
    };

    mailSendAttempted = true;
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
      ...recordDetails,
    });

    // Só chega aqui depois do envio confirmado pelo SMTP; a função nunca lança.
    if (Date.now() - startedAt < HISTORY_SHEET_START_LIMIT_MS) {
      await appendHistoryRow({ iniciais: body.iniciais, review: text, requestId });
    }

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
    const details = {
      requestId,
      errCode: error.code,
      message: error.message,
      durMs,
      bytes,
      action: 'enviando o email',
      ...recordDetails,
    };
    log('error', { code, ...details, stack: error.stack });
    await notifyServerError({ code, ...details });
    const errorBody = JSON.stringify({
      error: 'Erro interno ao enviar o email. Tente novamente.',
      ...(mailSendAttempted ? { ambiguous: true } : {}),
    });
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: errorBody,
    };
  }
};
