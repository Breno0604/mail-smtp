// scripts/limits.js
// Limites de anexos compartilhados por attachments.js, validation.js e ui.js.
// O backend (`netlify/functions/send.cjs`) espelha estes valores de propósito:
// é outro runtime e a duplicação é coberta por tests/send-backend.test.js.

export const ATTACHMENTS_MIN = 2;
export const ATTACHMENTS_MAX = 12;
// Teto só da interface para excesso simultâneo (evita dezenas de miniaturas).
export const ATTACHMENTS_HARD_MAX = ATTACHMENTS_MAX * 2;
export const MAX_FILE_SIZE_MB = 8;
export const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;
// Teto de entrada: acima disso o arquivo nem entra na fila de compactação.
export const MAX_RAW_FILE_SIZE_MB = 30;
export const MAX_RAW_FILE_SIZE_BYTES = MAX_RAW_FILE_SIZE_MB * 1024 * 1024;
// 4 MB brutos ≈ 5,33 MB em base64, abaixo do limite de ~6 MB das Netlify Functions.
export const MAX_TOTAL_SIZE_MB = 4;
export const MAX_TOTAL_SIZE_BYTES = MAX_TOTAL_SIZE_MB * 1024 * 1024;

export function getAttachmentsTotalBytes(files) {
  return files.reduce((total, file) => total + (file?.size || 0), 0);
}

export function getAttachmentExcessMessage(count) {
  const excess = count - ATTACHMENTS_MAX;
  return `Limite de ${ATTACHMENTS_MAX} anexos excedido. Remova ${excess} ${excess === 1 ? 'anexo' : 'anexos'} para enviar.`;
}

export function getAttachmentHardMaxMessage(ignoredCount) {
  return `Limite máximo de ${ATTACHMENTS_HARD_MAX} anexos: ${ignoredCount} arquivo(s) não adicionado(s).`;
}

export function getAttachmentRawOversizeMessage(names) {
  return `Arquivo(s) acima de ${MAX_RAW_FILE_SIZE_MB} MB ignorado(s): ${names.join(', ')}.`;
}

export function getAttachmentFileSizeMessage(names) {
  return `Anexo(s) excedem ${MAX_FILE_SIZE_MB} MB: ${names.join(', ')}. Remova-os para enviar.`;
}

export function getAttachmentTotalExcessMessage(totalBytes) {
  const totalMB = (totalBytes / (1024 * 1024)).toFixed(1).replace('.', ',');
  return `Os anexos somam ${totalMB} MB e excedem o limite total de ${MAX_TOTAL_SIZE_MB} MB. Remova anexos para enviar.`;
}
