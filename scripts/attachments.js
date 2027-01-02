import { DOM } from './dom.js';
import { state } from './state.js';
import { saveState } from './persistence.js';
import { registerOverlayCloser, showError } from './ui.js';
import {
  ATTACHMENTS_MIN,
  ATTACHMENTS_MAX,
  ATTACHMENTS_HARD_MAX,
  MAX_FILE_SIZE_BYTES,
  MAX_TOTAL_SIZE_BYTES,
  MAX_RAW_FILE_SIZE_BYTES,
  getAttachmentsTotalBytes,
  getAttachmentExcessMessage,
  getAttachmentHardMaxMessage,
  getAttachmentRawOversizeMessage,
  getAttachmentFileSizeMessage,
  getAttachmentTotalExcessMessage,
} from './limits.js';
import { isPdfFile, isSupportedAttachment } from './attachment-types.js';
import { renderPdfThumbnail, openPdfViewer } from './pdf-render.js';
import { enqueueAttachmentProcessing } from './attachment-processing.js';
import { getSourceSignature, isSameSourceSignature } from './attachment-identity.js';

// Array para rastrear Object URLs criadas para previews
let previewObjectUrls = [];
let previewRenderId = 0;

// Avisos transitórios da última seleção (teto de 24 e arquivo bruto > 30 MB).
let selectionNotices = [];
// Processamento silencioso pendente: adia avisos de tamanho até a fila terminar.
let pendingProcessing = 0;

// Elemento que abriu o lightbox, para devolver o foco ao fechar
let lightboxOpener = null;
let activePdfViewer = null;
// URL de objeto exibida no lightbox: não pode ser revogada enquanto visível.
let lightboxImageUrl = '';

function activeLightboxUrl() {
  if (!lightboxImageUrl || !DOM.lightbox) return '';
  return DOM.lightbox.classList.contains('hidden') ? '' : lightboxImageUrl;
}

// Revoga as URLs de preview, preservando a que o lightbox ainda exibe
// (ela continua na lista e é revogada no próximo render após o fechamento).
export function revokePreviewUrls() {
  const keep = activeLightboxUrl();
  previewObjectUrls.forEach(url => {
    if (url !== keep) URL.revokeObjectURL(url);
  });
  previewObjectUrls = keep ? previewObjectUrls.filter(url => url === keep) : [];
}

function isDuplicateFile(file, existing) {
  return isSameSourceSignature(file, getSourceSignature(existing));
}

function queueAttachmentProcessing() {
  enqueueAttachmentProcessing()
    .then(changed => {
      if (!changed) return;
      renderPreviews();
      saveState();
    })
    .finally(() => {
      pendingProcessing = Math.max(0, pendingProcessing - 1);
      updateFileCount();
    });
}

export function processAttachmentsInBackground() {
  pendingProcessing += 1;
  queueAttachmentProcessing();
}

export function handleUploadClick() {
  if (state.attachments.length > ATTACHMENTS_MAX) return;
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

  const rawOversized = acceptedFiles.filter(f => f.size > MAX_RAW_FILE_SIZE_BYTES);
  const withinRaw = acceptedFiles.filter(f => f.size <= MAX_RAW_FILE_SIZE_BYTES);

  // Duplicados são ignorados silenciosamente (inclusive dentro da mesma seleção).
  const uniqueFiles = [];
  for (const file of withinRaw) {
    const duplicated =
      state.attachments.some(existing => isDuplicateFile(file, existing)) ||
      uniqueFiles.some(existing => isDuplicateFile(file, existing));
    if (duplicated) continue;
    uniqueFiles.push(file);
  }

  const remainingSlots = Math.max(0, ATTACHMENTS_HARD_MAX - state.attachments.length);
  const toAdd = uniqueFiles.slice(0, remainingSlots);
  const ignoredByCap = uniqueFiles.length - toAdd.length;

  selectionNotices = [];
  if (rawOversized.length > 0) {
    selectionNotices.push(getAttachmentRawOversizeMessage(rawOversized.map(f => f.name)));
  }
  if (ignoredByCap > 0) {
    selectionNotices.push(getAttachmentHardMaxMessage(ignoredByCap));
  }

  // Excedentes entram junto para o usuário ver todas as miniaturas e remover o que sobra.
  toAdd.forEach(file => state.attachments.push(file));

  if (toAdd.length > 0) processAttachmentsInBackground();

  renderPreviews();
  updateFileCount();
  DOM.fileInput.value = '';
  saveState();
}

