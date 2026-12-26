import { rasterizePdfPages } from './pdf-render.js';

export const PDF_COMPRESSION_TIERS = [
  { maxWidth: 1240, quality: 0.8 },
  { maxWidth: 1240, quality: 0.6 },
  { maxWidth: 900, quality: 0.7 },
  { maxWidth: 800, quality: 0.5 },
];

const optimizationCache = new WeakMap();

function makeOptimizedFile(bytes, file) {
  const lastModified = Number.isFinite(file.lastModified) ? file.lastModified : undefined;
  const options =
    lastModified === undefined
      ? { type: 'application/pdf' }
      : { type: 'application/pdf', lastModified };
  return new File([bytes], file.name, options);
}

export async function buildPdfFromJpegs(pages) {
  const { PDFDocument } = await import('./vendor/pdf-lib/pdf-lib.esm.min.js');
  const pdfDoc = await PDFDocument.create();

  for (const page of pages) {
    const image = await pdfDoc.embedJpg(page.bytes);
    const pdfPage = pdfDoc.addPage([page.width, page.height]);
    pdfPage.drawImage(image, {
      x: 0,
      y: 0,
      width: page.width,
      height: page.height,
    });
  }

  return pdfDoc.save();
}

async function runOptimization(file, maxBytes, rasterize, buildPdf) {
  let best = null;

  for (const { maxWidth, quality } of PDF_COMPRESSION_TIERS) {
    const pages = await rasterize(file, { maxWidth, quality });
    const built = await buildPdf(pages);
    const bytes = built instanceof Uint8Array ? built : new Uint8Array(built);

    if (bytes.byteLength < file.size && (!best || bytes.byteLength < best.byteLength)) {
      best = bytes;
    }
    if (bytes.byteLength < file.size && bytes.byteLength <= maxBytes) {
      return makeOptimizedFile(bytes, file);
    }
  }

  if (best) return makeOptimizedFile(best, file);
  return file;
}

export function optimizePdf(
  file,
  { maxBytes, rasterize = rasterizePdfPages, buildPdf = buildPdfFromJpegs } = {}
) {
  let cacheByTarget = optimizationCache.get(file);
  if (!cacheByTarget) {
    cacheByTarget = new Map();
    optimizationCache.set(file, cacheByTarget);
  }
  if (cacheByTarget.has(maxBytes)) return cacheByTarget.get(maxBytes);

  const promise = runOptimization(file, maxBytes, rasterize, buildPdf).catch(err => {
    const current = optimizationCache.get(file);
    if (current?.get(maxBytes) === promise) current.delete(maxBytes);
    throw new Error(`Não foi possível processar o PDF "${file.name}".`, { cause: err });
  });
  cacheByTarget.set(maxBytes, promise);
  return promise;
}
