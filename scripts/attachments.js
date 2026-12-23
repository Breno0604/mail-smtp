import { DOM } from './dom.js';
import { state } from './state.js';
import { saveState } from './persistence.js';
import { showError } from './ui.js';
import { ATTACHMENTS_MAX } from './limits.js';
import { isPdfFile, isSupportedAttachment } from './attachment-types.js';
import { renderPdfThumbnail, openPdfViewer } from './pdf-render.js';

// Array para rastrear Object URLs criadas para previews
let previewObjectUrls = [];
let previewRenderId = 0;

// Elemento que abriu o lightbox, para devolver o foco ao fechar
let lightboxOpener = null;
let activePdfViewer = null;

// Função para revogar todas as URLs de preview
function revokePreviewUrls() {
  previewObjectUrls.forEach(url => URL.revokeObjectURL(url));
  previewObjectUrls = [];
}

export function handleUploadClick() {
  DOM.fileInput.click();
}

export function handleFileChange(e) {
  const files = Array.from(e.target.files);

  // Rejeitar arquivos que não são imagem nem PDF
  const acceptedFiles = files.filter(f => isSupportedAttachment(f));
  const rejectedCount = files.length - acceptedFiles.length;
  if (rejectedCount > 0) {
    showError(`${rejectedCount} arquivo(s) ignorado(s) — apenas imagens e PDFs são permitidos.`);
  }

  const remaining = ATTACHMENTS_MAX - state.attachments.length;
  const toAdd = acceptedFiles.slice(0, remaining);

  toAdd.forEach(file => state.attachments.push(file));

  if (acceptedFiles.length > remaining) {
    showError(
      `Máximo de ${ATTACHMENTS_MAX} anexos. ${acceptedFiles.length - remaining} ignorado(s).`
    );
  }

  renderPreviews();
  updateFileCount();
  DOM.fileInput.value = '';
  saveState();
}

export function removeFile(index) {
  state.attachments.splice(index, 1);
  renderPreviews();
  updateFileCount();
  saveState();
}

function createRemoveButton(file, index) {
  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'preview-remove';
  removeBtn.textContent = '\u2715';
  removeBtn.setAttribute('aria-label', `Remover ${file.name}`);
  removeBtn.addEventListener('click', e => {
    e.stopPropagation();
    removeFile(index);
  });
  return removeBtn;
}

function closeActivePdfViewer() {
  if (!activePdfViewer) return;
  const viewer = activePdfViewer;
  activePdfViewer = null;
  try {
    Promise.resolve(viewer.close()).catch(() => {});
  } catch {
    // visualizador já encerrado
  }
}

function resetLightboxPdf() {
  closeActivePdfViewer();
  if (DOM.lightboxPdf) DOM.lightboxPdf.innerHTML = '';
  if (DOM.lightboxPdf) DOM.lightboxPdf.classList.add('hidden');
  if (DOM.lightboxPdfStatus) {
    DOM.lightboxPdfStatus.classList.add('hidden');
    DOM.lightboxPdfStatus.textContent = '';
  }
}

function openAttachmentPreview(file, opener, imageSrc) {
  lightboxOpener = opener;

  if (isPdfFile(file)) {
    closeActivePdfViewer();
    DOM.lightboxImg.classList.add('hidden');
    DOM.lightboxPdf.classList.remove('hidden');
    DOM.lightboxPdfStatus.textContent = 'Carregando PDF...';
    DOM.lightboxPdfStatus.classList.remove('hidden');
    DOM.lightbox.classList.remove('hidden');

    const viewer = openPdfViewer(file, DOM.lightboxPdf, { maxWidth: 1400 });
    activePdfViewer = viewer;
    viewer.ready
      .then(() => {
        if (activePdfViewer !== viewer) return;
        DOM.lightboxPdfStatus.classList.add('hidden');
      })
      .catch(() => {
        if (activePdfViewer !== viewer) return;
        DOM.lightboxPdfStatus.textContent = 'Não foi possível exibir o PDF.';
        DOM.lightboxPdfStatus.classList.remove('hidden');
      });
  } else {
    resetLightboxPdf();
    DOM.lightboxImg.classList.remove('hidden');
    DOM.lightboxImg.src = imageSrc;
    DOM.lightbox.classList.remove('hidden');
  }

  if (DOM.lightboxClose && typeof DOM.lightboxClose.focus === 'function') {
    DOM.lightboxClose.focus();
  }
}

export function renderPreviews() {
  // Revogar URLs antigas para evitar memory leak
  revokePreviewUrls();
  const renderId = ++previewRenderId;

  DOM.previewGrid.innerHTML = '';
  state.attachments.forEach((file, i) => {
    const div = document.createElement('div');
    div.className = 'preview-item';

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'preview-open';
    openBtn.setAttribute('aria-label', `Visualizar ${file.name}`);

    let imageSrc = '';
    if (isPdfFile(file)) {
      const img = document.createElement('img');
      img.className = 'preview-pdf-image hidden';
      img.alt = file.name;

      const fallback = document.createElement('div');
      fallback.className = 'preview-pdf-fallback';
      fallback.setAttribute('aria-hidden', 'true');
      fallback.textContent = 'PDF';

      const badge = document.createElement('span');
      badge.className = 'preview-badge';
      badge.setAttribute('aria-hidden', 'true');
      badge.textContent = 'PDF';

      openBtn.appendChild(img);
      openBtn.appendChild(fallback);
      openBtn.appendChild(badge);

      renderPdfThumbnail(file)
        .then(dataUrl => {
          if (renderId !== previewRenderId || !div.isConnected) return;
          img.src = dataUrl;
          img.classList.remove('hidden');
          fallback.classList.add('hidden');
        })
        .catch(() => {
          // mantém o fallback com ícone "PDF"
        });
    } else {
      const img = document.createElement('img');
      const objectUrl = URL.createObjectURL(file);
      previewObjectUrls.push(objectUrl); // Rastrear URL para revogação futura
      img.src = objectUrl;
      img.alt = file.name;
      imageSrc = objectUrl;
      openBtn.appendChild(img);
    }

    const name = document.createElement('div');
    name.className = 'preview-name';
    name.textContent = file.name;
    openBtn.appendChild(name);

    div.addEventListener('click', () => openAttachmentPreview(file, openBtn, imageSrc));

    div.appendChild(openBtn);
    div.appendChild(createRemoveButton(file, i));
    DOM.previewGrid.appendChild(div);
  });
}

export function updateFileCount() {
  DOM.fileCount.textContent = `${state.attachments.length} / ${ATTACHMENTS_MAX}`;
}

export function closeLightbox() {
  closeActivePdfViewer();
  if (DOM.lightboxPdf) DOM.lightboxPdf.innerHTML = '';
  if (DOM.lightboxPdf) DOM.lightboxPdf.classList.add('hidden');
  if (DOM.lightboxPdfStatus) {
    DOM.lightboxPdfStatus.classList.add('hidden');
    DOM.lightboxPdfStatus.textContent = '';
  }
  if (DOM.lightboxImg) DOM.lightboxImg.classList.remove('hidden');
  DOM.lightbox.classList.add('hidden');
  const opener = lightboxOpener;
  lightboxOpener = null;
  if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
}

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const lightbox = DOM.lightbox;
  if (!lightbox || lightbox.classList.contains('hidden')) return;
  e.preventDefault();
  closeLightbox();
});
