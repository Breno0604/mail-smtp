import { DOM } from './dom.js';
import { state, clearCurrentUUID, createDefaultEquipamentos } from './state.js';
import { cancelDebouncedSave } from './persistence.js';
import { renderIniciais, preencherLiderComTecnico } from './iniciais.js';
import { handleTipoChange } from './retornos.js';
import { renderEquipamentos } from './equipment.js';
import { resetAttachmentUi, revokePreviewUrls } from './attachments.js';
import { hideError } from './ui.js';
import { updateLivePreview } from './email.js';
import { collectIniciais } from './collectors.js';
import { updateAllFilledClasses } from './filled-state.js';

export function resetForm() {
  // Cancel any pending debounced save before resetting
  cancelDebouncedSave();

  // Reset state
  state.equipamentos = createDefaultEquipamentos();
  state.attachments = [];
  state.iniciais = {};
  state.retorno = {};
  state.lastTipoOrdem = '';
  state.status = 'draft';
  state._createdAt = null;
  state._lastSeenUpdatedAt = null;
  state.iniciaisValido = false;

  // Clear all sections
  renderIniciais();
  preencherLiderComTecnico();
  // Sync state from DOM after render (populates state.iniciais with all field keys, empty values)
  collectIniciais();

  // Re-attach tipo-ordem change listener (renderIniciais recreates the element)
  if (DOM.tipoOrdem) {
    DOM.tipoOrdem.addEventListener('change', handleTipoChange);
  }

  // Retorno starts empty (placeholder visible)
  DOM.retornoCampos.innerHTML = '';
  DOM.retornoPlaceholder.style.display = '';
  DOM.retornoInfo.classList.add('hidden');
  DOM.retornoDesc.innerHTML = '—';
  DOM.revisaoCampos.innerHTML = '';

  // Reset equipment control fields
  DOM.instaladoEquip.value = '';
  DOM.retiradoEquip.value = '';
  DOM.secEquipInstalados.classList.add('hidden');
  DOM.secEquipRetirados.classList.add('hidden');

  // Re-render equipment checkboxes (empty state)
  renderEquipamentos();

  // Revoga as URLs de preview antes de descartar a grade (lightbox aberto é preservado).
  revokePreviewUrls();
  DOM.previewGrid.innerHTML = '';

  resetAttachmentUi();
  hideError();
  updateAllFilledClasses();
  clearCurrentUUID();
  updateLivePreview();
}
