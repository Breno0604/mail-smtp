import { DOM, cacheDOM } from './dom.js';
import { state, clearCurrentUUID, setCurrentUUID } from './state.js';
import { saveState, debouncedSave, flushPendingSave } from './persistence.js';
import { iniciaisFields } from './fields.js';
import { renderIniciais } from './iniciais.js';
import {
  getRecord,
  getExpiredSentRecords,
  deleteRecord,
  cleanupOrphanedAttachments,
} from './db.js';
import { applyRecord } from './restore.js';
import { showConfirm, showToast } from './ui.js';
import {
  renderEquipamentos,
  toggleSectionVisibility,
  toggleFieldVisibility,
  updateFieldValue,
} from './equipment.js';
import { handleTipoChange } from './retornos.js';
import {
  handleUploadClick,
  handleFileChange,
  closeLightbox,
  initAnexosInfoPopover,
  renderPreviews,
} from './attachments.js';
import { resetForm } from './reset.js';
import { openSidebar, closeSidebar, initSidebarFilter } from './sidebar.js';
import { sendEmail } from './send.js';
import { updateLivePreview } from './email.js';
import { updateFilledClass, updateAllFilledClasses } from './filled-state.js';
import { initStickyHeaders } from './sticky-headers.js';
import { logClientEvent } from './telemetry.js';
import { readPendingDraft, clearPendingDraft } from './pending-draft.js';
import { lockPortraitOrientation } from './orientation.js';
import { scheduleSendWarmup } from './send-warmup.js';
import { initTecnicos } from './tecnicos.js';
import { initLoginGate, onLoginSuccess } from './login.js';
import { getTecnicoAutenticado } from './auth.js';

window.addEventListener('error', event => {
  if (event?.message || event?.error) {
    logClientEvent('APP_ERROR', {
      action: 'usando o aplicativo',
      message: event.message || event.error?.message,
      errCode: event.error?.name,
    });
  }
});
window.addEventListener('unhandledrejection', event => {
  const reason = event?.reason;
  logClientEvent('APP_ERROR', {
    action: 'usando o aplicativo',
    message: reason?.message || (typeof reason === 'string' ? reason : undefined),
    errCode: reason?.name,
  });
});

/**
 * Verifica se UC e OS estão preenchidos e habilita o auto-save inicial.
 * Quando ambos estão preenchidos, seta iniciaisValido = true e dispara saveState().
 */
export async function checkInitialPersistence() {
  const ucPreenchido = state.iniciais.uc && state.iniciais.uc.trim() !== '';
  const osPreenchido = state.iniciais.os && state.iniciais.os.trim() !== '';

  if (ucPreenchido && osPreenchido && !state.iniciaisValido) {
    state.iniciaisValido = true;
    await saveState();
  }
}

function mergePendingDraft(record, draft = readPendingDraft()) {
  if (!draft || draft.uuid !== record.uuid) return record;
  const recordUpdatedAt = Date.parse(record.updatedAt || '') || 0;
  if (!(Number(draft.savedAt) > recordUpdatedAt)) return record;

  const isPlainObject = value =>
    Boolean(value) && typeof value === 'object' && !Array.isArray(value);

  return {
    ...record,
    iniciais: { ...(record.iniciais || {}), ...(draft.iniciais || {}) },
    retorno: isPlainObject(draft.retorno) ? draft.retorno : record.retorno,
    equipamentos: isPlainObject(draft.equipamentos) ? draft.equipamentos : record.equipamentos,
    tipoOrdem:
      draft.iniciais?.['tipo-ordem'] !== undefined
        ? draft.iniciais['tipo-ordem']
        : record.tipoOrdem,
  };
}

/**
 * Retoma um registro salvo pelo UUID em state.currentUUID.
 * Mantido para restauração explícita; a abertura padrão inicia em registro novo
 * (exceto quando há rascunho pendente no startup).
 * @returns {Promise<boolean>} `true` se o registro foi aplicado ao formulário.
 */
