import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  compressAttachments,
  compressImageFile,
  getTotalAttachmentBytes,
} from '../scripts/compress.js';
import { MAX_SIZE, SKIP_SIZE } from '../scripts/utils.js';

vi.mock('../scripts/utils.js', async () => {
  const actual = await vi.importActual('../scripts/utils.js');
  return {
    ...actual,
    toBase64: vi.fn(file => Promise.resolve(`base64_${file.name}`)),
    loadImage: vi.fn(),
  };
});

describe('compressImageFile', () => {
  function createFile(name, size, type) {
    const buf = new ArrayBuffer(size);
    return new File([buf], name, { type: type || 'image/jpeg' });
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should return the same file when image is small', async () => {
    const file = createFile('small.jpg', 100 * 1024);
    const result = await compressImageFile(file);
    expect(result).toBe(file);
  });

  it('should return the same file for non-images', async () => {
    const file = createFile('doc.pdf', 800 * 1024, 'application/pdf');
    const result = await compressImageFile(file);
    expect(result).toBe(file);
  });

  it('should return a compressed File for large images', async () => {
    const { loadImage } = await import('../scripts/utils.js');
    loadImage.mockResolvedValueOnce({ naturalWidth: 2000, naturalHeight: 1000 });

    const file = createFile('photo.jpg', 800 * 1024);
    const result = await compressImageFile(file);

    expect(result).not.toBe(file);
    expect(result.name).toBe('photo_red.jpg');
    expect(result.type).toBe('image/jpeg');
  });

  it('limita o maior lado a 2048px e tenta qualidades 0.85, 0.8, 0.75, 0.7 antes de reduzir', async () => {
    const { loadImage } = await import('../scripts/utils.js');
    loadImage.mockResolvedValueOnce({ naturalWidth: 4096, naturalHeight: 2048 });
    const calls = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (cb, type, quality) {
        calls.push({ width: this.width, height: this.height, type, quality });
        cb(new Blob([new Uint8Array(quality === 0.7 ? 10 : MAX_SIZE + 1)]));
      }
    );

    const result = await compressImageFile(createFile('photo.jpg', 800 * 1024));

    expect(result.name).toBe('photo_red.jpg');
    expect(calls.map(c => c.quality)).toEqual([0.85, 0.8, 0.75, 0.7]);
    expect(calls.every(c => c.width === 2048 && c.height === 1024 && c.type === 'image/jpeg')).toBe(
      true
    );
  });

  it('reduz largura ×0.8 com qualidade 0.75 depois de esgotar a escada de qualidade', async () => {
    const { loadImage } = await import('../scripts/utils.js');
    loadImage.mockResolvedValueOnce({ naturalWidth: 2048, naturalHeight: 1024 });
    const calls = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (cb, type, quality) {
        calls.push({ width: this.width, quality });
        cb(new Blob([new Uint8Array(calls.length <= 5 ? MAX_SIZE + 1 : 10)]));
      }
    );

    const result = await compressImageFile(createFile('photo.jpg', 800 * 1024));

    expect(result.name).toBe('photo_red.jpg');
    expect(calls).toHaveLength(6);
    expect(calls[3]).toMatchObject({ width: 2048, quality: 0.7 });
    expect(calls[4]).toMatchObject({ width: 1638, quality: 0.75 });
  });

  it('mantém PNG como PNG e preserva transparência', async () => {
    const { loadImage } = await import('../scripts/utils.js');
    loadImage.mockResolvedValueOnce({ naturalWidth: 3000, naturalHeight: 1000 });
    const types = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb, type) {
      types.push(type);
      cb(new Blob([new Uint8Array(10)], { type }));
    });

    const result = await compressImageFile(createFile('print.png', 800 * 1024, 'image/png'));

    expect(result.name).toBe('print_red.png');
    expect(result.type).toBe('image/png');
    expect(types.every(t => t === 'image/png')).toBe(true);
  });

  it('converte PNG para JPEG sobre fundo branco só após esgotar tentativas PNG', async () => {
    const { loadImage } = await import('../scripts/utils.js');
    loadImage.mockResolvedValueOnce({ naturalWidth: 100, naturalHeight: 100 });
    const ctx = { drawImage: vi.fn(), fillRect: vi.fn(), fillStyle: '' };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
    const calls = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (cb, type, quality) {
        calls.push({ type, quality });
        cb(new Blob([new Uint8Array(type === 'image/png' ? MAX_SIZE + 1 : 10)], { type }));
      }
    );

    const result = await compressImageFile(createFile('print.png', 800 * 1024, 'image/png'));

    expect(result.name).toBe('print_red.jpg');
    expect(result.type).toBe('image/jpeg');
    expect(calls.filter(c => c.type === 'image/png')).toHaveLength(11);
    expect(calls.at(-1)).toMatchObject({ type: 'image/jpeg', quality: 0.75 });
    expect(ctx.fillStyle).toBe('#ffffff');
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 11, 11);
  });

  it('rejeita com erro nomeando o arquivo quando não cabe em MAX_SIZE', async () => {
    const { loadImage } = await import('../scripts/utils.js');
    loadImage.mockResolvedValueOnce({ naturalWidth: 2048, naturalHeight: 1024 });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => {
      cb(new Blob([new Uint8Array(MAX_SIZE + 1)]));
    });

    await expect(compressImageFile(createFile('grande.jpg', 800 * 1024))).rejects.toThrow(
      'grande.jpg'
    );
  });

  it('rejeita quando canvas.toBlob devolve null', async () => {
    const { loadImage } = await import('../scripts/utils.js');
    loadImage.mockResolvedValueOnce({ naturalWidth: 100, naturalHeight: 100 });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(null));

    await expect(compressImageFile(createFile('x.jpg', 800 * 1024))).rejects.toThrow('x.jpg');
  });

  it('rejeita com erro nomeando o arquivo quando loadImage falha', async () => {
    const { loadImage } = await import('../scripts/utils.js');
    loadImage.mockRejectedValueOnce(new Error('Failed to load image'));

    await expect(compressImageFile(createFile('foto.jpg', 800 * 1024))).rejects.toThrow('foto.jpg');
  });

  it('cacheia a compressão por File', async () => {
    const { loadImage } = await import('../scripts/utils.js');
    loadImage.mockResolvedValueOnce({ naturalWidth: 100, naturalHeight: 100 });
    const file = createFile('cache.jpg', 800 * 1024);

    const a = await compressImageFile(file);
    const b = await compressImageFile(file);

    expect(a).toBe(b);
    expect(loadImage).toHaveBeenCalledTimes(1);
  });
});

