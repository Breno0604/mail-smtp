import { DOM } from './dom.js';
import { state } from './state.js';
import { saveState } from './persistence.js';
import { showError } from './ui.js';
import { ATTACHMENTS_MAX } from './limits.js';

// Array para rastrear Object URLs criadas para previews
let previewObjectUrls = [];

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

  // Rejeitar arquivos que não são imagem
  const imageFiles = files.filter(f => f.type.startsWith('image/'));
  const rejectedCount = files.length - imageFiles.length;
  if (rejectedCount > 0) {
    showError(`${rejectedCount} arquivo(s) ignorado(s) — apenas imagens s\u00E3o permitidas.`);
  }

  const remaining = ATTACHMENTS_MAX - state.attachments.length;
  const toAdd = imageFiles.slice(0, remaining);

  toAdd.forEach(file => state.attachments.push(file));

  if (imageFiles.length > remaining) {
    showError(
      `M\u00E1ximo de ${ATTACHMENTS_MAX} anexos. ${imageFiles.length - remaining} ignorado(s).`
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

export function renderPreviews() {
  // Revogar URLs antigas para evitar memory leak
  revokePreviewUrls();

  DOM.previewGrid.innerHTML = '';
  state.attachments.forEach((file, i) => {
    const div = document.createElement('div');
    div.className = 'preview-item';

    const img = document.createElement('img');
    const objectUrl = URL.createObjectURL(file);
    previewObjectUrls.push(objectUrl); // Rastrear URL para revogação futura
    img.src = objectUrl;
    img.alt = file.name;

    const name = document.createElement('div');
    name.className = 'preview-name';
    name.textContent = file.name;

    const removeBtn = document.createElement('button');
    removeBtn.className = 'preview-remove';
    removeBtn.textContent = '\u2715';
    removeBtn.setAttribute('aria-label', `Remover ${file.name}`);
    removeBtn.addEventListener('click', e => {
      e.stopPropagation();
      removeFile(i);
    });

    div.addEventListener('click', () => {
      DOM.lightboxImg.src = img.src;
      DOM.lightbox.classList.remove('hidden');
    });

    div.appendChild(img);
    div.appendChild(name);
    div.appendChild(removeBtn);
    DOM.previewGrid.appendChild(div);
  });
}

export function updateFileCount() {
  DOM.fileCount.textContent = `${state.attachments.length} / ${ATTACHMENTS_MAX}`;
}

export function closeLightbox() {
  DOM.lightbox.classList.add('hidden');
}
