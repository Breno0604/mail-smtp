import { describe, it, expect, beforeEach, vi } from 'vitest';

const { compressAttachmentsMock, optimizePdfMock } = vi.hoisted(() => ({
  compressAttachmentsMock: vi.fn(),
  optimizePdfMock: vi.fn(),
}));

vi.mock('../scripts/compress.js', async importOriginal => {
  const actual = await importOriginal();
  return {
    ...actual,
    compressAttachments: compressAttachmentsMock,
  };
});

vi.mock('../scripts/pdf-compress.js', () => ({
  optimizePdf: optimizePdfMock,
}));

vi.mock('../scripts/utils.js', async importOriginal => {
  const actual = await importOriginal();
  return {
    ...actual,
    toBase64: vi.fn(file => Promise.resolve('A'.repeat(Math.ceil(file.size / 3) * 4))),
  };
});

import { prepareSendAttachments } from '../scripts/send-attachments.js';
import {
  getFileSignature,
  getSourceSignature,
  isSameSourceSignature,
} from '../scripts/attachment-identity.js';

const makeFile = (name, size, type) => new File([new Uint8Array(size)], name, { type });

const payloadEntry = file => ({
  filename: file.name,
  content: 'A'.repeat(Math.ceil(file.size / 3) * 4),
  encoding: 'base64',
  contentType:
    file.type || (file.name.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
});

describe('prepareSendAttachments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    compressAttachmentsMock.mockImplementation(async files => files.map(payloadEntry));
  });

  it('mantém o payload base quando não há PDF e o total cabe no limite', async () => {
    const image = makeFile('foto.jpg', 300, 'image/jpeg');
    const result = await prepareSendAttachments([image], { maxTotalBytes: 1000 });

    expect(result.payload).toEqual([payloadEntry(image)]);
    expect(result.replacements).toEqual([]);
    expect(optimizePdfMock).not.toHaveBeenCalled();
  });

  it('devolve o payload base quando não há PDF e o total passa do limite', async () => {
    const image = makeFile('foto.jpg', 1200, 'image/jpeg');
    const result = await prepareSendAttachments([image], { maxTotalBytes: 1000 });

    expect(result.payload).toEqual([payloadEntry(image)]);
    expect(result.replacements).toEqual([]);
    expect(optimizePdfMock).not.toHaveBeenCalled();
  });

  it('não otimiza PDFs quando o conjunto todo cabe no limite', async () => {
    const image = makeFile('foto.jpg', 300, 'image/jpeg');
    const pdf = makeFile('doc.pdf', 600, 'application/pdf');
    const onOptimizingPdf = vi.fn();

    const result = await prepareSendAttachments([image, pdf], {
      maxTotalBytes: 1000,
      onOptimizingPdf,
    });

    expect(result.payload).toEqual([payloadEntry(image), payloadEntry(pdf)]);
    expect(result.replacements).toEqual([]);
    expect(optimizePdfMock).not.toHaveBeenCalled();
    expect(onOptimizingPdf).not.toHaveBeenCalled();
  });

  it('otimiza primeiro o maior PDF o suficiente para caber no limite', async () => {
    const image = makeFile('foto.jpg', 300, 'image/jpeg');
    const pdfA = makeFile('docA.pdf', 600, 'application/pdf');
    const pdfB = makeFile('docB.pdf', 300, 'application/pdf');
    const optimizedA = makeFile('docA.pdf', 390, 'application/pdf');
    const onOptimizingPdf = vi.fn();
    optimizePdfMock.mockResolvedValueOnce(optimizedA);

    const result = await prepareSendAttachments([image, pdfA, pdfB], {
      maxTotalBytes: 1000,
      onOptimizingPdf,
    });

    expect(onOptimizingPdf).toHaveBeenCalledTimes(1);
    expect(optimizePdfMock).toHaveBeenCalledTimes(1);
    expect(optimizePdfMock).toHaveBeenCalledWith(pdfA, { maxBytes: 398 });
    expect(result.payload).toEqual([
      payloadEntry(image),
      payloadEntry(optimizedA),
      payloadEntry(pdfB),
    ]);
    expect(result.replacements).toEqual([{ original: pdfA, optimized: optimizedA }]);
    expect(result.payload.every(entry => entry.contentType)).toBe(true);
  });

  it('passa para o próximo PDF quando o maior não reduz e recalcula o alvo', async () => {
    const image = makeFile('foto.jpg', 300, 'image/jpeg');
    const pdfA = makeFile('docA.pdf', 600, 'application/pdf');
    const pdfB = makeFile('docB.pdf', 600, 'application/pdf');
    const optimizedA = makeFile('docA.pdf', 450, 'application/pdf');
    const optimizedB = makeFile('docB.pdf', 180, 'application/pdf');
    optimizePdfMock.mockResolvedValueOnce(optimizedA).mockResolvedValueOnce(optimizedB);

    const result = await prepareSendAttachments([image, pdfA, pdfB], {
      maxTotalBytes: 1000,
    });

    expect(optimizePdfMock).toHaveBeenNthCalledWith(1, pdfA, { maxBytes: 98 });
    expect(optimizePdfMock).toHaveBeenNthCalledWith(2, pdfB, { maxBytes: 248 });
    expect(result.replacements).toEqual([
      { original: pdfA, optimized: optimizedA },
      { original: pdfB, optimized: optimizedB },
    ]);
    expect(result.payload.map(e => e.filename)).toEqual(['foto.jpg', 'docA.pdf', 'docB.pdf']);
  });

  it('reserva a folga de arredondamento do base64 para não estourar o limite no alvo', async () => {
    const pdf = makeFile('doc.pdf', 1000, 'application/pdf');
    optimizePdfMock.mockImplementationOnce(async (file, { maxBytes }) =>
      makeFile(file.name, maxBytes, 'application/pdf')
    );

    const result = await prepareSendAttachments([pdf], { maxTotalBytes: 1001 });

    expect(optimizePdfMock).toHaveBeenCalledWith(pdf, { maxBytes: 999 });
    expect(result.replacements).toHaveLength(1);
    expect(result.payload[0].content).toHaveLength(Math.ceil(999 / 3) * 4);
  });

  it('lança PdfBudgetError com os nomes na ordem original quando não cabe', async () => {
    const image = makeFile('foto.jpg', 300, 'image/jpeg');
    const pdfA = makeFile('docA.pdf', 600, 'application/pdf');
    const pdfB = makeFile('docB.pdf', 300, 'application/pdf');
    optimizePdfMock.mockImplementation(async file => file);

    await expect(
      prepareSendAttachments([image, pdfA, pdfB], { maxTotalBytes: 1000 })
    ).rejects.toMatchObject({
      name: 'PdfBudgetError',
      message:
        'Não foi possível reduzir os PDFs para caber no limite total de 4 MB. Remova ou reduza: docA.pdf, docB.pdf.',
    });
    expect(optimizePdfMock).toHaveBeenNthCalledWith(1, pdfA, { maxBytes: 398 });
    expect(optimizePdfMock).toHaveBeenNthCalledWith(2, pdfB, { maxBytes: 98 });
  });

  it('não tenta otimizar quando somente os não-PDFs já estouram o limite', async () => {
    const image = makeFile('foto.jpg', 1200, 'image/jpeg');
    const pdf = makeFile('doc.pdf', 300, 'application/pdf');

    const result = await prepareSendAttachments([image, pdf], { maxTotalBytes: 1000 });

    expect(result.payload).toEqual([payloadEntry(image), payloadEntry(pdf)]);
    expect(optimizePdfMock).not.toHaveBeenCalled();
  });

  it('propaga erro de processamento do PDF', async () => {
    const image = makeFile('foto.jpg', 300, 'image/jpeg');
    const pdf = makeFile('doc.pdf', 600, 'application/pdf');
    optimizePdfMock.mockRejectedValueOnce(new Error('Não foi possível processar o PDF "doc.pdf".'));

    await expect(prepareSendAttachments([image, pdf], { maxTotalBytes: 700 })).rejects.toThrow(
      'Não foi possível processar o PDF "doc.pdf".'
    );
  });

  it('registra no PDF otimizado a assinatura do arquivo original (duplicata detectada)', async () => {
    const pdf = makeFile('doc.pdf', 600, 'application/pdf');
    const optimizedPdf = makeFile('doc.pdf', 390, 'application/pdf');
    optimizePdfMock.mockResolvedValueOnce(optimizedPdf);

    const result = await prepareSendAttachments([pdf], { maxTotalBytes: 400 });

    expect(result.replacements).toEqual([{ original: pdf, optimized: optimizedPdf }]);
    expect(getSourceSignature(optimizedPdf)).toEqual(getFileSignature(pdf));
    expect(isSameSourceSignature(pdf, getSourceSignature(optimizedPdf))).toBe(true);
    // Re-selecionar o mesmo arquivo original é reconhecido como duplicado.
    const reselected = makeFile('doc.pdf', 600, 'application/pdf');
    Object.defineProperty(reselected, 'lastModified', { value: pdf.lastModified });
    expect(isSameSourceSignature(reselected, getSourceSignature(optimizedPdf))).toBe(true);
  });
});
