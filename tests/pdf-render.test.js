import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { getDocumentMock, workerOptions } = vi.hoisted(() => ({
  getDocumentMock: vi.fn(),
  workerOptions: { workerSrc: '' },
}));

vi.mock('../scripts/vendor/pdfjs/pdf.min.mjs', () => ({
  GlobalWorkerOptions: workerOptions,
  getDocument: getDocumentMock,
}));

import { renderPdfThumbnail, openPdfViewer, rasterizePdfPages } from '../scripts/pdf-render.js';

function makeFile(name = 'doc.pdf') {
  return new File([new Uint8Array([1, 2, 3])], name, { type: 'application/pdf' });
}

function makePage(renderImpl) {
  return {
    getViewport: vi.fn(({ scale }) => ({ width: 600 * scale, height: 800 * scale })),
    render: vi.fn(
      renderImpl ||
        (() => ({
          promise: Promise.resolve(),
          cancel: vi.fn(),
        }))
    ),
  };
}

function makePdf({ pages = 1, page = makePage(), destroy = vi.fn(async () => {}) } = {}) {
  const loadingTask = {
    promise: Promise.resolve({
      numPages: pages,
      getPage: vi.fn(async () => page),
    }),
    destroy,
  };
  getDocumentMock.mockReturnValueOnce(loadingTask);
  return { loadingTask, page };
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('pdf-render', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    workerOptions.workerSrc = '';
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/jpeg;base64,thumb'
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (cb, type, quality) {
        cb(new Blob([new Uint8Array([9, 8, 7])], { type }));
      }
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gera miniatura da primeira página, configura worker local e destrói a tarefa', async () => {
    const { loadingTask, page } = makePdf();
    const file = makeFile();

    const result = await renderPdfThumbnail(file);

    expect(result).toBe('data:image/jpeg;base64,thumb');
    expect(workerOptions.workerSrc.endsWith('/scripts/vendor/pdfjs/pdf.worker.min.mjs')).toBe(true);
    expect(getDocumentMock).toHaveBeenCalledWith({ data: expect.any(Uint8Array) });
    expect(page.getViewport).toHaveBeenCalledWith({ scale: 1 });
    expect(page.render).toHaveBeenCalledOnce();
    expect(loadingTask.destroy).toHaveBeenCalledOnce();
  });

  it('cacheia miniatura por arquivo e limpa cache em rejeição', async () => {
    const file = makeFile('cache.pdf');
    const first = makePdf();
    const a = renderPdfThumbnail(file);
    const b = renderPdfThumbnail(file);
    await expect(Promise.all([a, b])).resolves.toEqual([
      'data:image/jpeg;base64,thumb',
      'data:image/jpeg;base64,thumb',
    ]);
    expect(getDocumentMock).toHaveBeenCalledTimes(1);
    expect(first.loadingTask.destroy).toHaveBeenCalledOnce();

    const failingFile = makeFile('falha.pdf');
    const failing = {
      promise: Promise.reject(new Error('corrompido')),
      destroy: vi.fn(async () => {}),
    };
    getDocumentMock.mockReturnValueOnce(failing);
    await expect(renderPdfThumbnail(failingFile)).rejects.toThrow('corrompido');
    expect(failing.destroy).toHaveBeenCalledOnce();

    makePdf();
    await expect(renderPdfThumbnail(failingFile)).resolves.toBe('data:image/jpeg;base64,thumb');
    expect(getDocumentMock).toHaveBeenCalledTimes(3);
  });

  it('abre o visualizador com todas as páginas e fecha limpando o container', async () => {
    const { loadingTask } = makePdf({ pages: 3 });
    const container = document.createElement('div');
    container.innerHTML = '<p>antigo</p>';

    const viewer = openPdfViewer(makeFile('tres.pdf'), container);
    await viewer.ready;

    const canvases = container.querySelectorAll('canvas.pdf-page-canvas');
    expect(canvases).toHaveLength(3);
    expect(container.querySelector('p')).toBeNull();

    await viewer.close();
    expect(loadingTask.destroy).toHaveBeenCalledOnce();
    expect(container.childElementCount).toBe(0);
    await expect(viewer.close()).resolves.toBeUndefined();
    expect(loadingTask.destroy).toHaveBeenCalledOnce();
  });

  it('não apaga as páginas do visualizador novo quando o fechamento do anterior termina depois', async () => {
    let finishDestroy;
    const destroyA = vi.fn(
      () =>
        new Promise(resolve => {
          finishDestroy = resolve;
        })
    );
    getDocumentMock.mockReturnValueOnce({
      promise: Promise.resolve({
        numPages: 1,
        getPage: vi.fn(async () => makePage()),
      }),
      destroy: destroyA,
    });
    makePdf({ pages: 1 });
    const container = document.createElement('div');

    const viewerA = openPdfViewer(makeFile('primeiro.pdf'), container);
    await viewerA.ready;
    const closingA = viewerA.close();

    const viewerB = openPdfViewer(makeFile('segundo.pdf'), container);
    await viewerB.ready;
    finishDestroy();
    await closingA;

    expect(container.querySelectorAll('canvas.pdf-page-canvas')).toHaveLength(1);
    expect(container.childElementCount).toBe(1);
  });

  it('reduz páginas mais largas que o limite do visualizador', async () => {
    const widePage = {
      getViewport: vi.fn(({ scale }) => ({ width: 3000 * scale, height: 2000 * scale })),
      render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
    };
    makePdf({ pages: 1, page: widePage });
    const container = document.createElement('div');

    const viewer = openPdfViewer(makeFile('larga.pdf'), container, { maxWidth: 1400 });
    await viewer.ready;

    const canvas = container.querySelector('canvas.pdf-page-canvas');
    expect(canvas.width).toBe(1400);
    expect(canvas.height).toBe(933);
  });

  it('limita o canvas do visualizador em páginas muito compridas', async () => {
    const tallPage = {
      getViewport: vi.fn(({ scale }) => ({ width: 600 * scale, height: 20000 * scale })),
      render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
    };
    makePdf({ pages: 1, page: tallPage });
    const container = document.createElement('div');

    const viewer = openPdfViewer(makeFile('comprida.pdf'), container);
    await viewer.ready;

    const canvas = container.querySelector('canvas.pdf-page-canvas');
    expect(canvas.height).toBe(8192);
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(12_000_000);
  });

  it('limita a miniatura de página muito comprida', async () => {
    const tallPage = {
      getViewport: vi.fn(({ scale }) => ({ width: 600 * scale, height: 100000 * scale })),
      render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
    };
    makePdf({ pages: 1, page: tallPage });

    await renderPdfThumbnail(makeFile('alta.pdf'));

    const { viewport } = tallPage.render.mock.calls[0][0];
    expect(viewport.height).toBe(8192);
    expect(viewport.width * viewport.height).toBeLessThanOrEqual(12_000_000);
  });

  it('limita o canvas da rasterização em páginas muito compridas', async () => {
    const tallPage = {
      getViewport: vi.fn(({ scale }) => ({ width: 600 * scale, height: 20000 * scale })),
      render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
    };
    makePdf({ pages: 1, page: tallPage });

    const pages = await rasterizePdfPages(makeFile('comprida.pdf'), {
      maxWidth: 1240,
      quality: 0.8,
    });

    expect(pages[0].height).toBe(8192);
    expect(pages[0].width * pages[0].height).toBeLessThanOrEqual(12_000_000);
  });

  it('cancela renderização em andamento ao fechar sem rejeitar ready', async () => {
    let rejectRender;
    const cancel = vi.fn(() => {
      rejectRender({ name: 'RenderingCancelledException' });
    });
    const page = makePage(() => ({
      promise: new Promise((_, reject) => {
        rejectRender = reject;
      }),
      cancel,
    }));
    const { loadingTask } = makePdf({ pages: 1, page });
    const container = document.createElement('div');

    const viewer = openPdfViewer(makeFile('longo.pdf'), container);
    await vi.waitFor(() => expect(page.render).toHaveBeenCalled());
    const closing = viewer.close();
    await closing;

    expect(cancel).toHaveBeenCalledOnce();
    await expect(viewer.ready).resolves.toBeUndefined();
    expect(loadingTask.destroy).toHaveBeenCalledOnce();
    expect(container.childElementCount).toBe(0);
  });

  it('rejeita ready quando o documento ou a página falham e destrói a tarefa', async () => {
    const failing = {
      promise: Promise.reject(new Error('protegido')),
      destroy: vi.fn(async () => {}),
    };
    getDocumentMock.mockReturnValueOnce(failing);
    const viewer = openPdfViewer(makeFile('protegido.pdf'), document.createElement('div'));
    await expect(viewer.ready).rejects.toThrow('protegido');
    expect(failing.destroy).toHaveBeenCalledOnce();

    const page = makePage(() => ({
      promise: Promise.reject(new Error('pagina ruim')),
      cancel: vi.fn(),
    }));
    const { loadingTask } = makePdf({ page });
    const viewer2 = openPdfViewer(makeFile('pagina.pdf'), document.createElement('div'));
    await expect(viewer2.ready).rejects.toThrow('pagina ruim');
    expect(loadingTask.destroy).toHaveBeenCalledOnce();
  });

  it('rasteriza páginas em JPEG com largura e qualidade pedidas', async () => {
    const { loadingTask } = makePdf({ pages: 2 });
    const qualityCalls = [];
    HTMLCanvasElement.prototype.toBlob = vi.fn(function (cb, type, quality) {
      qualityCalls.push({ type, quality });
      cb(new Blob([new Uint8Array([4, 5, 6])], { type }));
    });

    const pages = await rasterizePdfPages(makeFile('scan.pdf'), {
      maxWidth: 900,
      quality: 0.7,
    });

    expect(pages).toHaveLength(2);
    expect(pages[0].bytes).toEqual(new Uint8Array([4, 5, 6]));
    expect(pages[0].width).toBeGreaterThan(0);
    expect(pages[0].height).toBeGreaterThan(0);
    expect(qualityCalls.every(c => c.type === 'image/jpeg' && c.quality === 0.7)).toBe(true);
    expect(loadingTask.destroy).toHaveBeenCalledOnce();
  });

  it('rejeita rasterização com toBlob nulo e destrói a tarefa', async () => {
    const { loadingTask } = makePdf();
    HTMLCanvasElement.prototype.toBlob = vi.fn(function (cb) {
      cb(null);
    });
    await expect(
      rasterizePdfPages(makeFile('nulo.pdf'), { maxWidth: 800, quality: 0.5 })
    ).rejects.toThrow('nulo.pdf');
    expect(loadingTask.destroy).toHaveBeenCalledOnce();
  });
});
