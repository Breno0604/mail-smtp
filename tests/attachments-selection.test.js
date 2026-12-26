import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

const { compressImageFileMock, optimizePdfMock, renderThumbnailMock } = vi.hoisted(() => ({
  compressImageFileMock: vi.fn(),
  optimizePdfMock: vi.fn(),
  renderThumbnailMock: vi.fn(() => Promise.resolve('data:image/jpeg;base64,thumb')),
}));

vi.mock('../scripts/compress.js', () => ({
  compressImageFile: compressImageFileMock,
}));

vi.mock('../scripts/pdf-compress.js', () => ({
  optimizePdf: optimizePdfMock,
}));

vi.mock('../scripts/pdf-render.js', () => ({
  renderPdfThumbnail: renderThumbnailMock,
  openPdfViewer: vi.fn(),
}));

import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state } from '../scripts/state.js';
import { handleFileChange, handleUploadClick, resetAttachmentUi } from '../scripts/attachments.js';
import { waitForAttachmentProcessing } from '../scripts/attachment-processing.js';
import { validateSection } from '../scripts/validation.js';

const MB = 1024 * 1024;

const makeFile = (name, size = 10, type = 'image/jpeg') =>
  new File([new Uint8Array(size)], name, { type });

const changeEvent = files => ({ target: { files } });

