import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  handleUploadClick,
  handleFileChange,
  removeFile,
  renderPreviews,
  updateFileCount,
  closeLightbox,
} from '../scripts/attachments.js';
import { closeAllOverlays } from '../scripts/ui.js';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state } from '../scripts/state.js';

const { renderThumbnailMock, openPdfViewerMock, viewerCloseMock } = vi.hoisted(() => ({
  renderThumbnailMock: vi.fn(),
  openPdfViewerMock: vi.fn(),
  viewerCloseMock: vi.fn(() => Promise.resolve()),
}));

vi.mock('../scripts/pdf-render.js', () => ({
  renderPdfThumbnail: renderThumbnailMock,
  openPdfViewer: openPdfViewerMock,
}));

describe('attachments', () => {
  beforeEach(() => {
    createTestDOM();
    state.attachments = [];
    state.equipamentos = [];
    renderThumbnailMock.mockReset();
    renderThumbnailMock.mockResolvedValue('data:image/jpeg;base64,thumb');
    viewerCloseMock.mockClear();
    openPdfViewerMock.mockReset();
    openPdfViewerMock.mockReturnValue({
      ready: Promise.resolve(),
      close: viewerCloseMock,
    });
  });

  describe('handleUploadClick', () => {
    it('should trigger click on file input', () => {
      const spy = vi.spyOn(DOM.fileInput, 'click');
      handleUploadClick();
      expect(spy).toHaveBeenCalledOnce();
      spy.mockRestore();
    });
  });

  describe('handleFileChange', () => {
    function createFile(name, size = 100, type = 'image/jpeg') {
      const blob = new Blob(['x'.repeat(size)], { type });
      return new File([blob], name, { type });
    }

    function createFileEvent(files) {
      return {
        target: { files },
      };
    }

    it('should add files to state.attachments', () => {
      const file = createFile('test.jpg');
      const event = createFileEvent([file]);
      handleFileChange(event);
      expect(state.attachments).toHaveLength(1);
      expect(state.attachments[0].name).toBe('test.jpg');
    });

    it('should render previews after adding files', () => {
      const file = createFile('test.jpg');
      const event = createFileEvent([file]);
      handleFileChange(event);
      const items = DOM.previewGrid.querySelectorAll('.preview-item');
      expect(items.length).toBe(1);
    });

    it('should update file count after adding files', () => {
      const file = createFile('test.jpg');
      const event = createFileEvent([file]);
      handleFileChange(event);
      expect(DOM.fileCount.textContent).toBe('1/12');
    });

    it('keeps all files beyond 12 and warns about the excess without a top error', () => {
      state.attachments.push(createFile('existing.jpg'));
      const files = Array.from({ length: 15 }, (_, i) => createFile(`file-${i}.jpg`));
      handleFileChange(createFileEvent(files));
      expect(state.attachments).toHaveLength(16);
      expect(DOM.previewGrid.querySelectorAll('.preview-item')).toHaveLength(16);
      expect(DOM.fileCount.textContent).toBe('16/12');
      expect(DOM.anexosLimitWarning.classList.contains('hidden')).toBe(false);
      expect(DOM.anexosLimitWarning.textContent).toContain('Remova 4 anexos para enviar');
      expect(DOM.errorMsg.style.display).toBe('none');
      expect(DOM.fileUploadBtn.disabled).toBe(true);
    });

    it('should reject non-image and non-pdf files', () => {
      const file = createFile('nota.txt', 100, 'text/plain');
      const event = createFileEvent([file]);
      handleFileChange(event);
      expect(state.attachments).toHaveLength(0);
      expect(document.getElementById('error-msg').textContent).toContain(
        'apenas imagens e PDFs são permitidos'
      );
    });

    it('should accept PDF files counting in the same limit', () => {
      const image = createFile('foto.jpg', 100, 'image/jpeg');
      const pdf = createFile('doc.pdf', 100, 'application/pdf');
      handleFileChange(createFileEvent([image, pdf]));
      expect(state.attachments).toHaveLength(2);
      expect(state.attachments[1].name).toBe('doc.pdf');
      expect(DOM.fileCount.textContent).toBe('2/12');
    });
  });

  describe('removeFile', () => {
    it('should remove file from state.attachments', () => {
      const file = new File(['test'], 'test.jpg', { type: 'image/jpeg' });
      state.attachments.push(file);
      removeFile(0);
      expect(state.attachments).toHaveLength(0);
    });

    it('should update previews after removal', () => {
      const file = new File(['test'], 'test.jpg', { type: 'image/jpeg' });
      state.attachments.push(file);
      renderPreviews();
      expect(DOM.previewGrid.querySelectorAll('.preview-item').length).toBe(1);
      removeFile(0);
      expect(DOM.previewGrid.querySelectorAll('.preview-item').length).toBe(0);
    });

    it('should update file count after removal', () => {
      const file = new File(['test'], 'test.jpg', { type: 'image/jpeg' });
      state.attachments.push(file);
      updateFileCount();
      expect(DOM.fileCount.textContent).toBe('1/12');
      removeFile(0);
      expect(DOM.fileCount.textContent).toBe('0/12');
    });
  });

  describe('renderPreviews', () => {
    it('should create preview elements for each file', () => {
      const file1 = new File(['test1'], 'img1.jpg', { type: 'image/jpeg' });
      const file2 = new File(['test2'], 'img2.png', { type: 'image/png' });
      state.attachments.push(file1, file2);
      renderPreviews();
      const items = DOM.previewGrid.querySelectorAll('.preview-item');
      expect(items.length).toBe(2);
    });

    it('should display file names', () => {
      const file = new File(['test'], 'photo.jpg', { type: 'image/jpeg' });
      state.attachments.push(file);
      renderPreviews();
      const name = DOM.previewGrid.querySelector('.preview-name');
      expect(name.textContent).toBe('photo.jpg');
    });

    it('should show remove button on each preview', () => {
      const file = new File(['test'], 'img.jpg', { type: 'image/jpeg' });
      state.attachments.push(file);
      renderPreviews();
      const removeBtn = DOM.previewGrid.querySelector('.preview-remove');
      expect(removeBtn).toBeTruthy();
      expect(removeBtn.getAttribute('aria-label')).toBe('Remover img.jpg');
    });

    it('should clear preview grid before re-rendering', () => {
      const file1 = new File(['test1'], 'img1.jpg', { type: 'image/jpeg' });
      const file2 = new File(['test2'], 'img2.jpg', { type: 'image/jpeg' });
      state.attachments.push(file1);
      renderPreviews();
      expect(DOM.previewGrid.querySelectorAll('.preview-item').length).toBe(1);
      state.attachments.push(file2);
      renderPreviews();
      expect(DOM.previewGrid.querySelectorAll('.preview-item').length).toBe(2);
    });

    it('should set lightbox on click', () => {
      const file = new File(['test'], 'img.jpg', { type: 'image/jpeg' });
      state.attachments.push(file);
      renderPreviews();
      const item = DOM.previewGrid.querySelector('.preview-item');
      item.click();
      expect(DOM.lightbox.classList.contains('hidden')).toBe(false);
      expect(DOM.lightboxImg.classList.contains('hidden')).toBe(false);
      expect(openPdfViewerMock).not.toHaveBeenCalled();
    });

    it('renders PDF preview with badge, thumbnail and fallback on failure', async () => {
      const pdf = new File(['pdf'], 'doc.pdf', { type: 'application/pdf' });
      state.attachments.push(pdf);
      renderPreviews();

      const item = DOM.previewGrid.querySelector('.preview-item');
      expect(item.querySelector('.preview-badge').textContent).toBe('PDF');
      expect(item.querySelector('.preview-pdf-fallback')).toBeTruthy();
      expect(renderThumbnailMock).toHaveBeenCalledWith(pdf);

      await vi.waitFor(() => {
        const img = DOM.previewGrid.querySelector('.preview-pdf-image');
        expect(img.getAttribute('src')).toBe('data:image/jpeg;base64,thumb');
        expect(img.classList.contains('hidden')).toBe(false);
      });
      expect(
        DOM.previewGrid.querySelector('.preview-pdf-fallback').classList.contains('hidden')
      ).toBe(true);

      renderThumbnailMock.mockRejectedValueOnce(new Error('corrompido'));
      const broken = new File(['quebrado'], 'broken.pdf', { type: 'application/pdf' });
      state.attachments = [broken];
      renderPreviews();
      await vi.waitFor(() => expect(renderThumbnailMock).toHaveBeenCalledWith(broken));
      await Promise.resolve();
      expect(DOM.previewGrid.querySelector('.preview-pdf-fallback')).toBeTruthy();
    });

    it('ignores stale PDF thumbnails after removal/re-render', async () => {
      let resolveThumbnail;
      renderThumbnailMock.mockReturnValueOnce(
        new Promise(resolve => {
          resolveThumbnail = resolve;
        })
      );
      const pdf = new File(['pdf'], 'doc.pdf', { type: 'application/pdf' });
      state.attachments.push(pdf);
      renderPreviews();

      state.attachments = [];
      renderPreviews();
      resolveThumbnail('data:image/jpeg;base64,atrasada');
      await Promise.resolve();
      expect(DOM.previewGrid.querySelector('.preview-pdf-image')).toBeNull();
      expect(DOM.previewGrid.querySelectorAll('.preview-item')).toHaveLength(0);
    });

    it('opens PDF in viewer with loading status and cleans up on close', async () => {
      let resolveReady;
      openPdfViewerMock.mockReturnValueOnce({
        ready: new Promise(resolve => {
          resolveReady = resolve;
        }),
        close: viewerCloseMock,
      });
      const pdf = new File(['pdf'], 'doc.pdf', { type: 'application/pdf' });
      state.attachments.push(pdf);
      renderPreviews();
      DOM.previewGrid.querySelector('.preview-item').click();

      expect(DOM.lightbox.classList.contains('hidden')).toBe(false);
      expect(DOM.lightboxImg.classList.contains('hidden')).toBe(true);
      expect(DOM.lightboxPdf.classList.contains('hidden')).toBe(false);
      expect(DOM.lightboxPdfStatus.textContent).toBe('Carregando PDF...');
      expect(DOM.lightboxPdfStatus.classList.contains('hidden')).toBe(false);
      expect(openPdfViewerMock).toHaveBeenCalledWith(pdf, DOM.lightboxPdf, { maxWidth: 1400 });

      resolveReady();
      await vi.waitFor(() => expect(DOM.lightboxPdfStatus.classList.contains('hidden')).toBe(true));

      closeLightbox();
      expect(viewerCloseMock).toHaveBeenCalledOnce();
      expect(DOM.lightboxPdf.childElementCount).toBe(0);
      expect(DOM.lightboxPdf.classList.contains('hidden')).toBe(true);
      expect(DOM.lightboxImg.classList.contains('hidden')).toBe(false);
      expect(DOM.lightbox.classList.contains('hidden')).toBe(true);
    });

    it('shows an error status when the PDF viewer fails', async () => {
      openPdfViewerMock.mockReturnValueOnce({
        ready: Promise.reject(new Error('protegido')),
        close: viewerCloseMock,
      });
      const pdf = new File(['pdf'], 'protegido.pdf', { type: 'application/pdf' });
      state.attachments.push(pdf);
      renderPreviews();
      DOM.previewGrid.querySelector('.preview-item').click();

      await vi.waitFor(() =>
        expect(DOM.lightboxPdfStatus.textContent).toBe('Não foi possível exibir o PDF.')
      );
      expect(DOM.lightboxPdfStatus.classList.contains('hidden')).toBe(false);
    });
  });

  describe('updateFileCount', () => {
    it('should show current file count', () => {
      state.attachments.push(
        new File(['a'], 'a.jpg', { type: 'image/jpeg' }),
        new File(['b'], 'b.jpg', { type: 'image/jpeg' })
      );
      updateFileCount();
      expect(DOM.fileCount.textContent).toBe('2/12');
    });

    it('should show 0 / 12 when no files', () => {
      updateFileCount();
      expect(DOM.fileCount.textContent).toBe('0/12');
    });

    it('should show max count when at limit', () => {
      for (let i = 0; i < 12; i++) {
        state.attachments.push(new File(['x'], `f-${i}.jpg`, { type: 'image/jpeg' }));
      }
      updateFileCount();
      expect(DOM.fileCount.textContent).toBe('12/12');
    });
  });

  describe('reprocessamento com o lightbox de imagem aberto', () => {
    it('não revoga a URL exibida no lightbox e a revoga após fechá-lo', () => {
      let seq = 0;
      const created = [];
      const createSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
        const url = `blob:mock-${++seq}`;
        created.push(url);
        return url;
      });
      const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      const file = new File(['img'], 'foto.jpg', { type: 'image/jpeg' });
      state.attachments = [file];

      renderPreviews();
      const activeUrl = created[0];
      DOM.previewGrid.querySelector('.preview-item').click();
      expect(DOM.lightbox.classList.contains('hidden')).toBe(false);
      expect(DOM.lightboxImg.getAttribute('src')).toBe(activeUrl);

      renderPreviews();
      expect(revokeSpy).not.toHaveBeenCalledWith(activeUrl);
      expect(DOM.lightboxImg.getAttribute('src')).toBe(activeUrl);

      closeLightbox();
      renderPreviews();
      expect(revokeSpy).toHaveBeenCalledWith(activeUrl);

      createSpy.mockRestore();
      revokeSpy.mockRestore();
    });
  });

  describe('closeAllOverlays com o lightbox de anexos', () => {
    it('encerra o visualizador de PDF e mantém o fechador registrado nas chamadas seguintes', () => {
      const pdf = new File(['pdf'], 'doc.pdf', { type: 'application/pdf' });
      state.attachments = [pdf];
      renderPreviews();
      DOM.previewGrid.querySelector('.preview-item').click();
      expect(DOM.lightbox.classList.contains('hidden')).toBe(false);

      closeAllOverlays();
      expect(viewerCloseMock).toHaveBeenCalledTimes(1);
      expect(DOM.lightbox.classList.contains('hidden')).toBe(true);
      expect(DOM.lightboxPdf.classList.contains('hidden')).toBe(true);

      DOM.previewGrid.querySelector('.preview-item').click();
      expect(DOM.lightbox.classList.contains('hidden')).toBe(false);
      closeAllOverlays();
      expect(viewerCloseMock).toHaveBeenCalledTimes(2);
      expect(DOM.lightbox.classList.contains('hidden')).toBe(true);
    });
  });

  describe('closeLightbox', () => {
    it('should hide the lightbox', () => {
      DOM.lightbox.classList.remove('hidden');
      closeLightbox();
      expect(DOM.lightbox.classList.contains('hidden')).toBe(true);
      expect(DOM.lightboxPdf.classList.contains('hidden')).toBe(true);
      expect(DOM.lightboxImg.classList.contains('hidden')).toBe(false);
    });

    it('should not throw if lightbox already hidden', () => {
      DOM.lightbox.classList.add('hidden');
      expect(() => closeLightbox()).not.toThrow();
    });
  });
});