export async function restoreLastRecord() {
  const uuid = state.currentUUID;
  if (!uuid) return false;

  let record = null;
  try {
    record = await getRecord(uuid);
  } catch (err) {
    console.error('restoreLastRecord error:', err);
    logClientEvent('RESTORE_FAILED', {
      action: 'abrindo o último registro salvo',
      message: err?.message,
      errCode: err?.name,
    });
    // Erro transitório não apaga o vínculo salvo: só limpa em memória para
    // tentar de novo no próximo carregamento.
    state.currentUUID = '';
    return false;
  }

  if (!record) {
    // Registro inexistente: descarta rascunho órfão do mesmo UUID.
    clearPendingDraft(uuid);
    clearCurrentUUID();
    return false;
  }

  const draft = readPendingDraft();
  const recordToApply = mergePendingDraft(record, draft);

  try {
    await applyRecord(recordToApply);
  } catch (err) {
    console.error('restoreLastRecord error:', err);
    logClientEvent('RESTORE_FAILED', {
      action: 'restaurando os dados do registro',
      message: err?.message,
      errCode: err?.name,
    });
    state.currentUUID = '';
    return false;
  }

  if (recordToApply !== record) {
    let saved = true;
    try {
      saved = await saveState();
    } catch (err) {
      saved = false;
      console.error('saveState after pending draft restore error:', err);
    }
    if (!saved) {
      logClientEvent('RESTORE_FAILED', {
        action: 'salvando o rascunho recuperado ao abrir o aplicativo',
      });
    }
  } else if (draft && draft.uuid === record.uuid) {
    // Rascunho obsoleto (não mais novo que o registro): descarta para não
    // reprocessar/reabrir o mesmo registro antigo a cada carregamento.
    clearPendingDraft(record.uuid);
  }
  return true;
}

/**
 * Ações destrutivas só podem rodar com sessão em cache e o app na tela:
 * a tela de login nunca pode ficar atrás de um modal aberto.
 */
function isAuthenticatedViewVisible() {
  if (!getTecnicoAutenticado()) return false;
  if (DOM.appContainer?.hidden) return false;
  if (DOM.loginScreen && !DOM.loginScreen.hidden) return false;
  return true;
}

/**
 * Oferece remover envios com mais de 90 dias. A remoção é destrutiva, então
 * depende de confirmação explícita; o registro aberto nunca é removido.
 */
export async function offerCleanupOldRecords() {
  if (!isAuthenticatedViewVisible()) return;

  const expired = await getExpiredSentRecords();
  // A sessão pode expirar durante a leitura: revalida antes do modal destrutivo.
  if (!isAuthenticatedViewVisible()) return;

  const removable = expired.filter(record => record.uuid !== state.currentUUID);
  if (removable.length === 0) return;

  const confirmed = await showConfirm(
    `Existem ${removable.length} envio(s) com mais de 90 dias. Remover para liberar espaço?`,
    'Remover',
    { title: 'Remover envios antigos', destructive: true }
  );
  if (!confirmed) return;
  // Confirmação pode ficar aberta enquanto a sessão cai: não apaga sem sessão.
  if (!isAuthenticatedViewVisible()) return;

  let removed = 0;
  for (const record of removable) {
    try {
      await deleteRecord(record.uuid);
      removed += 1;
    } catch (err) {
      console.error('offerCleanupOldRecords delete error:', err);
    }
  }
  if (removed > 0) {
    showToast(`${removed} envio(s) removido(s).`, true);
  }
  if (removed < removable.length) {
    showToast(`Não foi possível remover ${removable.length - removed} envio(s) antigo(s).`, false);
  }
}

let cleanupOffered = false;

/**
 * Oferece a limpeza de envios antigos apenas com o app autenticado e visível:
 * o modal é destrutivo e não pode aparecer sobre a tela de login.
 * Roda no máximo uma vez por carregamento (startup ou login bem-sucedido).
 */
