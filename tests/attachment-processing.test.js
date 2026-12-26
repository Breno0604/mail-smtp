import { describe, it, expect, beforeEach, vi } from 'vitest';

const { compressImageFileMock, optimizePdfMock } = vi.hoisted(() => ({
  compressImageFileMock: vi.fn(),
  optimizePdfMock: vi.fn(),
}));

vi.mock('../scripts/compress.js', () => ({
  compressImageFile: compressImageFileMock,
}));

vi.mock('../scripts/pdf-compress.js', () => ({
  optimizePdf: optimizePdfMock,
}));

import { state } from '../scripts/state.js';
import {
  enqueueAttachmentProcessing,
  waitForAttachmentProcessing,
} from '../scripts/attachment-processing.js';
import { getSourceSignature } from '../scripts/attachment-identity.js';
import { MAX_TOTAL_SIZE_BYTES } from '../scripts/limits.js';

const MB = 1024 * 1024;

const makeImage = (name, size, lastModified = 1000) => ({
  name,
  type: 'image/jpeg',
  size,
  lastModified,
});

const makePdf = (name, size, lastModified = 1000) => ({
  name,
  type: 'application/pdf',
  size,
  lastModified,
});

const derived = (file, size, name) => ({
  name: name || file.name,
  type: file.type,
  size,
  lastModified: file.lastModified,
});