describe('compressAttachments', () => {
  function createFile(name, size, type) {
    const buf = new ArrayBuffer(size);
    return new File([buf], name, { type });
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should return empty array for empty input', async () => {
    const result = await compressAttachments([]);
    expect(result).toEqual([]);
  });

  it('should skip compression for non-image file > SKIP_SIZE', async () => {
    const file = createFile('doc.pdf', 800 * 1024, 'application/pdf');
    const result = await compressAttachments([file]);
    expect(result).toHaveLength(1);
    expect(result[0].filename).toBe('doc.pdf');
    expect(result[0].encoding).toBe('base64');
    expect(result[0].contentType).toBe('application/pdf');
    expect(result[0].content).toBe('base64_doc.pdf');
  });

  it('usa application/pdf como contentType de PDF sem MIME', async () => {
    const file = new File([new Uint8Array(16)], 'documento.pdf', { type: '' });
    const result = await compressAttachments([file]);
    expect(result[0].contentType).toBe('application/pdf');
  });

  it('should skip compression for small image file <= SKIP_SIZE', async () => {
    const file = createFile('small.jpg', 100 * 1024, 'image/jpeg');
    const result = await compressAttachments([file]);
    expect(result).toHaveLength(1);
    expect(result[0].filename).toBe('small.jpg');
    expect(result[0].encoding).toBe('base64');
    expect(result[0].contentType).toBe('image/jpeg');
    expect(result[0].content).toBe('base64_small.jpg');
  });

  it('should skip compression for small non-image file', async () => {
    const file = createFile('readme.txt', 50 * 1024, 'text/plain');
    const result = await compressAttachments([file]);
    expect(result).toHaveLength(1);
    expect(result[0].filename).toBe('readme.txt');
    expect(result[0].encoding).toBe('base64');
    expect(result[0].content).toBe('base64_readme.txt');
  });

  it('should process multiple files, skipping non-image and large images', async () => {
    const pdf = createFile('doc.pdf', 800 * 1024, 'application/pdf');
    const smallImg = createFile('icon.png', 10 * 1024, 'image/png');
    const result = await compressAttachments([pdf, smallImg]);
    expect(result).toHaveLength(2);
    expect(result[0].filename).toBe('doc.pdf');
    expect(result[1].filename).toBe('icon.png');
  });

  it('should use toBase64 for skipped files', async () => {
    const { toBase64 } = await import('../scripts/utils.js');
    const file = createFile('note.txt', 10 * 1024, 'text/plain');
    await compressAttachments([file]);
    expect(toBase64).toHaveBeenCalledOnce();
    expect(toBase64).toHaveBeenCalledWith(file);
  });

  it('should handle file with zero size', async () => {
    const file = createFile('empty.txt', 0, 'text/plain');
    const result = await compressAttachments([file]);
    expect(result).toHaveLength(1);
    expect(result[0].content).toBe('base64_empty.txt');
  });
});

describe('getTotalAttachmentBytes', () => {
  it('getTotalAttachmentBytes estima bytes a partir do base64', () => {
    expect(getTotalAttachmentBytes([{ content: 'AAAA' }, { content: 'AAAA' }])).toBe(6);
    expect(getTotalAttachmentBytes([])).toBe(0);
  });
});

describe('SKIP_SIZE guard', () => {
  it('SKIP_SIZE é maior que MAX_SIZE para evitar recompressão do derivado', () => {
    expect(SKIP_SIZE).toBeGreaterThan(MAX_SIZE);
  });
});
