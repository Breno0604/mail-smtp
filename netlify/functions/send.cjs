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

const HISTORY_DISPATCH_TIMEOUT_MS = 1500;
const MAX_ATTACHMENTS = 12;
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
// Códigos do nodemailer que acontecem antes de qualquer dado sair para o
// servidor, então não existe risco de entrega duplicada ao reenviar.
const PRE_SEND_SMTP_CODES = new Set(['EAUTH', 'ECONNECTION', 'EDNS', 'EENVELOPE', 'EPROTOCOL']);
// Tipos que o cliente anexa (imagens e PDF; ver scripts/attachment-types.js).
// Fora da allowlist o contentType é descartado e o nodemailer deduz pelo nome.
const ALLOWED_ATTACHMENT_TYPES = new Set([
  'application/pdf',
  'application/octet-stream',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/heic',
  'image/heif',
  'image/avif',
  'image/tiff',
]);

function json(statusCode, body, headers = {}) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  };
}

/**
 * Valida o anexo e devolve uma cópia só com os campos aceitos. O objeto do
 * cliente nunca vai direto ao nodemailer: `path`, `href` e `raw` têm
 * precedência sobre `content` (leitura de arquivo do servidor e SSRF), e
 * `headers`/`cid`/`contentDisposition` injetariam cabeçalhos e disposição
 * arbitrários.
 * @returns {{attachment: object}|{error: string, bytes?: number}}
 */
function checkAttachment(attachment) {
  if (
    !attachment ||
    typeof attachment.filename !== 'string' ||
    typeof attachment.content !== 'string'
  ) {
    return { error: 'Anexo inválido.' };
  }
  if (attachment.encoding !== undefined && attachment.encoding !== 'base64') {
    return { error: 'Anexo inválido.' };
  }

  const clean = {
    filename: attachment.filename.replace(/[^a-zA-Z0-9._-]/g, '_'),
    content: attachment.content,
    encoding: 'base64',
  };
  const contentType =
    typeof attachment.contentType === 'string' ? attachment.contentType.trim().toLowerCase() : '';
  if (ALLOWED_ATTACHMENT_TYPES.has(contentType)) clean.contentType = contentType;

  const bytes = Buffer.byteLength(clean.content, 'base64');
  if (bytes > MAX_ATTACHMENT_BYTES) {
    return { error: `Anexo '${clean.filename}' excede 8 MB.`, bytes };
  }
  return { attachment: clean };
}

function isAmbiguousSendError(error) {
  return !PRE_SEND_SMTP_CODES.has(error?.code);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

async function reportFailure({ level, logCode, alertCode, requestId, recordDetails, fields = {} }) {
  const details = { action: 'enviando o email', ...fields, ...recordDetails };
  log(level, { code: logCode, requestId, ...details });
  await notifyServerError({ code: alertCode, requestId, ...details });
}

// Despacho best-effort para a função background (mesmo padrão de
// notifyServerError): nunca lança, para não transformar um envio já
// confirmado em erro nem atrasar a resposta ao usuário.
async function dispatchHistoryRow({ iniciais, review, requestId }) {
  const baseUrl = process.env.URL;
  const alertKey = process.env.ALERT_KEY || '';
  if (!baseUrl || !alertKey) {
    log('warn', {
      code: 'HISTORY_SHEET_FAILED',
      requestId,
      reason: 'missing_config',
      field: !baseUrl ? 'URL' : 'ALERT_KEY',
    });
    return false;
  }

  let timer;
  try {
    const url = `${String(baseUrl).replace(/\/+$/, '')}/.netlify/functions/history-background`;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('History dispatch timed out')),
        HISTORY_DISPATCH_TIMEOUT_MS
      );
    });
    const response = await Promise.race([
      fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-alert-key': alertKey,
        },
        body: JSON.stringify({ iniciais, review, requestId }),
      }),
      timeout,
    ]);
    if (
      response &&
      (response.ok === false || (typeof response.status === 'number' && response.status >= 400))
    ) {
      log('warn', {
        code: 'HISTORY_SHEET_FAILED',
        requestId,
        reason: 'dispatch_failed',
        status: response.status,
      });
      return false;
    }
    return true;
  } catch (error) {
    log('warn', {
      code: 'HISTORY_SHEET_FAILED',
      requestId,
      reason: 'dispatch_failed',
      errCode: error?.name,
    });
    return false;
  } finally {
    clearTimeout(timer);
  }
}

