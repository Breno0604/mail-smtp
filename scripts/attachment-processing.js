// scripts/attachment-processing.js
// Fila silenciosa de preparo dos anexos: compacta imagens ao escolher, reduz
// imagens em lote e PDFs quando o conjunto passa do limite total e nunca
// interrompe a interação do usuário (processa um arquivo por vez, cedendo a thread).
import { state } from './state.js';
import { compressImageFile } from './compress.js';
import { optimizePdf } from './pdf-compress.js';
import { isImageFile, isPdfFile } from './attachment-types.js';
import { SKIP_SIZE } from './utils.js';
import { getSourceSignature, registerSourceSignature } from './attachment-identity.js';
import { MAX_TOTAL_SIZE_BYTES, getAttachmentsTotalBytes } from './limits.js';

const MIN_REDUCED_IMAGE_BYTES = 64 * 1024;

let processingChain = Promise.resolve();
let pendingCount = 0;
const failedImages = new WeakSet();

function yieldToMain() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

async function compressSelectedImages() {
  let changed = false;
  const snapshot = state.attachments.slice();
  for (const file of snapshot) {
    if (!isImageFile(file) || file.size <= SKIP_SIZE || failedImages.has(file)) continue;
    let compressed;
    try {
      compressed = await compressImageFile(file);
    } catch {
      failedImages.add(file);
      continue;
    }
    if (compressed && compressed !== file) {
      const index = state.attachments.indexOf(file);
      if (index !== -1) {
        registerSourceSignature(compressed, getSourceSignature(file));
        state.attachments[index] = compressed;
        changed = true;
      }
    }
    await yieldToMain();
  }
  return changed;
}

async function reduceImagesForTotal() {
  let changed = false;
  const total = getAttachmentsTotalBytes(state.attachments);
  if (total <= MAX_TOTAL_SIZE_BYTES) return false;

  const images = state.attachments.filter(file => isImageFile(file) && !failedImages.has(file));
  if (images.length === 0) return false;

  const imagesTotal = getAttachmentsTotalBytes(images);
  const otherBytes = total - imagesTotal;
  const budget = MAX_TOTAL_SIZE_BYTES - otherBytes;
  if (budget <= 0 || imagesTotal === 0) return false;

  const scale = Math.min(1, budget / imagesTotal);
  const ordered = images.slice().sort((a, b) => b.size - a.size);
  for (const file of ordered) {
    if (!state.attachments.includes(file)) continue;
    if (getAttachmentsTotalBytes(state.attachments) <= MAX_TOTAL_SIZE_BYTES) break;
    const target = Math.max(MIN_REDUCED_IMAGE_BYTES, Math.floor(file.size * scale));
    if (target >= file.size) continue;

    let reduced;
    try {
      reduced = await compressImageFile(file, { maxBytes: target, skipSmall: false });
    } catch {
      failedImages.add(file);
      continue;
    }
    if (reduced && reduced !== file && reduced.size < file.size) {
      const index = state.attachments.indexOf(file);
      if (index !== -1 && getAttachmentsTotalBytes(state.attachments) > MAX_TOTAL_SIZE_BYTES) {
        registerSourceSignature(reduced, getSourceSignature(file));
        state.attachments[index] = reduced;
        changed = true;
      }
    }
    await yieldToMain();
  }
  return changed;
}

async function reducePdfsForTotal() {
  let changed = false;
  const pdfs = state.attachments
    .filter(file => isPdfFile(file))
    .slice()
    .sort((a, b) => b.size - a.size);

  for (const file of pdfs) {
    if (!state.attachments.includes(file)) continue;
    const total = getAttachmentsTotalBytes(state.attachments);
    if (total <= MAX_TOTAL_SIZE_BYTES) break;
    const excess = total - MAX_TOTAL_SIZE_BYTES;
    const targetBytes = Math.max(1, file.size - excess - 2);

    let optimized;
    try {
      optimized = await optimizePdf(file, { maxBytes: targetBytes });
    } catch {
      continue;
    }
    if (optimized && optimized !== file && optimized.size < file.size) {
      const index = state.attachments.indexOf(file);
      if (index !== -1 && getAttachmentsTotalBytes(state.attachments) > MAX_TOTAL_SIZE_BYTES) {
        registerSourceSignature(optimized, getSourceSignature(file));
        state.attachments[index] = optimized;
        changed = true;
      }
    }
    await yieldToMain();
  }
  return changed;
}

async function processAttachments() {
  let changed = await compressSelectedImages();
  if (getAttachmentsTotalBytes(state.attachments) > MAX_TOTAL_SIZE_BYTES) {
    if (await reduceImagesForTotal()) changed = true;
    if (await reducePdfsForTotal()) changed = true;
  }
  return changed;
}

export function enqueueAttachmentProcessing() {
  pendingCount += 1;
  const job = processingChain
    .then(() => processAttachments())
    .catch(err => {
      console.warn('[attachments] Falha ao preparar anexos:', err);
      return false;
    })
    .finally(() => {
      pendingCount -= 1;
    });
  processingChain = job.then(() => undefined);
  return job;
}

export async function waitForAttachmentProcessing() {
  while (pendingCount > 0) {
    await processingChain;
  }
}