export function removeFile(index) {
  state.attachments.splice(index, 1);
  selectionNotices = [];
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

// Encerra o visualizador de PDF e limpa o conteúdo/estado do lightbox PDF.
function clearLightboxPdf() {
  closeActivePdfViewer();
  if (DOM.lightboxPdf) {
    DOM.lightboxPdf.innerHTML = '';
    DOM.lightboxPdf.classList.add('hidden');
  }
  if (DOM.lightboxPdfStatus) {
    DOM.lightboxPdfStatus.classList.add('hidden');
    DOM.lightboxPdfStatus.textContent = '';
  }
}

function openAttachmentPreview(file, opener, imageSrc) {
  lightboxOpener = opener;

  if (isPdfFile(file)) {
    lightboxImageUrl = '';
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
    clearLightboxPdf();
    lightboxImageUrl = imageSrc || '';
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
  const count = state.attachments.length;
  const overMax = count > ATTACHMENTS_MAX;
  const settled = pendingProcessing === 0;
  const oversized = settled
    ? state.attachments.filter(file => file.size > MAX_FILE_SIZE_BYTES)
    : [];
  const totalBytes = getAttachmentsTotalBytes(state.attachments);
  const totalExceeded = settled && totalBytes > MAX_TOTAL_SIZE_BYTES;

  if (DOM.fileCount) {
    DOM.fileCount.textContent = `${count}/${ATTACHMENTS_MAX}`;
    if (count >= ATTACHMENTS_MIN && !overMax && !totalExceeded && oversized.length === 0) {
      DOM.fileCount.classList.remove('is-warning');
    }
    DOM.fileCount.classList.toggle('is-full', count >= ATTACHMENTS_MAX);
  }
  if (DOM.fileUploadBtn) {
    DOM.fileUploadBtn.disabled = overMax;
  }
  if (DOM.anexosEmpty) {
    DOM.anexosEmpty.classList.toggle('hidden', count > 0);
  }
  if (DOM.anexosLimitWarning) {
    const messages = selectionNotices.slice();
    if (overMax) messages.push(getAttachmentExcessMessage(count));
    if (oversized.length > 0) {
      messages.push(getAttachmentFileSizeMessage(oversized.map(file => file.name)));
    }
    if (totalExceeded) messages.push(getAttachmentTotalExcessMessage(totalBytes));
    DOM.anexosLimitWarning.classList.toggle('hidden', messages.length === 0);
    if (messages.length > 0) DOM.anexosLimitWarning.textContent = messages.join(' ');
  }
}

// Limpa os avisos transitórios da última seleção (ao trocar/resetar registro).
export function clearSelectionNotices() {
  selectionNotices = [];
  updateFileCount();
}

export function resetAttachmentUi() {
  closeAnexosInfoPopover();
  selectionNotices = [];
  if (DOM.fileInput) DOM.fileInput.value = '';
  if (DOM.fileCount) DOM.fileCount.classList.remove('is-warning', 'is-full');
  updateFileCount();
}

function isAnexosInfoOpen() {
  const popover = DOM.anexosInfoPopover;
  return Boolean(popover && !popover.classList.contains('hidden'));
}

function positionAnexosInfoPopover() {
  const popover = DOM.anexosInfoPopover;
  const header = DOM.anexosHeader || DOM.secAnexos?.querySelector('.sec-head');
  const infoBtn = DOM.anexosInfoBtn;
  if (!popover || !header || !infoBtn) return;

  const margin = 8;
  const gap = 6;
  const headerRect = header.getBoundingClientRect();
  const btnRect = infoBtn.getBoundingClientRect();
  const popRect = popover.getBoundingClientRect();
  const popWidth = popover.offsetWidth || popRect.width;
  const popHeight = popover.offsetHeight || popRect.height;
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 0;
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;

  // Abaixo do cabeçalho evita cobrir contador/clipe; se não couber, abre acima.
  let top = headerRect.bottom + gap;
  if (viewportHeight && top + popHeight > viewportHeight - margin) {
    const above = headerRect.top - popHeight - gap;
    if (above >= margin) {
      top = above;
    } else if (viewportHeight) {
      top = Math.max(margin, Math.min(top, viewportHeight - popHeight - margin));
    }
  }

  const maxLeft = Math.max(margin, viewportWidth - popWidth - margin);
  const left = Math.max(margin, Math.min(btnRect.left, maxLeft));

  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;
}

export function openAnexosInfoPopover() {
  const popover = DOM.anexosInfoPopover;
  const infoBtn = DOM.anexosInfoBtn;
  if (!popover || !infoBtn) return;
  popover.classList.remove('hidden');
  infoBtn.setAttribute('aria-expanded', 'true');
  positionAnexosInfoPopover();
}

export function closeAnexosInfoPopover({ restoreFocus = false } = {}) {
  const popover = DOM.anexosInfoPopover;
  const infoBtn = DOM.anexosInfoBtn;
  if (!popover) return;
  const wasOpen = !popover.classList.contains('hidden');
  popover.classList.add('hidden');
  if (infoBtn) infoBtn.setAttribute('aria-expanded', 'false');
  if (restoreFocus && wasOpen && infoBtn && typeof infoBtn.focus === 'function') {
    infoBtn.focus();
  }
}

export function toggleAnexosInfoPopover() {
  if (isAnexosInfoOpen()) closeAnexosInfoPopover();
  else openAnexosInfoPopover();
}

let anexosPopoverGlobalListenersBound = false;

export function initAnexosInfoPopover() {
  const infoBtn = DOM.anexosInfoBtn;
  if (infoBtn) infoBtn.addEventListener('click', toggleAnexosInfoPopover);
  if (anexosPopoverGlobalListenersBound) return;
  anexosPopoverGlobalListenersBound = true;

  document.addEventListener('click', event => {
    if (!isAnexosInfoOpen()) return;
    const target = event.target;
    if (DOM.anexosInfoBtn?.contains(target) || DOM.anexosInfoPopover?.contains(target)) return;
    closeAnexosInfoPopover();
  });

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !isAnexosInfoOpen()) return;
    event.preventDefault();
    closeAnexosInfoPopover({ restoreFocus: true });
  });

  const reposition = () => {
    if (isAnexosInfoOpen()) positionAnexosInfoPopover();
  };
  window.addEventListener('resize', reposition);
  window.addEventListener('scroll', reposition, true);
}

export function closeLightbox() {
  clearLightboxPdf();
  lightboxImageUrl = '';
  if (DOM.lightboxImg) DOM.lightboxImg.classList.remove('hidden');
  DOM.lightbox.classList.add('hidden');
  const opener = lightboxOpener;
  lightboxOpener = null;
  if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
}

// A sessão pode expirar com o lightbox aberto: closeAllOverlays() o encerra.
registerOverlayCloser('lightbox', closeLightbox);

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const lightbox = DOM.lightbox;
  if (!lightbox || lightbox.classList.contains('hidden')) return;
  e.preventDefault();
  closeLightbox();
});
