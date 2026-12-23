import { MAX_SIZE, SKIP_SIZE, MAX_IMAGE_DIMENSION, toBase64, loadImage } from './utils.js';
import { attachmentContentType } from './attachment-types.js';

const JPEG_QUALITIES = [0.85, 0.8, 0.75, 0.7];
const FALLBACK_QUALITY = 0.75;
const MAX_DIMENSION_REDUCTIONS = 10;
const compressionCache = new WeakMap();

/**
 * Reduz uma imagem grande (redimensiona/JPEG ou PNG) e devolve um File pronto
 * para armazenamento/envio. Pequenas e não-imagens passam intactas.
 */
export async function compressImageFile(file) {
  if (file.size <= SKIP_SIZE || !file.type.startsWith('image/')) return file;
  if (compressionCache.has(file)) return compressionCache.get(file);

  const promise = compressImage(file).catch(err => {
    compressionCache.delete(file);
    throw err;
  });
  compressionCache.set(file, promise);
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

async function compressImage(file) {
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
    return compressPng(file, img, canvas, ctx);
  }
  return compressJpeg(file, img, canvas, ctx);
}

function fitWithinMaxDimension(width, height) {
  const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(width, height));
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
  const basename = dot > -1 ? file.name.slice(0, dot) : file.name;
  const type = extension === 'png' ? 'image/png' : 'image/jpeg';
  return new File([blob], `${basename}_red.${extension}`, { type });
}

async function compressJpeg(file, img, canvas, ctx) {
  const size = fitWithinMaxDimension(img.naturalWidth, img.naturalHeight);
  let { width, height } = size;
  canvas.width = width;
  canvas.height = height;
  renderOnCanvas(ctx, img, width, height);

  for (const quality of JPEG_QUALITIES) {
    const blob = await encodeCanvas(canvas, 'image/jpeg', quality, file.name);
    if (blob.size <= MAX_SIZE) return makeCompressedFile(blob, file, 'jpg');
  }

  for (let i = 0; i < MAX_DIMENSION_REDUCTIONS; i++) {
    ({ width, height } = nextSmallerSize(img, width));
    canvas.width = width;
    canvas.height = height;
    renderOnCanvas(ctx, img, width, height);
    const blob = await encodeCanvas(canvas, 'image/jpeg', FALLBACK_QUALITY, file.name);
    if (blob.size <= MAX_SIZE) return makeCompressedFile(blob, file, 'jpg');
  }

  throw new Error(`Não foi possível comprimir "${file.name}" para o limite de ${MAX_SIZE} bytes.`);
}

async function compressPng(file, img, canvas, ctx) {
  let { width, height } = fitWithinMaxDimension(img.naturalWidth, img.naturalHeight);

  for (let attempt = 0; attempt <= MAX_DIMENSION_REDUCTIONS; attempt++) {
    canvas.width = width;
    canvas.height = height;
    renderOnCanvas(ctx, img, width, height);
    const blob = await encodeCanvas(canvas, 'image/png', undefined, file.name);
    if (blob.size <= MAX_SIZE) return makeCompressedFile(blob, file, 'png');
    if (attempt < MAX_DIMENSION_REDUCTIONS) {
      ({ width, height } = nextSmallerSize(img, width));
    }
  }

  canvas.width = width;
  canvas.height = height;
  renderOnCanvas(ctx, img, width, height, '#ffffff');
  const jpegBlob = await encodeCanvas(canvas, 'image/jpeg', FALLBACK_QUALITY, file.name);
  if (jpegBlob.size <= MAX_SIZE) return makeCompressedFile(jpegBlob, file, 'jpg');

  throw new Error(`Não foi possível comprimir "${file.name}" para o limite de ${MAX_SIZE} bytes.`);
}
