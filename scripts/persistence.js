// scripts/persistence.js
import { state, setCurrentUUID, clearCurrentUUID } from './state.js';
import { getRecord, saveRecordAtomic } from './db.js';
import { toBase64, fingerprintAttachments } from './utils.js';
import { generateUUID } from './uuid.js';
import { collectIniciais, collectRetorno, collectEquipamentos } from './collectors.js';
import { iniciaisFields, getAllRetornoFieldNames } from './fields.js';
import { showToast } from './ui.js';
import { compressImageFile } from './compress.js';
import { getSourceSignature } from './attachment-identity.js';
import { logClientEvent } from './telemetry.js';
import { savePendingDraft, clearPendingDraft } from './pending-draft.js';

export const RECORD_SCHEMA_VERSION = 1;

const MAX_SAVE_ATTEMPTS = 3;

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

export function comparableJson(value) {
  return JSON.stringify(sortKeysDeep(value));
}

let saveTimer = null;
// Fila de saves: evita que dois saveState concorrentes se sobrescrevam fora de ordem.
let saveChain = Promise.resolve();
// Promessa booleana do último saveState (em voo ou concluído): o flush sem
// timer precisa propagar o resultado real, inclusive falhas de saves diretos.
let lastSavePromise = Promise.resolve(true);

function persistPendingDraft() {
  if (!state.currentUUID || !state.iniciaisValido) return;
  savePendingDraft({
    uuid: state.currentUUID,
    savedAt: Date.now(),
    iniciais: state.iniciais,
    retorno: state.retorno,
    equipamentos: state.equipamentos,
  });
}

/**
 * Persiste o estado atual no IndexedDB.
 * Saves são serializados: o próximo só começa quando o anterior termina,
 * garantindo que o snapshot mais recente seja o último a ser gravado.
 * @returns {Promise<boolean>} `true` quando o estado foi salvo por completo
 *   ou não havia nada a salvar; `false` em falha (leitura, gravação, conflito
 *   persistente, registro excluído em outra aba, anexos não persistidos ou
 *   troca de registro no meio do save).
 */
export function saveState() {
  // Sync state from DOM as safety net (event listeners normally keep state in sync).
  // Feito de forma síncrona para que o estado reflita o DOM imediatamente.
  if (state.iniciaisValido) {
    collectIniciais();
    collectRetorno();
    collectEquipamentos();
    // Rascunho síncrono antes de enfileirar: se a aba fechar antes da gravação,
    // a última edição é recuperável no próximo startup.
    persistPendingDraft();
  }

  const run = () => saveStateNow().catch(() => false);
  const result = saveChain.then(run, run);
  saveChain = result;
  lastSavePromise = result;
  return result;
}

// Serializa escritas de envio (db.js) na mesma fila dos saves: sem isso, um save pode gravar por cima de mark/update e apagar lastAttemptAt/status/sentData.
// A fila interna não guarda rejeição: um erro de uma tarefa não bloqueia as seguintes,
// mas continua chegando ao chamador que aguarda o retorno.
export function enqueuePersistence(task) {
  const result = saveChain.then(task, task);
  saveChain = result.catch(() => {});
  return result;
}

function determineRecordStatus(existing, attachmentsFingerprint) {
  if (!existing) return 'draft';
  if (!existing.sentData) return existing.status || 'draft';

  const curr = comparableJson({
    iniciais: state.iniciais,
    retorno: state.retorno,
    equipamentos: state.equipamentos,
  });
  if (existing.sentData.snapshot) {
    // Compara com exatamente o que foi enviado: confiável mesmo se o
    // usuário editou durante um envio lento (o registro em disco já
    // teria os dados novos, mascarando a edição).
    if (Object.prototype.hasOwnProperty.call(existing.sentData.snapshot, 'attachments')) {
      // Fingerprint atual desconhecido (falha de serialização): compara só
      // os dados do formulário, ignorando anexos para não marcar 'changed' falso.
      if (attachmentsFingerprint == null) {
        const snapshot = existing.sentData.snapshot;
        const snapshotWithoutAttachments = comparableJson({
          iniciais: snapshot.iniciais,
          retorno: snapshot.retorno,
          equipamentos: snapshot.equipamentos,
        });
        return snapshotWithoutAttachments !== curr ? 'changed' : 'sent';
      }
      const currWithAttachments = comparableJson({
        iniciais: state.iniciais,
        retorno: state.retorno,
        equipamentos: state.equipamentos,
        attachments: attachmentsFingerprint,
      });
      return comparableJson(existing.sentData.snapshot) !== currWithAttachments
        ? 'changed'
        : 'sent';
    }
    return comparableJson(existing.sentData.snapshot) !== curr ? 'changed' : 'sent';
  }
  // Legado (sem snapshot): compara com os campos gravados no registro.
  const prev = comparableJson({
    iniciais: existing.iniciais,
    retorno: existing.retorno,
    equipamentos: existing.equipamentos,
  });
  return prev !== curr ? 'changed' : 'sent';
}

