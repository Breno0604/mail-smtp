import { describe, it, expect, beforeEach, vi } from 'vitest';

const pdfLibMock = vi.hoisted(() => {
  const drawImage = vi.fn();
  const addPage = vi.fn(() => ({ drawImage }));
  const embedJpg = vi.fn(async () => ({ width: 0, height: 0 }));
  const save = vi.fn(async () => new Uint8Array([1, 2, 3]));
  const create = vi.fn(async () => ({ embedJpg, addPage, save }));
  return { create, embedJpg, addPage, drawImage, save };
});

vi.mock('../scripts/vendor/pdf-lib/pdf-lib.esm.min.js', () => ({
  PDFDocument: { create: pdfLibMock.create },
}));

import { PDF_COMPRESSION_TIERS, buildPdfFromJpegs, optimizePdf } from '../scripts/pdf-compress.js';

const makeFile = (name = 'doc.pdf', size = 10000) =>
  new File([new Uint8Array(size)], name, { type: 'application/pdf' });

const bytesOf = size => new Uint8Array(size);

describe('pdf-compress', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pdfLibMock.addPage.mockImplementation(() => ({ drawImage: pdfLibMock.drawImage }));
  });

  it('expõe a escada fixa de compressão', () => {
    expect(PDF_COMPRESSION_TIERS).toEqual([
      { maxWidth: 1240, quality: 0.8 },
      { maxWidth: 1240, quality: 0.6 },
      { maxWidth: 900, quality: 0.7 },
      { maxWidth: 800, quality: 0.5 },
    ]);
  });

  it('remonta um PDF com as páginas JPEG usando pdf-lib', async () => {
    const pages = [
      { bytes: bytesOf(10), width: 100, height: 200 },
      { bytes: bytesOf(11), width: 300, height: 400 },
    ];

    const result = await buildPdfFromJpegs(pages);

    expect(result).toEqual(new Uint8Array([1, 2, 3]));
    expect(pdfLibMock.create).toHaveBeenCalledOnce();
    expect(pdfLibMock.embedJpg).toHaveBeenCalledTimes(2);
    expect(pdfLibMock.embedJpg.mock.calls[0][0]).toEqual(pages[0].bytes);
    expect(pdfLibMock.addPage).toHaveBeenNthCalledWith(1, [100, 200]);
    expect(pdfLibMock.addPage).toHaveBeenNthCalledWith(2, [300, 400]);
    expect(pdfLibMock.drawImage).toHaveBeenCalledWith(expect.any(Object), {
      x: 0,
      y: 0,
      width: 100,
      height: 200,
    });
    expect(pdfLibMock.save).toHaveBeenCalledOnce();
  });

  it('percorre a escada e para no primeiro degrau que cabe no alvo', async () => {
    const file = makeFile('scan.pdf', 10000);
    const rasterize = vi.fn(async () => []);
    const sizes = [9000, 5000, 4000, 3000];
    const buildPdf = vi.fn(async () => bytesOf(sizes.shift()));

    const result = await optimizePdf(file, { maxBytes: 6000, rasterize, buildPdf });

    expect(result).not.toBe(file);
    expect(result.size).toBe(5000);
    expect(result.name).toBe('scan.pdf');
    expect(result.type).toBe('application/pdf');
    expect(rasterize).toHaveBeenCalledTimes(2);
    expect(rasterize).toHaveBeenNthCalledWith(1, file, { maxWidth: 1240, quality: 0.8 });
    expect(rasterize).toHaveBeenNthCalledWith(2, file, { maxWidth: 1240, quality: 0.6 });
  });

  it('devolve o original quando nenhum degrau reduz o arquivo', async () => {
    const file = makeFile('texto.pdf', 10000);
    const sizes = [10000, 11000, 12000, 13000];
    const result = await optimizePdf(file, {
      maxBytes: 5000,
      rasterize: vi.fn(async () => []),
      buildPdf: vi.fn(async () => bytesOf(sizes.shift())),
    });
    expect(result).toBe(file);
  });

  it('rejeita resultado maior que o original mesmo cabendo no alvo e tenta o próximo degrau', async () => {
    const file = makeFile('quase.pdf', 1000);
    const sizes = [1001, 900, 1200, 1300];
    const result = await optimizePdf(file, {
      maxBytes: 1001,
      rasterize: vi.fn(async () => []),
      buildPdf: vi.fn(async () => bytesOf(sizes.shift())),
    });
    expect(result).not.toBe(file);
    expect(result.size).toBe(900);
  });

  it('mantém o original quando todos os degraus cabem no alvo mas não são menores que ele', async () => {
    const file = makeFile('maior.pdf', 1000);
    const sizes = [1001, 1000, 1002, 1003];
    const result = await optimizePdf(file, {
      maxBytes: 1200,
      rasterize: vi.fn(async () => []),
      buildPdf: vi.fn(async () => bytesOf(sizes.shift())),
    });
    expect(result).toBe(file);
  });

  it('devolve o menor resultado menor que o original quando nenhum atinge o alvo', async () => {
    const file = makeFile('grande.pdf', 10000);
    const sizes = [9000, 7000, 8000, 8500];
    const result = await optimizePdf(file, {
      maxBytes: 1000,
      rasterize: vi.fn(async () => []),
      buildPdf: vi.fn(async () => bytesOf(sizes.shift())),
    });
    expect(result).not.toBe(file);
    expect(result.size).toBe(7000);
  });

  it('cacheia por arquivo e maxBytes e limpa cache em erro', async () => {
    const file = makeFile('cache.pdf', 10000);
    const rasterize = vi.fn(async () => []);
    const buildPdf = vi.fn(async () => bytesOf(5000));

    const first = await optimizePdf(file, { maxBytes: 6000, rasterize, buildPdf });
    const second = await optimizePdf(file, { maxBytes: 6000, rasterize, buildPdf });

    expect(second).toBe(first);
    expect(rasterize).toHaveBeenCalledTimes(1);
    expect(buildPdf).toHaveBeenCalledTimes(1);

    const errorFile = makeFile('erro.pdf', 10000);
    const brokenRasterize = vi.fn(async () => {
      throw new Error('falhou');
    });
    await expect(
      optimizePdf(errorFile, { maxBytes: 3000, rasterize: brokenRasterize })
    ).rejects.toThrow('Não foi possível processar o PDF "erro.pdf".');
    expect(brokenRasterize).toHaveBeenCalledTimes(1);

    brokenRasterize.mockResolvedValueOnce([]);
    await optimizePdf(errorFile, {
      maxBytes: 3000,
      rasterize: brokenRasterize,
      buildPdf: vi.fn(async () => bytesOf(2000)),
    });
    expect(brokenRasterize).toHaveBeenCalledTimes(2);
  });

  it('envolve erros de leitura/remontagem com o nome do arquivo', async () => {
    const file = makeFile('corrompido.pdf', 10000);
    await expect(
      optimizePdf(file, {
        maxBytes: 5000,
        rasterize: vi.fn(async () => []),
        buildPdf: vi.fn(async () => {
          throw new Error('boom');
        }),
      })
    ).rejects.toThrow('Não foi possível processar o PDF "corrompido.pdf".');
  });
});