exports.checkAttachment = checkAttachment;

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
    return json(200, {
      status: 'ok',
      ...(warm ? { warm: true } : {}),
      timestamp: new Date().toISOString(),
    });
  }

  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  const sessionAccount = getSessionAccount(event);
  if (!sessionAccount) {
    log('warn', { code: 'AUTH_REQUIRED', requestId });
    return json(401, {
      error: 'Sessão expirada. Entre novamente com a matrícula.',
      code: 'AUTH_REQUIRED',
    });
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
      return json(413, { error: 'Payload excede o limite de 10 MB.' });
    }

    let body;
    try {
      body = JSON.parse(rawBody);
    } catch {
      log('warn', { code: 'BAD_JSON', requestId });
      return json(400, { error: 'Requisição inválida.' });
    }
    if (!isPlainObject(body)) {
      log('warn', { code: 'BAD_JSON', requestId });
      return json(400, { error: 'Requisição inválida.' });
    }
    recordDetails = extractAlertDetails({
      uc: body.uc,
      os: body.os,
      data: body.data,
    });
    const { subject, text, attachments } = body;

    if (!subject) {
      return json(400, { error: "Campo 'subject' é obrigatório." });
    }

    if (!text || typeof text !== 'string') {
      return json(400, { error: "Campo 'text' é obrigatório." });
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
      return json(400, { error: coordinatesError });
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
      return json(500, { error: message });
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
      return json(500, { error: message });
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
        return json(500, { error: 'Configuração do servidor de email inválida.' });
      }
    }

    if (attachments !== undefined && !Array.isArray(attachments)) {
      return json(400, { error: "Campo 'attachments' inválido." });
    }

    if (attachments && attachments.length > MAX_ATTACHMENTS) {
      const message = 'Mais de 12 anexos no envio.';
      await reportFailure({
        level: 'info',
        logCode: 'ATTACHMENTS_LIMIT',
        alertCode: 'PAYLOAD_REJECTED',
        requestId,
        recordDetails,
        fields: { attachments: attachments.length, message },
      });
      return json(400, { error: 'Máximo de 12 anexos permitido.' });
    }

    const safeAttachments = [];
    for (const att of attachments || []) {
      const checked = checkAttachment(att);
      if (!checked.attachment) {
        if (checked.bytes !== undefined) {
          const message = 'Um anexo excede o limite de 8 MB.';
          await reportFailure({
            level: 'warn',
            logCode: 'ATTACHMENT_TOO_LARGE',
            alertCode: 'PAYLOAD_REJECTED',
            requestId,
            recordDetails,
            fields: { bytes: checked.bytes, message },
          });
        }
        return json(400, { error: checked.error });
      }
      safeAttachments.push(checked.attachment);
    }

    const transporter = getSendTransport();

    const mailOptions = {
      from: SMTP_FROM,
      to: toList,
      subject,
      text,
      attachments: safeAttachments,
      disableFileAccess: true,
      disableUrlAccess: true,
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
      attachments: safeAttachments.length,
      ...recordDetails,
    });

    // Só despacha depois do envio confirmado pelo SMTP; a gravação na
    // planilha acontece em background e nunca muda esta resposta.
    await dispatchHistoryRow({ iniciais: body.iniciais, review: text, requestId });

    return json(200, { success: true });
  } catch (error) {
    const code = classifySmtpError(error);
    const durMs = Date.now() - startedAt;
    const bytes = Buffer.byteLength(event.body || '', 'utf-8');
    const details = {
      requestId,
      errCode: error?.code,
      message: error?.message,
      durMs,
      bytes,
      action: 'enviando o email',
      ...recordDetails,
    };
    log('error', { code, ...details, stack: error?.stack });
    await notifyServerError({ code, ...details });
    return json(500, {
      error: 'Erro interno ao enviar o email. Tente novamente.',
      ...(mailSendAttempted && isAmbiguousSendError(error) ? { ambiguous: true } : {}),
    });
  }
};