function offerStartupCleanup() {
  if (cleanupOffered) return;
  if (!isAuthenticatedViewVisible()) return;
  cleanupOffered = true;
  offerCleanupOldRecords().catch(err => {
    console.error('offerCleanupOldRecords error:', err);
    logClientEvent('STARTUP_CLEANUP_FAILED', {
      action: 'limpando registros antigos ao abrir o aplicativo',
      message: err?.message,
      errCode: err?.name,
    });
  });
}

onLoginSuccess(offerStartupCleanup);

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'tel', 'url', 'email', 'password']);

/**
 * Somente inputs textuais e textarea aceitam uppercase em tempo real e seleção.
 * Checkbox/radio/number/date/time/file etc. não têm seleção e não devem ser alterados.
 */
function isTextualField(el) {
  if (el.tagName === 'TEXTAREA') return true;
  return el.tagName === 'INPUT' && TEXT_INPUT_TYPES.has(el.type);
}

/**
 * Converte o valor digitado para maiúsculas preservando a posição do cursor.
 * Não toca em campos não textuais.
 */
function uppercaseTextValue(el) {
  if (!isTextualField(el)) return;

  const start = el.selectionStart;
  const end = el.selectionEnd;
  const upperValue = el.value.toUpperCase();
  if (upperValue === el.value) return;

  el.value = upperValue;
  const supportsSelection = start !== null && end !== null;
  if (document.activeElement === el && supportsSelection) {
    el.setSelectionRange(start, end);
  }
}

