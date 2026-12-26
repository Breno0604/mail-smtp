import { MAX_SIZE, SKIP_SIZE, MAX_IMAGE_DIMENSION, toBase64, loadImage } from './utils.js';
import { attachmentContentType } from './attachment-types.js';

const JPEG_QUALITIES = [0.85, 0.8, 0.75, 0.7];
const FALLBACK_QUALITY = 0.75;
const MAX_DIMENSION_REDUCTIONS = 10;
// Cache por arquivo e por alvo (bytes/dimensão) para reaproveitar a compactação
// padrão e as reduções extras de total.
const compressionCache = new WeakMap();

/**
 * Reduz uma imagem grande (redimensiona/JPEG ou PNG) e devolve um File pronto
 * para armazenamento/envio. Pequenas e não-imagens passam intactas.
 */
export async function compressImageFile(file, options = {}) {
  if (!file || typeof file.type !== 'string' || !file.type.startsWith('image/')) return file;
  const { maxBytes = MAX_SIZE, maxDimension = MAX_IMAGE_DIMENSION, skipSmall = true } = options;
  if (skipSmall && file.size <= SKIP_SIZE) return file;

  const cacheKey = `${maxBytes}:${maxDimension}:${skipSmall ? 1 : 0}`;
  let byKey = compressionCache.get(file);
  if (!byKey) {
    byKey = new Map();
    compressionCache.set(file, byKey);
  }
  if (byKey.has(cacheKey)) return byKey.get(cacheKey);

  const promise = compressImage(file, { maxBytes, maxDimension }).catch(err => {
    const current = compressionCache.get(file);
    if (current?.get(cacheKey) === promise) current.delete(cacheKey);
    throw err;
  });
  byKey.set(cacheKey, promise);
  return promise;
}

export async function compressAttachments(files) {
  const attachments = [];

  for (const file of files) {
    const compressed = await compressImageFile(file);
    attachments.push({
      filename: compressed.name,
      content: await toBase64(compressed),
      encoding: 'base64',
      contentType: attachmentContentType(compressed),
    });
  }

  return attachments;
}

export function getTotalAttachmentBytes(attachments) {
  const base64Chars = attachments.reduce(
    (total, attachment) => total + (attachment.content?.length || 0),
    0
  );
  return Math.ceil((base64Chars * 3) / 4);
}

async function compressImage(file, options) {
  let img;
  try {
    img = await loadImage(file);
  } catch {
    throw new Error(`Não foi possível ler "${file.name}".`);
  }
  if (!img.naturalWidth || !img.naturalHeight) {
    throw new Error(`Não foi possível ler "${file.name}".`);
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(`Não foi possível processar "${file.name}".`);

  if (file.type === 'image/png') {
    return compressPng(file, img, canvas, ctx, options);
  }
  return compressJpeg(file, img, canvas, ctx, options);
}

function fitWithinMaxDimension(width, height, maxDimension) {
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function nextSmallerSize(img, width) {
  const nextWidth = Math.max(1, Math.round(width * 0.8));
  return {
    width: nextWidth,
    height: Math.max(1, Math.round((nextWidth * img.naturalHeight) / img.naturalWidth)),
  };
}

function renderOnCanvas(ctx, img, width, height, background) {
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(img, 0, 0, width, height);
}

function encodeCanvas(canvas, type, quality, fileName) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => {
        if (blob) resolve(blob);
        else reject(new Error(`Não foi possível codificar "${fileName}".`));
      },
      type,
      quality
    );
  });
}

function makeCompressedFile(blob, file, extension) {
  const dot = file.name.lastIndexOf('.');
  const rawBasename = dot > -1 ? file.name.slice(0, dot) : file.name;
  const basename = rawBasename.replace(/_red$/, '');
  const type = extension === 'png' ? 'image/png' : 'image/jpeg';
  const lastModified = Number.isFinite(file.lastModified) ? file.lastModified : undefined;
  const options = lastModified === undefined ? { type } : { type, lastModified };
  return new File([blob], `${basename}_red.${extension}`, options);
}

async function compressJpeg(file, img, canvas, ctx, { maxBytes, maxDimension }) {
  const size = fitWithinMaxDimension(img.naturalWidth, img.naturalHeight, maxDimension);
  let { width, height } = size;
  canvas.width = width;
  canvas.height = height;
  renderOnCanvas(ctx, img, width, height);

  for (const quality of JPEG_QUALITIES) {
    const blob = await encodeCanvas(canvas, 'image/jpeg', quality, file.name);
    if (blob.size <= maxBytes) return makeCompressedFile(blob, file, 'jpg');
  }

  for (let i = 0; i < MAX_DIMENSION_REDUCTIONS; i++) {
    ({ width, height } = nextSmallerSize(img, width));
    canvas.width = width;
    canvas.height = height;
    renderOnCanvas(ctx, img, width, height);
    const blob = await encodeCanvas(canvas, 'image/jpeg', FALLBACK_QUALITY, file.name);
    if (blob.size <= maxBytes) return makeCompressedFile(blob, file, 'jpg');
  }

  throw new Error(`Não foi possível comprimir "${file.name}" para o limite de ${maxBytes} bytes.`);
}

async function compressPng(file, img, canvas, ctx, { maxBytes, maxDimension }) {
  let { width, height } = fitWithinMaxDimension(img.naturalWidth, img.naturalHeight, maxDimension);

  for (let attempt = 0; attempt <= MAX_DIMENSION_REDUCTIONS; attempt++) {
    canvas.width = width;
    canvas.height = height;
    renderOnCanvas(ctx, img, width, height);
    const blob = await encodeCanvas(canvas, 'image/png', undefined, file.name);
    if (blob.size <= maxBytes) return makeCompressedFile(blob, file, 'png');
    if (attempt < MAX_DIMENSION_REDUCTIONS) {
      ({ width, height } = nextSmallerSize(img, width));
    }
  }

  canvas.width = width;
  canvas.height = height;
  renderOnCanvas(ctx, img, width, height, '#ffffff');
  const jpegBlob = await encodeCanvas(canvas, 'image/jpeg', FALLBACK_QUALITY, file.name);
  if (jpegBlob.size <= maxBytes) return makeCompressedFile(jpegBlob, file, 'jpg');

  throw new Error(`Não foi possível comprimir "${file.name}" para o limite de ${maxBytes} bytes.`);
}
