// scripts/persistence.js
import { state, setCurrentUUID } from './state.js';
import { getRecord, saveRecordAtomic } from './db.js';
import { toBase64, fingerprintAttachments } from './utils.js';
import { generateUUID } from './uuid.js';
import { collectIniciais, collectRetorno, collectEquipamentos } from './collectors.js';
import { iniciaisFields, getAllRetornoFieldNames } from './fields.js';
import { showToast } from './ui.js';
import { compressImageFile } from './compress.js';
import { logClientEvent } from './telemetry.js';

export const RECORD_SCHEMA_VERSION = 1;

// Compara snapshots independentemente da ordem das chaves (a ordem dos campos
// no DOM pode mudar sem que os dados tenham mudado).
function sortKeysDeep(value) {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === 'object') {
    return Object.keys(value)
      .sort()
      .reduce((sorted, key) => {
        sorted[key] = sortKeysDeep(value[key]);
        return sorted;
      }, {});
  }
  return value;
}

function comparableJson(value) {
  return JSON.stringify(sortKeysDeep(value));
}

let saveTimer = null;
// Fila de saves: evita que dois saveState concorrentes se sobrescrevam fora de ordem.
let saveChain = Promise.resolve();

/**
 * Persiste o estado atual no IndexedDB.
 * Saves são serializados: o próximo só começa quando o anterior termina,
 * garantindo que o snapshot mais recente seja o último a ser gravado.
 */
export function saveState() {
  // Sync state from DOM as safety net (event listeners normally keep state in sync).
  // Feito de forma síncrona para que o estado reflita o DOM imediatamente.
  if (state.iniciaisValido) {
    collectIniciais();
    collectRetorno();
    collectEquipamentos();
  }

  saveChain = saveChain.then(saveStateNow, saveStateNow);
  return saveChain;
}

// Serializa escritas de envio (db.js) na mesma fila dos saves: sem isso, um save pode gravar por cima de mark/update e apagar lastAttemptAt/status/sentData.
export function enqueuePersistence(task) {
  saveChain = saveChain.then(task, task);
  return saveChain;
}

async function saveStateNow() {
  // Do not save until UC and OS fields are filled
  if (!state.iniciaisValido) return;

  // Check if there's any data to save
  const hasData =
    Object.values(state.iniciais).some(v => v && v.trim() !== '') ||
    state.equipamentos.instaladoEquip === 'SIM' ||
    state.equipamentos.retiradoEquip === 'SIM' ||
    state.attachments.length > 0 ||
    state.currentUUID;

  if (!hasData) return;

  // Ensure UUID exists
  if (!state.currentUUID) {
    const uuid = generateUUID();
    setCurrentUUID(uuid);
  }

  // 1. Fetch existing record ONCE
  let existing = null;
  try {
    existing = await getRecord(state.currentUUID);
  } catch (err) {
    console.error('getRecord in saveState:', err);
    logClientEvent('IDB_FAILED', {
      action: 'salvando o registro (lendo os dados anteriores)',
      message: err?.message,
      errCode: err?.name,
    });
  }

  // 2. Resolve createdAt (reuses existing)
  const createdAt = resolveCreatedAt(existing);

  // 3. Síntese de outra aba: o registro mudou desde o último save desta aba?
  const changedElsewhere = Boolean(
    existing?.updatedAt &&
    state._lastSeenUpdatedAt &&
    existing.updatedAt !== state._lastSeenUpdatedAt
  );

  let serializedAttachments;
  try {
    serializedAttachments = await serializeAttachments(state.attachments);
  } catch (err) {
    console.error('serializeAttachments error:', err);
    logClientEvent('ATTACHMENTS_SAVE_FAILED', {
      action: 'salvando os anexos do registro',
      message: err?.message,
      errCode: err?.name,
    });
    serializedAttachments = [];
  }
  const attachmentsFingerprint = fingerprintAttachments(serializedAttachments);

  // 4. Determine status (reuses existing — no more getRecord call)
  let recordStatus = 'draft';
  if (existing) {
    if (existing.sentData) {
      const curr = comparableJson({
        iniciais: state.iniciais,
        retorno: state.retorno,
        equipamentos: state.equipamentos,
      });
      if (existing.sentData.snapshot) {
        if (Object.prototype.hasOwnProperty.call(existing.sentData.snapshot, 'attachments')) {
          const currWithAttachments = comparableJson({
            iniciais: state.iniciais,
            retorno: state.retorno,
            equipamentos: state.equipamentos,
            attachments: attachmentsFingerprint,
          });
          if (comparableJson(existing.sentData.snapshot) !== currWithAttachments) {
            recordStatus = 'changed';
          } else {
            recordStatus = 'sent';
          }
        } else {
          // Compara com exatamente o que foi enviado: confiável mesmo se o
          // usuário editou durante um envio lento (o registro em disco já
          // teria os dados novos, mascarando a edição).
          recordStatus = comparableJson(existing.sentData.snapshot) !== curr ? 'changed' : 'sent';
        }
      } else {
        // Legado (sem snapshot): compara com os campos gravados no registro.
        const prev = comparableJson({
          iniciais: existing.iniciais,
          retorno: existing.retorno,
          equipamentos: existing.equipamentos,
        });
        recordStatus = prev !== curr ? 'changed' : 'sent';
      }
    } else {
      recordStatus = existing.status || 'draft';
    }
  }

  // Keep in-memory state.status in sync with what we're saving
  state.status = recordStatus;

  // Build record from state (single source of truth)
  const data = {
    uuid: state.currentUUID,
    schemaVersion: RECORD_SCHEMA_VERSION,
    status: recordStatus,
    createdAt,
    updatedAt: new Date().toISOString(),
    iniciais: keepLegacyKeys(
      state.iniciais,
      existing?.iniciais,
      iniciaisFields.map(f => f.nome)
    ),
    retorno: keepLegacyKeys(state.retorno, existing?.retorno, getAllRetornoFieldNames()),
    tipoOrdem: state.iniciais['tipo-ordem'] || '',
    equipamentos: state.equipamentos,
    attachmentCount: serializedAttachments.length,
    sentData: existing?.sentData ?? null,
    // Preserva tentativa de envio pendente: um save concorrente durante o
    // fetch não pode apagar o lastAttemptAt gravado por markSendAttempt.
    lastAttemptAt: existing?.lastAttemptAt ?? null,
  };

  try {
    await saveRecordAtomic(state.currentUUID, data, serializedAttachments);
  } catch (err) {
    console.error('saveRecordAtomic error:', err);
    if (isQuotaError(err)) {
      logClientEvent('IDB_QUOTA', {
        action: 'salvando o registro',
        message: err?.message,
        errCode: err?.name,
      });
      await saveWithoutAttachments(data, err);
    } else {
      logClientEvent('IDB_FAILED', {
        action: 'salvando o registro',
        message: err?.message,
        errCode: err?.name,
      });
      showToast('Não foi possível salvar. Verifique o espaço livre do navegador.', false);
    }
    return;
  }

  state._lastSeenUpdatedAt = data.updatedAt;

  if (changedElsewhere) {
    showToast('Este registro foi alterado em outra aba. Suas alterações prevaleceram.', false);
  }
}