async function saveStateNow() {
  // Do not save until UC and OS fields are filled
  if (!state.iniciaisValido) return true;

  // Check if there's any data to save
  const hasData =
    Object.values(state.iniciais).some(v => v && v.trim() !== '') ||
    state.equipamentos.instaladoEquip === 'SIM' ||
    state.equipamentos.retiradoEquip === 'SIM' ||
    state.attachments.length > 0 ||
    state.currentUUID;

  if (!hasData) return true;

  const hadUuidBeforeSave = Boolean(state.currentUUID);

  // Ensure UUID exists
  if (!state.currentUUID) {
    setCurrentUUID(generateUUID());
  }
  // Captura o alvo no início: se o registro for resetado/trocado no meio do
  // save, abortamos em vez de gravar no registro errado (ou com uuid vazio).
  const uuid = state.currentUUID;
  if (!uuid) return false;
  const saveStartedAt = Date.now();
  const isStillCurrent = () => state.currentUUID === uuid;
  // Já havia registro persistido aberto nesta aba? Se sim e a leitura voltar
  // null, ele foi excluído em outra aba — nunca ressuscitar o mesmo uuid.
  const hadPersistedRecord = hadUuidBeforeSave && Boolean(state._lastSeenUpdatedAt);
  const handleDeletedElsewhere = () => {
    showToast('Este registro foi excluído em outra aba e não foi salvo.', false);
    logClientEvent('IDB_FAILED', {
      action: 'salvando o registro excluído em outra aba',
    });
    clearPendingDraft(uuid);
    clearCurrentUUID();
    state._createdAt = null;
    state._lastSeenUpdatedAt = null;
    state.status = 'draft';
  };

  let serializedAttachments = [];
  let serializationFailed = false;
  try {
    serializedAttachments = await serializeAttachments(state.attachments);
  } catch (err) {
    console.error('serializeAttachments error:', err);
    logClientEvent('ATTACHMENTS_SAVE_FAILED', {
      action: 'salvando os anexos do registro',
      message: err?.message,
      errCode: err?.name,
    });
    serializationFailed = true;
    serializedAttachments = [];
    showToast(
      'Não foi possível salvar os anexos. Os dados do formulário foram preservados.',
      false
    );
  }
  if (!isStillCurrent()) return false;
  const attachmentsFingerprint = serializationFailed
    ? null
    : cachedFingerprintAttachments(serializedAttachments);

  let hadConflict = false;

  for (let attempt = 0; attempt < MAX_SAVE_ATTEMPTS; attempt++) {
    if (!isStillCurrent()) return false;

    // 1. Fetch existing record
    let existing = null;
    let readFailed = false;
    try {
      existing = await getRecord(uuid);
    } catch (err) {
      readFailed = true;
      console.error('getRecord in saveState:', err);
      logClientEvent('IDB_FAILED', {
        action: 'salvando o registro (lendo os dados anteriores)',
        message: err?.message,
        errCode: err?.name,
      });
    }
    if (!isStillCurrent()) return false;

    // Falha de leitura não pode degradar metadados (sentData/status/legado):
    // nada grava; o rascunho pendente fica para a próxima tentativa.
    if (readFailed) {
      showToast('Não foi possível salvar o registro. Tente novamente.', false);
      return false;
    }

    if (existing === null && hadPersistedRecord) {
      handleDeletedElsewhere();
      return false;
    }

    const createdAt = resolveCreatedAt(existing);

    // 3. Síntese de outra aba: o registro mudou desde o último save desta aba?
    const changedElsewhere =
      hadConflict ||
      Boolean(
        existing?.updatedAt &&
        state._lastSeenUpdatedAt &&
        existing.updatedAt !== state._lastSeenUpdatedAt
      );

    // Falha de serialização/quota nunca substitui os anexos já salvos.
    const effectiveAttachmentCount = serializationFailed
      ? (existing?.attachmentCount ?? 0)
      : serializedAttachments.length;
    const effectiveAttachmentsFingerprint = serializationFailed
      ? (existing?.attachmentsFingerprint ?? null)
      : attachmentsFingerprint;
    const attachmentsUnchanged = Boolean(
      !serializationFailed &&
      existing &&
      existing.attachmentCount === serializedAttachments.length &&
      (existing.attachmentsFingerprint ?? null) === attachmentsFingerprint
    );

    const recordStatus = determineRecordStatus(
      existing,
      serializationFailed ? null : attachmentsFingerprint
    );
    state.status = recordStatus;

    const data = {
      uuid,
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
      attachmentCount: effectiveAttachmentCount,
      attachmentsFingerprint: effectiveAttachmentsFingerprint,
      sentData: existing?.sentData ?? null,
      // Preserva tentativa de envio pendente: um save concorrente durante o
      // fetch não pode apagar o lastAttemptAt gravado por markSendAttempt.
      lastAttemptAt: existing?.lastAttemptAt ?? null,
    };

    const expectedUpdatedAt = existing?.updatedAt ?? null;
    let outcome;
    let savedData = data;
    let savedWithoutAttachments = false;
    try {
      outcome = await saveRecordAtomic(
        uuid,
        data,
        serializationFailed ? [] : serializedAttachments,
        {
          expectedUpdatedAt,
          replaceAttachments: serializationFailed ? false : !attachmentsUnchanged,
        }
      );
    } catch (err) {
      if (!isStillCurrent()) return false;
      if (!isQuotaError(err)) {
        console.error('saveRecordAtomic error:', err);
        logClientEvent('IDB_FAILED', {
          action: 'salvando o registro',
          message: err?.message,
          errCode: err?.name,
        });
        showToast('Não foi possível salvar. Verifique o espaço livre do navegador.', false);
        return false;
      }
      logClientEvent('IDB_QUOTA', {
        action: 'salvando o registro',
        message: err?.message,
        errCode: err?.name,
      });
      // Quota: grava só o registro, preservando contagem/fingerprint dos
      // anexos já salvos (nunca apaga o que estava no banco).
      savedData = {
        ...data,
        attachmentCount: existing?.attachmentCount ?? 0,
        attachmentsFingerprint: existing?.attachmentsFingerprint ?? null,
      };
      savedWithoutAttachments = true;
      try {
        outcome = await saveRecordAtomic(uuid, savedData, [], {
          expectedUpdatedAt,
          replaceAttachments: false,
        });
      } catch (retryErr) {
        console.error('saveRecordAtomic error (retry sem anexos):', retryErr, err);
        logClientEvent('IDB_FAILED', {
          action: 'salvando o registro sem os anexos',
          message: retryErr?.message,
          errCode: retryErr?.name,
        });
        showToast('Não foi possível salvar. Verifique o espaço livre do navegador.', false);
        return false;
      }
    }
    if (!isStillCurrent()) return false;

    // Mocks legados resolvem `undefined`: tratado como sucesso sem conflito.
    if (outcome?.conflict) {
      if (!outcome.current) {
        handleDeletedElsewhere();
        return false;
      }
      hadConflict = true;
      if (attempt === MAX_SAVE_ATTEMPTS - 1) {
        showToast('Não foi possível salvar: o registro está sendo alterado em outra aba.', false);
        return false;
      }
      continue;
    }

    state._lastSeenUpdatedAt = savedData.updatedAt;
    clearPendingDraft(uuid, saveStartedAt);

    if (savedWithoutAttachments) {
      showToast(
        'Espaço insuficiente: os anexos novos não foram salvos, mas os anexos anteriores e os dados do formulário foram preservados.',
        false
      );
    }
    if (changedElsewhere) {
      showToast('Este registro foi alterado em outra aba. Suas alterações prevaleceram.', false);
    }
    // Dados gravados, mas anexos não persistidos (falha de serialização/quota) = falha parcial.
    return !serializationFailed && !savedWithoutAttachments;
  }
  return false;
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
  // Rascunho síncrono: fecha a janela de perda da última edição (< 1s).
  persistPendingDraft();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveState();
  }, 1000);
}