describe('attachment-processing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.attachments = [];
  });

  it('compacta imagem grande na fila e preserva a identidade do arquivo original', async () => {
    const original = makeImage('foto.jpg', 2 * MB, 12345);
    const compressed = derived(original, 400 * 1024, 'foto_red.jpg');
    compressImageFileMock.mockResolvedValueOnce(compressed);
    state.attachments = [original];

    const job = enqueueAttachmentProcessing();
    expect(state.attachments[0]).toBe(original);
    expect(await job).toBe(true);
    expect(state.attachments[0]).toBe(compressed);
    expect(getSourceSignature(compressed)).toMatchObject({
      name: 'foto.jpg',
      size: 2 * MB,
      lastModified: 12345,
    });
  });

  it('não compacta imagens pequenas nem PDFs quando o total cabe', async () => {
    const small = makeImage('pequena.jpg', 100 * 1024);
    const pdf = makePdf('doc.pdf', 500 * 1024);
    state.attachments = [small, pdf];

    expect(await enqueueAttachmentProcessing()).toBe(false);
    expect(compressImageFileMock).not.toHaveBeenCalled();
    expect(optimizePdfMock).not.toHaveBeenCalled();
    expect(state.attachments).toEqual([small, pdf]);
  });

  it('reduz imagens em lote para caber no total de 4 MB', async () => {
    const images = Array.from({ length: 5 }, (_, i) =>
      makeImage(`foto-${i}.jpg`, Math.floor(1.5 * MB))
    );
    compressImageFileMock.mockImplementation(async (file, options = {}) => {
      if (!options.maxBytes) return derived(file, 1 * MB, `foto-${file.name[5]}_red.jpg`);
      return derived(file, Math.min(options.maxBytes, file.size), file.name);
    });
    state.attachments = images.slice();

    const job = enqueueAttachmentProcessing();
    expect(await job).toBe(true);
    expect(compressImageFileMock).toHaveBeenCalledTimes(10);
    const total = state.attachments.reduce((sum, file) => sum + file.size, 0);
    expect(total).toBeLessThanOrEqual(MAX_TOTAL_SIZE_BYTES);
    expect(optimizePdfMock).not.toHaveBeenCalled();
    const secondPassTargets = compressImageFileMock.mock.calls
      .filter(([, options]) => options?.maxBytes)
      .map(([, options]) => options.maxBytes);
    expect(secondPassTargets).toHaveLength(5);
    expect(secondPassTargets.every(target => target < 1 * MB)).toBe(true);
  });

  it('tenta reduzir PDFs apenas depois das imagens e só se ainda passar do total', async () => {
    const image = makeImage('foto.jpg', 2 * MB);
    const pdf = makePdf('doc.pdf', 3.5 * MB);
    compressImageFileMock.mockImplementation(async (file, options = {}) => {
      if (!options.maxBytes) return derived(file, 1 * MB, 'foto_red.jpg');
      return derived(file, options.maxBytes, 'foto_red.jpg');
    });
    optimizePdfMock.mockImplementation(async file => derived(file, 100));
    state.attachments = [image, pdf];

    expect(await enqueueAttachmentProcessing()).toBe(true);
    const total = state.attachments.reduce((sum, file) => sum + file.size, 0);
    expect(total).toBeLessThanOrEqual(MAX_TOTAL_SIZE_BYTES);
    expect(compressImageFileMock).toHaveBeenCalledTimes(2);
    expect(optimizePdfMock).not.toHaveBeenCalled();
    expect(getSourceSignature(state.attachments[0]).name).toBe('foto.jpg');
  });

  it('otimiza o maior PDF quando não há imagem que resolva o excesso', async () => {
    const pdfA = makePdf('a.pdf', 3 * MB);
    const pdfB = makePdf('b.pdf', 3 * MB);
    optimizePdfMock.mockImplementation(async (file, { maxBytes }) =>
      derived(file, Math.min(file.size, maxBytes), file.name)
    );
    state.attachments = [pdfA, pdfB];

    expect(await enqueueAttachmentProcessing()).toBe(true);
    expect(optimizePdfMock).toHaveBeenCalledTimes(1);
    const total = state.attachments.reduce((sum, file) => sum + file.size, 0);
    expect(total).toBeLessThanOrEqual(MAX_TOTAL_SIZE_BYTES);
    expect(state.attachments[0].size).toBeLessThan(pdfA.size);
    expect(getSourceSignature(state.attachments[0])).toMatchObject({ name: 'a.pdf', size: 3 * MB });
  });

  it('descarta a otimização de PDF se o conjunto já couber antes de aplicar', async () => {
    const pdfA = makePdf('a.pdf', 3 * MB);
    const pdfB = makePdf('b.pdf', 3 * MB);
    let resolveOptimization;
    optimizePdfMock.mockReturnValueOnce(
      new Promise(resolve => {
        resolveOptimization = resolve;
      })
    );
    state.attachments = [pdfA, pdfB];

    const job = enqueueAttachmentProcessing();
    await vi.waitFor(() => expect(optimizePdfMock).toHaveBeenCalledOnce());
    state.attachments = [pdfA];
    resolveOptimization(derived(pdfA, 1 * MB, 'a.pdf'));
    await job;

    expect(state.attachments).toEqual([pdfA]);
  });

  it('mantém o original quando a compactação falha e não deixa a fila travar', async () => {
    const broken = makeImage('quebrada.jpg', 2 * MB);
    const ok = makeImage('ok.jpg', 2 * MB);
    compressImageFileMock.mockRejectedValueOnce(new Error('falhou'));
    compressImageFileMock.mockResolvedValueOnce(derived(ok, 300 * 1024, 'ok_red.jpg'));
    state.attachments = [broken, ok];

    expect(await enqueueAttachmentProcessing()).toBe(true);
    expect(state.attachments[0]).toBe(broken);
    expect(state.attachments[1].size).toBe(300 * 1024);
    expect(await enqueueAttachmentProcessing()).toBe(false);
    expect(compressImageFileMock).toHaveBeenCalledTimes(2);
  });

  it('waitForAttachmentProcessing aguarda toda a fila', async () => {
    let resolveFirst;
    compressImageFileMock.mockReturnValueOnce(
      new Promise(resolve => {
        resolveFirst = resolve;
      })
    );
    const first = makeImage('first.jpg', 2 * MB);
    state.attachments = [first];
    enqueueAttachmentProcessing();
    const waiting = waitForAttachmentProcessing();
    expect(state.attachments[0]).toBe(first);
    resolveFirst(derived(first, 200 * 1024, 'first_red.jpg'));
    await waiting;
    expect(state.attachments[0].size).toBe(200 * 1024);
  });
});