/**
 * A quota pode estourar por causa dos anexos. Nesse caso, preserva os dados
 * do formulário gravando o registro sem anexos em vez de perder tudo.
 */
async function saveWithoutAttachments(data, originalError) {
  try {
    await saveRecordAtomic(data.uuid, { ...data, attachmentCount: 0 }, []);
    showToast(
      'Espaço insuficiente: os anexos não foram salvos, mas os dados do formulário foram preservados.',
      false
    );
  } catch (err) {
    console.error('saveRecordAtomic error (retry sem anexos):', err, originalError);
    logClientEvent('IDB_FAILED', {
      action: 'salvando o registro sem os anexos',
      message: err?.message,
      errCode: err?.name,
    });
    showToast('Não foi possível salvar. Verifique o espaço livre do navegador.', false);
  }
}

function isQuotaError(err) {
  return err?.name === 'QuotaExceededError' || err?.message?.includes('quota');
}

/**
 * Preserva chaves que existiam no registro salvo e não fazem parte do schema
 * atual (campos/opções removidos em versões novas). Campos conhecidos seguem o
 * valor atual do formulário — inclusive vazio, para permitir limpar um campo.
 */
function keepLegacyKeys(current, previous, knownNames) {
  const known = new Set(knownNames);
  const legacy = {};
  for (const [key, value] of Object.entries(previous || {})) {
    if (!known.has(key)) legacy[key] = value;
  }
  return { ...legacy, ...current };
}

/**
 * Debounced save (1 second delay)
 */
export function debouncedSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveState();
  }, 1000);
}

/**
 * Cancela o debounce e grava imediatamente o que estiver pendente.
 * Usado em pagehide/visibilitychange para não perder a última edição.
 */
export function flushPendingSave() {
  if (!saveTimer) return saveChain;
  clearTimeout(saveTimer);
  saveTimer = null;
  return saveState();
}

/**
 * Cancel any pending debounced save
 */
export function cancelDebouncedSave() {
  clearTimeout(saveTimer);
  saveTimer = null;
}

/**
 * Resolve createdAt timestamp, reutilizando o do registro existente.
 * @param {object|null} existing - Registro já carregado do IndexedDB
 * @returns {string} ISO timestamp
 */
function resolveCreatedAt(existing) {
  if (state._createdAt) return state._createdAt;

  if (existing?.createdAt) {
    state._createdAt = existing.createdAt;
    return state._createdAt;
  }

  state._createdAt = new Date().toISOString();
  return state._createdAt;
}

/**
 * Serialize File objects to base64 for IndexedDB storage
 * @param {File[]} files - Attachment files
 * @returns {Promise<Array<{name: string, type: string, data: string}>>}
 */
async function serializeAttachments(files) {
  if (files.length === 0) return [];
  return Promise.all(
    files.map(async file => {
      const storedFile = await getStoredFile(file);
      return {
        name: storedFile.name,
        type: storedFile.type,
        data: await toBase64(storedFile),
      };
    })
  );
}

/**
 * Anexos são gravados comprimidos (mesma regra do envio) para reduzir a quota
 * consumida; o cache de compressão vive em compress.js e é compartilhado com o envio.
 */
async function getStoredFile(file) {
  try {
    return await compressImageFile(file);
  } catch (err) {
    console.error('compressImageFile error:', err);
    return file;
  }
}