describe('Seleção de anexos — compactação silenciosa e limites', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createTestDOM();
    state.attachments = [];
    state.iniciaisValido = false;
    renderThumbnailMock.mockResolvedValue('data:image/jpeg;base64,thumb');
  });

  it('compacta ao escolher em segundo plano e ignora duplicados sem mensagem', async () => {
    const big = makeFile('foto.jpg', 800 * 1024);
    let resolveCompression;
    compressImageFileMock.mockReturnValueOnce(
      new Promise(resolve => {
        resolveCompression = resolve;
      })
    );

    handleFileChange(changeEvent([big, big]));
    expect(state.attachments).toHaveLength(1);
    expect(state.attachments[0]).toBe(big);
    expect(DOM.previewGrid.querySelectorAll('.preview-item')).toHaveLength(1);
    expect(DOM.anexosLimitWarning.classList.contains('hidden')).toBe(true);
    expect(DOM.errorMsg.style.display).toBe('none');

    handleFileChange(changeEvent([big]));
    expect(state.attachments).toHaveLength(1);

    const compressed = new File([new Uint8Array(120 * 1024)], 'foto_red.jpg', {
      type: 'image/jpeg',
      lastModified: big.lastModified,
    });
    resolveCompression(compressed);
    await waitForAttachmentProcessing();
    await vi.waitFor(() => expect(state.attachments[0]).toBe(compressed));
    await vi.waitFor(() =>
      expect(DOM.previewGrid.querySelector('.preview-name').textContent).toBe('foto_red.jpg')
    );
    expect(DOM.anexosLimitWarning.classList.contains('hidden')).toBe(true);
    expect(DOM.errorMsg.style.display).toBe('none');

    handleFileChange(changeEvent([big]));
    expect(state.attachments).toHaveLength(1);
  });

  it('ignora arquivo bruto acima de 30 MB com aviso apenas na seção de anexos', () => {
    const huge = { name: 'enorme.jpg', type: 'image/jpeg', size: 31 * MB, lastModified: 1 };
    handleFileChange(changeEvent([huge]));

    expect(state.attachments).toHaveLength(0);
    expect(DOM.errorMsg.style.display).toBe('none');
    expect(DOM.anexosLimitWarning.classList.contains('hidden')).toBe(false);
    expect(DOM.anexosLimitWarning.textContent).toContain('acima de 30 MB');
    expect(DOM.anexosLimitWarning.textContent).toContain('enorme.jpg');
    expect(DOM.anexosEmpty.classList.contains('hidden')).toBe(false);
  });

  it('limita a seleção excessiva a 24 anexos e mantém o aviso de excesso', async () => {
    const files = Array.from({ length: 30 }, (_, i) => makeFile(`f-${i}.jpg`));
    handleFileChange(changeEvent(files));

    expect(state.attachments).toHaveLength(24);
    expect(DOM.previewGrid.querySelectorAll('.preview-item')).toHaveLength(24);
    expect(DOM.fileCount.textContent).toBe('24/12');
    expect(DOM.fileUploadBtn.disabled).toBe(true);
    expect(DOM.errorMsg.style.display).toBe('none');
    expect(DOM.anexosLimitWarning.textContent).toContain(
      'Limite máximo de 24 anexos: 6 arquivo(s) não adicionado(s).'
    );
    expect(DOM.anexosLimitWarning.textContent).toContain(
      'Limite de 12 anexos excedido. Remova 12 anexos para enviar.'
    );
    await waitForAttachmentProcessing();
  });

  it('mantém clipe habilitado em 12/12 e aceita lote extra até o teto', async () => {
    state.attachments = Array.from({ length: 12 }, (_, i) => makeFile(`base-${i}.jpg`));
    const clickSpy = vi.spyOn(DOM.fileInput, 'click');
    handleUploadClick();
    expect(clickSpy).toHaveBeenCalledOnce();

    const extra = Array.from({ length: 13 }, (_, i) => makeFile(`extra-${i}.jpg`));
    handleFileChange(changeEvent(extra));
    expect(state.attachments).toHaveLength(24);
    expect(DOM.anexosLimitWarning.textContent).toContain(
      'Limite máximo de 24 anexos: 1 arquivo(s) não adicionado(s).'
    );
    expect(DOM.fileUploadBtn.disabled).toBe(true);
    await waitForAttachmentProcessing();
  });

  it('só mostra o aviso de total excedido depois que a fila termina', async () => {
    const pdfA = makeFile('a.pdf', 3 * MB, 'application/pdf');
    const pdfB = makeFile('b.pdf', 3 * MB, 'application/pdf');
    optimizePdfMock.mockImplementation(async file => file);

    handleFileChange(changeEvent([pdfA, pdfB]));
    expect(state.attachments).toHaveLength(2);
    expect(DOM.anexosLimitWarning.classList.contains('hidden')).toBe(true);
    expect(DOM.errorMsg.style.display).toBe('none');

    await waitForAttachmentProcessing();
    await vi.waitFor(() => expect(DOM.anexosLimitWarning.classList.contains('hidden')).toBe(false));
    expect(DOM.anexosLimitWarning.textContent).toContain('Os anexos somam 6,0 MB');
    expect(DOM.anexosLimitWarning.textContent).toContain('limite total de 4 MB');
    expect(DOM.errorMsg.style.display).toBe('none');

    expect(validateSection(4)).toBe(false);
    expect(DOM.anexosModal.classList.contains('hidden')).toBe(false);
    expect(DOM.anexosModalText.textContent).toContain('limite total de 4 MB');
  });

  it('só avisa de arquivo acima de 8 MB depois da compactação falhar, sem banner no topo', async () => {
    const big = makeFile('grande.jpg', 10 * MB);
    const small = makeFile('pequeno.jpg');
    compressImageFileMock.mockRejectedValueOnce(new Error('sem memória'));

    handleFileChange(changeEvent([big, small]));
    expect(state.attachments).toHaveLength(2);
    expect(DOM.anexosLimitWarning.classList.contains('hidden')).toBe(true);

    await waitForAttachmentProcessing();
    await vi.waitFor(() => expect(DOM.anexosLimitWarning.classList.contains('hidden')).toBe(false));
    expect(DOM.anexosLimitWarning.textContent).toContain('excedem 8 MB');
    expect(DOM.anexosLimitWarning.textContent).toContain('grande.jpg');
    expect(DOM.errorMsg.style.display).toBe('none');

    expect(validateSection(4)).toBe(false);
    expect(DOM.anexosModalText.textContent).toContain('grande.jpg');
    expect(DOM.errorMsg.style.display).toBe('none');
  });

  it('reset limpa avisos transitórios da seleção', () => {
    const huge = { name: 'enorme.jpg', type: 'image/jpeg', size: 31 * MB, lastModified: 1 };
    handleFileChange(changeEvent([huge]));
    expect(DOM.anexosLimitWarning.classList.contains('hidden')).toBe(false);

    resetAttachmentUi();
    expect(DOM.anexosLimitWarning.classList.contains('hidden')).toBe(true);
  });
});
