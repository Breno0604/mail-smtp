const DEFAULT_THUMBNAIL_WIDTH = 360;
const DEFAULT_VIEWER_MAX_WIDTH = 1400;
const MAX_VIEWER_SCALE = 3;
// Limite conservador de canvas para celulares (pixels e maior lado).
const MAX_CANVAS_PIXELS = 12_000_000;
const MAX_CANVAS_DIMENSION = 8192;

let pdfjsPromise = null;
const thumbnailCache = new WeakMap();
const containerOwners = new WeakMap();

function fitCanvasScale(baseViewport, desiredScale) {
  const width = Math.max(1, baseViewport.width);
  const height = Math.max(1, baseViewport.height);
  const maxBySide = MAX_CANVAS_DIMENSION / Math.max(width, height);
  const maxByArea = Math.sqrt(MAX_CANVAS_PIXELS / (width * height));
  return Math.min(desiredScale, maxBySide, maxByArea);
}

async function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('./vendor/pdfjs/pdf.min.mjs')
      .then(pdfjs => {
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          './vendor/pdfjs/pdf.worker.min.mjs',
          import.meta.url
        ).href;
        return pdfjs;
      })
      .catch(err => {
        pdfjsPromise = null;
        throw err;
      });
  }
  return pdfjsPromise;
}

async function readFileBytes(file) {
  if (typeof file.arrayBuffer === 'function') {
    return new Uint8Array(await file.arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = () => reject(reader.error || new Error('Não foi possível ler o arquivo.'));
    reader.readAsArrayBuffer(file);
  });
}

function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(width));
  canvas.height = Math.max(1, Math.floor(height));
  return canvas;
}

function requireContext(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Não foi possível processar o PDF.');
  return ctx;
}

function canvasToJpegBlob(canvas, quality, fileName) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => {
        if (blob) resolve(blob);
        else reject(new Error(`Não foi possível processar o PDF "${fileName}".`));
      },
      'image/jpeg',
      quality
    );
  });
}

async function destroyLoadingTask(loadingTask) {
  if (!loadingTask) return;
  try {
    await loadingTask.destroy();
  } catch {
    // destruição é limpeza: não deve mascarar o resultado principal
  }
}

async function openPdfDocument(file) {
  const pdfjs = await loadPdfJs();
  const bytes = await readFileBytes(file);
  const loadingTask = pdfjs.getDocument({ data: bytes });
  try {
    const pdf = await loadingTask.promise;
    return { loadingTask, pdf };
  } catch (err) {
    await destroyLoadingTask(loadingTask);
    throw err;
  }
}

async function createThumbnail(file, maxWidth) {
  let loadingTask = null;
  try {
    const opened = await openPdfDocument(file);
    loadingTask = opened.loadingTask;
    const page = await opened.pdf.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const scale = fitCanvasScale(base, maxWidth / base.width);
    const viewport = page.getViewport({ scale });
    const canvas = createCanvas(viewport.width, viewport.height);
    const ctx = requireContext(canvas);
    await page.render({ canvasContext: ctx, viewport }).promise;
    return canvas.toDataURL('image/jpeg', 0.8);
  } finally {
    await destroyLoadingTask(loadingTask);
  }
}

export function renderPdfThumbnail(file, { maxWidth = DEFAULT_THUMBNAIL_WIDTH } = {}) {
  const cached = thumbnailCache.get(file);
  if (cached) return cached;

  const promise = createThumbnail(file, maxWidth).catch(err => {
    if (thumbnailCache.get(file) === promise) thumbnailCache.delete(file);
    throw err;
  });
  thumbnailCache.set(file, promise);
  return promise;
}

export function openPdfViewer(file, container, { maxWidth = DEFAULT_VIEWER_MAX_WIDTH } = {}) {
  const containerToken = Symbol('pdfViewer');
  if (container) {
    containerOwners.set(container, containerToken);
    container.textContent = '';
  }
  const clearOwnedContainer = () => {
    if (container && containerOwners.get(container) === containerToken) {
      container.textContent = '';
    }
  };

  let cancelled = false;
  let loadingTask = null;
  let activeRenderTask = null;
  let closePromise = null;
  let resolveReady;
  let rejectReady;
  const ready = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });

  const close = () => {
    if (closePromise) return closePromise;
    cancelled = true;
    closePromise = (async () => {
      if (activeRenderTask) {
        try {
          activeRenderTask.cancel();
        } catch {
          // tarefa já finalizada
        }
      }
      const task = loadingTask;
      loadingTask = null;
      await destroyLoadingTask(task);
      clearOwnedContainer();
    })();
    return closePromise;
  };

  const finishCancelled = async () => {
    const task = loadingTask;
    loadingTask = null;
    await destroyLoadingTask(task);
    clearOwnedContainer();
    resolveReady();
  };

  (async () => {
    try {
      const pdfjs = await loadPdfJs();
      if (cancelled) return finishCancelled();
      const bytes = await readFileBytes(file);
      if (cancelled) return finishCancelled();

      loadingTask = pdfjs.getDocument({ data: bytes });
      let pdf;
      try {
        pdf = await loadingTask.promise;
      } catch (err) {
        if (cancelled) return finishCancelled();
        throw err;
      }
      if (cancelled) return finishCancelled();

      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        if (cancelled) return finishCancelled();
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return finishCancelled();
        const base = page.getViewport({ scale: 1 });
        const scale = fitCanvasScale(base, Math.min(MAX_VIEWER_SCALE, maxWidth / base.width));
        const viewport = page.getViewport({ scale });
        const canvas = createCanvas(viewport.width, viewport.height);
        canvas.className = 'pdf-page-canvas';
        const ctx = requireContext(canvas);
        if (container) container.appendChild(canvas);

        activeRenderTask = page.render({ canvasContext: ctx, viewport });
        try {
          await activeRenderTask.promise;
        } catch (err) {
          if (cancelled || err?.name === 'RenderingCancelledException') {
            return finishCancelled();
          }
          throw err;
        } finally {
          activeRenderTask = null;
        }
      }

      if (cancelled) return finishCancelled();
      resolveReady();
    } catch (err) {
      if (cancelled) {
        await finishCancelled();
        return;
      }
      const task = loadingTask;
      loadingTask = null;
      await destroyLoadingTask(task);
      rejectReady(err);
    }
  })();

  return { ready, close };
}

export async function rasterizePdfPages(file, { maxWidth, quality } = {}) {
  let loadingTask = null;
  try {
    const opened = await openPdfDocument(file);
    loadingTask = opened.loadingTask;
    const pdf = opened.pdf;
    const pages = [];

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const scale = fitCanvasScale(base, maxWidth / base.width);
      const viewport = page.getViewport({ scale });
      const canvas = createCanvas(viewport.width, viewport.height);
      const ctx = requireContext(canvas);
      await page.render({ canvasContext: ctx, viewport }).promise;
      const blob = await canvasToJpegBlob(canvas, quality, file.name);
      pages.push({
        bytes: new Uint8Array(await blob.arrayBuffer()),
        width: canvas.width,
        height: canvas.height,
      });
    }

    return pages;
  } finally {
    await destroyLoadingTask(loadingTask);
  }
}