function initEvents() {
  DOM.btnEnviar.addEventListener('click', sendEmail);

  DOM.btnNovoForm.addEventListener('click', async () => {
    const hadValidRecord = state.iniciaisValido;
    if (hadValidRecord) {
      const saved = await saveState();
      // Falha já foi avisada pelo save: mantém o formulário para não perder dados.
      if (!saved) return;
    }
    resetForm();
    updateAllFilledClasses();
    if (hadValidRecord) {
      showToast('Registro anterior salvo. Novo formulário aberto.', true);
    }
  });

  DOM.tipoOrdem.addEventListener('change', handleTipoChange);

  // Equipment control fields
  DOM.instaladoEquip.addEventListener('change', () => {
    toggleSectionVisibility('instalados');
    debouncedSave();
    updateLivePreview();
  });

  DOM.retiradoEquip.addEventListener('change', () => {
    toggleSectionVisibility('retirados');
    debouncedSave();
    updateLivePreview();
  });

  DOM.fileUploadBtn.addEventListener('click', handleUploadClick);
  DOM.fileInput.addEventListener('change', handleFileChange);
  initAnexosInfoPopover();

  // Fecha o teclado virtual antes do envio (o clique no botão continua normal).
  DOM.btnEnviar.addEventListener('pointerdown', () => {
    const active = document.activeElement;
    if (!active) return;
    const tag = active.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') active.blur();
  });

  DOM.lightboxClose.addEventListener('click', closeLightbox);
  DOM.lightbox.addEventListener('click', e => {
    if (e.target === DOM.lightbox) closeLightbox();
  });

  DOM.hamburger.addEventListener('click', () => {
    openSidebar();
  });
  DOM.sidebarOverlay.addEventListener('click', closeSidebar);
  DOM.sidebarClose.addEventListener('click', closeSidebar);

  /**
   * Sync a DOM element's value to state.iniciais if it matches an iniciais field
   */
  function syncIniciaisField(el) {
    const field = iniciaisFields.find(f => f.nome === el.id);
    if (field) {
      state.iniciais[field.nome] = el.value;
    }
  }

  function handleFieldChange(e) {
    const target = e.target;
    if (target.tagName !== 'INPUT' && target.tagName !== 'SELECT' && target.tagName !== 'TEXTAREA')
      return;

    // Converte o valor digitado para upperCase em tempo real (apenas campos textuais)
    uppercaseTextValue(target);

    updateFilledClass(target);
    syncIniciaisField(target);
    debouncedSave();
    updateLivePreview();
    if (target.id === 'uc' || target.id === 'os') {
      checkInitialPersistence();
    }
  }

  document.addEventListener('input', handleFieldChange);
  document.addEventListener('change', handleFieldChange);

  document.addEventListener('pointerdown', e => {
    if (
      e.target.tagName !== 'INPUT' &&
      e.target.tagName !== 'SELECT' &&
      e.target.tagName !== 'TEXTAREA' &&
      e.target.tagName !== 'BUTTON'
    ) {
      document.activeElement?.blur();
    }
  });

  // Equipment checkboxes (delegated)
  document.addEventListener('change', e => {
    if (e.target.classList.contains('equip-checkbox')) {
      const tipo = e.target.getAttribute('data-tipo');
      const equipKey = e.target.getAttribute('data-equip');
      toggleFieldVisibility(tipo, equipKey, e.target.checked);
      updateLivePreview();
    }
  });

  // Equipment input fields (delegated)
  document.addEventListener('input', e => {
    if (e.target.matches('#campos-instalados input, #campos-retirados input')) {
      const tipo = e.target.getAttribute('data-tipo');
      const equipKey = e.target.getAttribute('data-equip');
      updateFieldValue(tipo, equipKey, e.target.value);
      updateLivePreview();
    }
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  lockPortraitOrientation();
  cacheDOM();
  initSidebarFilter();
  initLoginGate();

  // Solicita armazenamento persistente (protege contra limpeza automática do
  // navegador) sem bloquear a abertura: rejeição/erro é ignorado.
  try {
    navigator.storage?.persist?.()?.catch?.(() => {});
  } catch {
    // Fire-and-forget: nunca impede renderização/eventos/restauração.
  }

  renderIniciais();
  renderEquipamentos();
  initEvents();

  // Sem rascunho pendente abre em registro novo; com rascunho, tenta recuperar
  // o registro salvo daquele rascunho (histórico fica no menu de registros).
  const draft = readPendingDraft();
  let restored = false;
  if (draft) {
    if (state.currentUUID !== draft.uuid) setCurrentUUID(draft.uuid);
    restored = await restoreLastRecord();
  }
  if (!restored) {
    resetForm();
  }
  renderPreviews();
  updateAllFilledClasses();
  scheduleSendWarmup();
  initTecnicos();
  initStickyHeaders();

  offerStartupCleanup();
  cleanupOrphanedAttachments().catch(err => {
    console.error('cleanupOrphanedAttachments error:', err);
    logClientEvent('STARTUP_CLEANUP_FAILED', {
      action: 'limpando anexos sem registro ao abrir o aplicativo',
      message: err?.message,
      errCode: err?.name,
    });
  });

  // Garante que a última edição pendente seja gravada ao sair/esconder a aba.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPendingSave();
  });
  window.addEventListener('pagehide', () => {
    flushPendingSave();
  });

  // Keep focused input visible when Android virtual keyboard opens
  let scrollRafId = null;
  let scrollTimerId = null;
  window.visualViewport?.addEventListener('resize', () => {
    const focused = document.activeElement;
    if (!focused || focused === document.body) return;
    const tag = focused.tagName;
    if (tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA') return;
    if (scrollRafId !== null && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(scrollRafId);
      scrollRafId = null;
    }
    if (scrollTimerId !== null) {
      clearTimeout(scrollTimerId);
      scrollTimerId = null;
    }
    const scrollToField = () => {
      scrollRafId = null;
      scrollTimerId = null;
      if (document.activeElement !== focused) return;
      if (typeof focused.scrollIntoView !== 'function') return;
      focused.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    if (typeof window.requestAnimationFrame === 'function') {
      scrollRafId = window.requestAnimationFrame(scrollToField);
    } else {
      scrollTimerId = setTimeout(scrollToField, 100);
    }
  });
});
