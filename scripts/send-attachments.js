import { compressAttachments, getTotalAttachmentBytes } from './compress.js';
import { optimizePdf } from './pdf-compress.js';
import { isPdfFile, attachmentContentType } from './attachment-types.js';
import { toBase64 } from './utils.js';
import { MAX_TOTAL_SIZE_MB, MAX_TOTAL_SIZE_BYTES } from './limits.js';
import { getSourceSignature, registerSourceSignature } from './attachment-identity.js';

export async function prepareSendAttachments(files, options = {}) {
  const maxTotalBytes = options.maxTotalBytes ?? MAX_TOTAL_SIZE_BYTES;
  const payload = await compressAttachments(files);

  if (getTotalAttachmentBytes(payload) <= maxTotalBytes) {
    return { payload, replacements: [] };
  }

  const pdfEntries = files
    .map((file, index) => ({ file, index }))
    .filter(({ file }) => isPdfFile(file));
  if (pdfEntries.length === 0) {
    return { payload, replacements: [] };
  }

  const nonPdfBytes = getTotalAttachmentBytes(
    payload.filter((_, index) => !isPdfFile(files[index]))
  );
  if (nonPdfBytes >= maxTotalBytes) {
    return { payload, replacements: [] };
  }

  const current = payload.slice();
  const replacements = [];
  let notified = false;
  const ordered = pdfEntries
    .slice()
    .sort(
      (a, b) =>
        getTotalAttachmentBytes([current[b.index]]) - getTotalAttachmentBytes([current[a.index]])
    );

  for (const { file, index } of ordered) {
    const total = getTotalAttachmentBytes(current);
    if (total <= maxTotalBytes) break;

    if (!notified) {
      notified = true;
      options.onOptimizingPdf?.();
    }

    const excess = total - maxTotalBytes;
    const currentBytes = getTotalAttachmentBytes([current[index]]);
    // O total em base64 arredonda até 2 bytes para cima; a folga evita estourar o limite no alvo.
    const targetBytes = Math.max(1, currentBytes - excess - 2);
    const optimized = await optimizePdf(file, { maxBytes: targetBytes });
    if (optimized === file) continue;

    // Mantém a identidade do PDF original para a detecção de duplicados após o envio.
    registerSourceSignature(optimized, getSourceSignature(file));

    const content = await toBase64(optimized);
    current[index] = {
      filename: optimized.name,
      content,
      encoding: 'base64',
      contentType: attachmentContentType(optimized),
    };
    replacements.push({ original: file, optimized });
  }

  if (getTotalAttachmentBytes(current) > maxTotalBytes) {
    const names = pdfEntries.map(({ file }) => file.name).join(', ');
    const error = new Error(
      `Não foi possível reduzir os PDFs para caber no limite total de ${MAX_TOTAL_SIZE_MB} MB. Remova ou reduza: ${names}.`
    );
    error.name = 'PdfBudgetError';
    throw error;
  }

  return { payload: current, replacements };
}