/**
 * Cancela o debounce e grava imediatamente o que estiver pendente.
 * Usado em pagehide/visibilitychange para não perder a última edição.
 * @returns {Promise<boolean>} resultado do save pendente; sem debounce
 *   agendado, devolve o resultado do último save (em voo ou concluído).
 */
export function flushPendingSave() {
  if (!saveTimer) return lastSavePromise;
  clearTimeout(saveTimer);
  saveTimer = null;
  return saveState();
}

/**
 * Cancel any pending debounced save (e descarta o rascunho pendente).
 */
export function cancelDebouncedSave() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (state.currentUUID) clearPendingDraft(state.currentUUID);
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

// Cache por arquivo já armazenado/comprimido: não reconverte a mesma foto
// entre saves. Em rejeição o cache é limpo para permitir nova tentativa.
const serializedAttachmentCache = new WeakMap();
const attachmentFingerprintCache = new WeakMap();

function cachedFingerprintAttachments(serializedAttachments) {
  if (!serializedAttachments || serializedAttachments.length === 0) return '';
  return serializedAttachments
    .map(entry => {
      let cached = attachmentFingerprintCache.get(entry);
      if (cached === undefined) {
        cached = fingerprintAttachments([entry]);
        attachmentFingerprintCache.set(entry, cached);
      }
      return cached;
    })
    .join('|');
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
      let cached = serializedAttachmentCache.get(storedFile);
      if (!cached) {
        cached = (async () => ({
          name: storedFile.name,
          type: storedFile.type,
          data: await toBase64(storedFile),
          lastModified:
            Number.isFinite(file.lastModified) && file.lastModified > 0
              ? file.lastModified
              : storedFile.lastModified > 0
                ? storedFile.lastModified
                : 0,
          source: getSourceSignature(file),
        }))();
        serializedAttachmentCache.set(storedFile, cached);
        cached.catch(() => {
          if (serializedAttachmentCache.get(storedFile) === cached) {
            serializedAttachmentCache.delete(storedFile);
          }
        });
      }
      return cached;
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
