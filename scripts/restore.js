import { DOM } from './dom.js';
import { state, setCurrentUUID, createDefaultEquipamentos } from './state.js';
import { renderIniciais } from './iniciais.js';
import { iniciaisFields } from './fields.js';
import { renderRetorno, setRetornoData, handleTipoChange } from './retornos.js';
import { renderEquipamentos } from './equipment.js';
import {
  renderPreviews,
  updateFileCount,
  processAttachmentsInBackground,
  clearSelectionNotices,
} from './attachments.js';
import { hideError } from './ui.js';
import { base64ToBlob, ensureSelectOption } from './utils.js';
import { getAttachmentsByUuid } from './db.js';
import { updateLivePreview } from './email.js';
import { collectIniciais, collectRetorno } from './collectors.js';
import { updateAllFilledClasses } from './filled-state.js';
import { logClientEvent } from './telemetry.js';
import { registerSourceSignature } from './attachment-identity.js';

/**
 * Convert serialized attachments (base64) to File objects.
 * Used during record restore for both v2 (inline) and v3 (store) formats.
 */
function filesFromAttachments(list) {
  return list.map(att => {
    const blob = base64ToBlob(att.data, att.type);
    const lastModified = Number.isFinite(att.lastModified) ? att.lastModified : 0;
    const file = new File([blob], att.name, { type: att.type, lastModified });
    if (att.source) registerSourceSignature(file, att.source);
    return file;
  });
}

/**
 * Normaliza valores legados de `iniciais` para o schema atual.
 * `notificado` antigo guardava "NÃO" (com acento); o select atual usa "NAO".
 */
function normalizeLegacyIniciais(iniciais) {
  const normalized = structuredClone(iniciais || {});
  if (normalized.notificado === 'NÃO') normalized.notificado = 'NAO';
  return normalized;
}

/**
 * Aplica um registro ao formulário, restaurando todos os campos.
 * Suporta migração transparente:
 * - Formato antigo (v2): anexos inline em record.attachments[]
 * - Formato novo (v3): anexos em store separado, buscados por UUID
 */
export async function applyRecord(record) {
  if (!record?.uuid) return;

  // Carrega/converte os anexos ANTES de mutar qualquer estado: se falhar, o
  // formulário atual permanece intacto (nunca cai para uma lista vazia que
  // apagaria os anexos salvos no próximo save). Anexos legados inline são
  // síncronos, preservando os efeitos imediatos para quem não aguarda a promise.
  let restoredAttachments;
  try {
    if (record.attachments && Array.isArray(record.attachments) && record.attachments.length > 0) {
      restoredAttachments = filesFromAttachments(record.attachments);
    } else if (record.attachmentCount > 0 || record.attachments === undefined) {
      const storedAttachments = await getAttachmentsByUuid(record.uuid);
      restoredAttachments = filesFromAttachments(storedAttachments);
    } else {
      restoredAttachments = [];
    }
  } catch (err) {
    console.error('Erro ao buscar anexos do store:', err);
    logClientEvent('RESTORE_ATTACHMENTS_FAILED', {
      action: 'carregando os anexos do registro',
      message: err?.message,
      errCode: err?.name,
    });
    throw err;
  }

  // Registros legados guardam o tipo apenas em iniciais['tipo-ordem'].
  const tipoOrdem = record.tipoOrdem || record.iniciais?.['tipo-ordem'] || '';

  setCurrentUUID(record.uuid);
  state.iniciaisValido = true;

  // Handle migration from old array format; partial objects (legacy records)
  // are merged over the defaults so nested keys are never undefined.
  const incomingEquip = record.equipamentos;
  if (!incomingEquip || Array.isArray(incomingEquip)) {
    state.equipamentos = createDefaultEquipamentos();
  } else {
    const defaults = createDefaultEquipamentos();
    state.equipamentos = {
      ...defaults,
      ...incomingEquip,
      instalados: { ...defaults.instalados, ...(incomingEquip.instalados || {}) },
      retirados: { ...defaults.retirados, ...(incomingEquip.retirados || {}) },
      checkboxes: {
        instalados: {
          ...defaults.checkboxes.instalados,
          ...(incomingEquip.checkboxes?.instalados || {}),
        },
        retirados: {
          ...defaults.checkboxes.retirados,
          ...(incomingEquip.checkboxes?.retirados || {}),
        },
      },
    };
  }
  state.lastTipoOrdem = tipoOrdem;
  state.iniciais = normalizeLegacyIniciais(record.iniciais);
  // Sem tipo não existe grupo de retorno renderizado: espelha o collectRetorno().
  state.retorno = tipoOrdem ? structuredClone(record.retorno || {}) : {};
  state._createdAt = record.createdAt;
  state.status = record.status || 'draft';
  // Baseline para detectar alterações feitas por outra aba (P7).
  state._lastSeenUpdatedAt = record.updatedAt || null;

  state.attachments = restoredAttachments;

  // Avisos da seleção anterior e erro do topo não valem para o novo registro.
  clearSelectionNotices();
  hideError();

  // Suprime a transição dos labels enquanto os valores restaurados são aplicados.
  const root = document.documentElement;
  root.classList.add('is-restoring');
  try {
    // ── Render Início ─────────────────────────────────────────────────────
    renderIniciais();

    // Re-attach tipo-ordem listener (renderIniciais recria o elemento)
    if (DOM.tipoOrdem) {
      DOM.tipoOrdem.addEventListener('change', handleTipoChange);
    }

    if (record.iniciais) {
      iniciaisFields.forEach(field => {
        const el = document.getElementById(field.nome);
        const val = state.iniciais[field.nome];
        if (el && val != null && val !== '') {
          ensureSelectOption(el, val);
          el.value = val;
        }
      });
    }

    if (tipoOrdem && DOM.tipoOrdem) {
      ensureSelectOption(DOM.tipoOrdem, tipoOrdem);
      DOM.tipoOrdem.value = tipoOrdem;
    }

    // ── Render Retorno ────────────────────────────────────────────────────
    // Sempre renderiza: sem tipo, renderRetorno limpa os containers e mostra o placeholder.
    renderRetorno();
    if (tipoOrdem) {
      setRetornoData(record.retorno);
      collectRetorno();
    }

    // ── Render Equipamentos ───────────────────────────────────────────────
    renderEquipamentos();

    // Restore control select values and show/hide sections
    // (State is already correct from record, just sync DOM visibility)
    if (state.equipamentos.instaladoEquip === 'SIM') {
      DOM.instaladoEquip.value = 'SIM';
      DOM.secEquipInstalados.classList.remove('hidden');
    } else {
      DOM.instaladoEquip.value = state.equipamentos.instaladoEquip || '';
      DOM.secEquipInstalados.classList.add('hidden');
    }

    if (state.equipamentos.retiradoEquip === 'SIM') {
      DOM.retiradoEquip.value = 'SIM';
      DOM.secEquipRetirados.classList.remove('hidden');
    } else {
      DOM.retiradoEquip.value = state.equipamentos.retiradoEquip || '';
      DOM.secEquipRetirados.classList.add('hidden');
    }

    updateAllFilledClasses();
  } finally {
    // Força o cálculo dos estilos finais com a transição desligada e reativa.
    void root.offsetHeight;
    root.classList.remove('is-restoring');
  }

  // ── Render Anexos ───────────────────────────────────────────────────────
  if (state.attachments.length > 0) processAttachmentsInBackground();
  renderPreviews();
  updateFileCount();

  // ── Sync state from DOM to normalize field names ──────────────────────────
  collectIniciais();

  // ── Atualizar preview do email ────────────────────────────────────────────
  updateLivePreview();
}
