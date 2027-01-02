export const DB_NAME = 'mail-mvp';
export const DB_VERSION = 3;
export const STORE_RECORDS = 'records';
export const STORE_ATTACHMENTS = 'attachments';

let _db = null;

function openDB() {
  if (_db) return Promise.resolve(_db);

  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;

      // Migração v1→v2: remover store legado
      if (db.objectStoreNames.contains('sent_emails')) {
        db.deleteObjectStore('sent_emails');
      }

      // Store de registros (sempre presente desde v1)
      if (!db.objectStoreNames.contains(STORE_RECORDS)) {
        db.createObjectStore(STORE_RECORDS, { keyPath: 'uuid' });
      }

      // Store de anexos (novo em v3): chave própria `id` (`${uuid}_${index}`) + índice por uuid
      if (!db.objectStoreNames.contains(STORE_ATTACHMENTS)) {
        const attStore = db.createObjectStore(STORE_ATTACHMENTS, { keyPath: 'id' });
        attStore.createIndex('uuid', 'uuid', { unique: false });
      }
    };
    req.onsuccess = () => {
      _db = req.result;
      _db.onclose = () => {
        _db = null;
      };
      // Outra aba pediu upgrade: fecha esta conexão para não travar a migração.
      _db.onversionchange = () => {
        _db.close();
        _db = null;
      };
      resolve(_db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () =>
      reject(new Error('IndexedDB bloqueado por outra aba. Feche as outras abas e recarregue.'));
  });
}

// ── Helpers genéricos ────────────────────────────────────────────────────────

/**
 * Executa fn(store, tx) em uma transação com os stores especificados.
 * Suporta um único nome de store (string) ou array de nomes.
 */
async function withTransaction(stores, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let lastRequestError = null;
    tx.onerror = event => {
      lastRequestError = event?.target?.error || tx.error || lastRequestError;
    };
    tx.onabort = () => {
      reject(tx.error || lastRequestError || new Error('Transação do banco cancelada.'));
    };
    let req;
    try {
      req = fn(tx);
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // transação já encerrada
      }
      reject(err);
      return;
    }
    tx.oncomplete = () => {
      // Se fn retornou um IDBRequest, retornar .result; senão retornar o valor direto
      resolve(req instanceof IDBRequest ? req.result : req);
    };
  });
}

// Compatibilidade: withStore para operações em um único store
async function withStore(mode, fn) {
  return withTransaction(STORE_RECORDS, mode, tx => fn(tx.objectStore(STORE_RECORDS), tx));
}

// ── Records CRUD ─────────────────────────────────────────────────────────────

/**
 * Grava/atualiza um registro diretamente no store 'records' (sem tocar anexos).
 * Não é usado pelo fluxo principal (que usa `saveRecordAtomic`); é o helper de
 * seed usado pelos testes para inserir registros pré-prontos.
 */
export function saveDraft(record) {
  return withStore('readwrite', store => store.put(record));
}

/**
 * Busca um registro pelo UUID.
 * O IDBRequest retornado por store.get() tem seu .result populado quando a transação completa.
 */
export function getRecord(uuid) {
  return withStore('readonly', store => store.get(uuid)).then(result => result || null);
}

/**
 * Busca todos os registros.
 * O IDBRequest retornado por store.getAll() tem seu .result populado quando a transação completa.
 */
export function getAllRecords() {
  return withStore('readonly', store => store.getAll()).then(result => result || []);
}

/**
 * Deleta um registro E seus anexos em transação atômica.
 */
export function deleteRecord(uuid) {
  return withTransaction([STORE_RECORDS, STORE_ATTACHMENTS], 'readwrite', tx => {
    const recordStore = tx.objectStore(STORE_RECORDS);
    const attStore = tx.objectStore(STORE_ATTACHMENTS);

    // Deletar registro principal
    recordStore.delete(uuid);

    // Deletar todos os anexos associados via index
    const index = attStore.index('uuid');
    const cursorReq = index.openCursor(IDBKeyRange.only(uuid));
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
  });
}

/**
 * Persiste uma tentativa de envio ainda não confirmada (antes do fetch).
 * Não altera `updatedAt` (não é uma edição do registro): se a página for
 * recarregada no meio do envio, o próximo clique detecta `lastAttemptAt`
 * e avisa sobre a possível duplicata em vez de reenviar em silêncio.
 */
export function markSendAttempt(uuid) {
  return withStore('readwrite', store => {
    const req = store.get(uuid);
    req.onsuccess = () => {
      const record = req.result;
      if (record) {
        record.lastAttemptAt = new Date().toISOString();
        store.put(record);
      }
    };
    req.onerror = () => {}; // propagado pelo _tx.onerror
    return req;
  });
}

export function clearSendAttempt(uuid) {
  return withStore('readwrite', store => {
    const req = store.get(uuid);
    req.onsuccess = () => {
      const record = req.result;
      if (record) {
        record.lastAttemptAt = null;
        store.put(record);
      }
    };
    req.onerror = () => {}; // propagado pelo _tx.onerror
    return req;
  });
}

export function updateRecordStatus(uuid, sentData, status = 'sent') {
  return withStore('readwrite', (store, _tx) => {
    const req = store.get(uuid);
    req.onsuccess = () => {
      const record = req.result;
      if (record) {
        record.status = status;
        record.sentData = sentData;
        record.updatedAt = new Date().toISOString();
        // Envio confirmado encerra a tentativa pendente.
        record.lastAttemptAt = null;
        store.put(record);
      }
    };
    req.onerror = () => {}; // propagado pelo _tx.onerror
    return req;
  }).then(result => result || null);
}

// ── Attachments CRUD ─────────────────────────────────────────────────────────

/**
 * Substitui todos os anexos de um uuid: apaga os antigos via cursor e insere os novos.
 * Compartilhado por `saveAttachments` e `saveRecordAtomic` para manter as duas
 * transações com o mesmo comportamento.
 */
function replaceAttachments(store, uuid, attachments) {
  const index = store.index('uuid');
  const cursorReq = index.openCursor(IDBKeyRange.only(uuid));
  cursorReq.onerror = () => {}; // erro já propagado por tx.onerror, mas evita "Unhandled error" no console
  cursorReq.onsuccess = () => {
    const cursor = cursorReq.result;
    if (cursor) {
      cursor.delete();
      cursor.continue();
    } else {
      // Cursor terminou — agora inserir novos anexos
      attachments.forEach((att, i) => {
        const stored = {
          id: `${uuid}_${i}`,
          uuid: uuid,
          index: i,
          name: att.name,
          type: att.type,
          data: att.data,
          lastModified: Number.isFinite(att.lastModified) ? att.lastModified : 0,
        };
        // Assinatura do arquivo original (attachment-identity.js), quando registrada.
        if (att.source) stored.source = att.source;
        store.put(stored);
      });
    }
  };
}

/**
 * Salva anexos no store separado.
 * Primeiro deleta anexos antigos do uuid, depois insere os novos.
 * @param {string} uuid - UUID do registro pai
 * @param {Array<{name: string, type: string, data: string, lastModified?: number, source?: object}>} attachments - Anexos serializados
 */
export function saveAttachments(uuid, attachments) {
  return withTransaction(STORE_ATTACHMENTS, 'readwrite', tx => {
    replaceAttachments(tx.objectStore(STORE_ATTACHMENTS), uuid, attachments);
  });
}

/**
 * Salva registro e anexos em uma única transação atômica.
 * Se qualquer operação falhar, tudo é revertido (rollback implícito do IndexedDB).
 *
 * @param {string} uuid - UUID do registro
 * @param {object} record - Dados do registro (colocados no store 'records')
 * @param {Array<{name: string, type: string, data: string, lastModified?: number, source?: object}>} serializedAttachments - Anexos já serializados em base64
 * @param {object} [options]
 * @param {string|null} [options.expectedUpdatedAt] - Quando informado, só grava se o
 *   registro atual tiver exatamente este `updatedAt` (leitura+escrita na mesma
 *   transação); senão nada é gravado e resolve `{ conflict: true, current }`.
 * @param {boolean} [options.replaceAttachments=true] - `false` grava só o registro,
 *   preservando os anexos já salvos.
 * @returns {Promise<{conflict: boolean, current: object|null}>}
 */
export function saveRecordAtomic(uuid, record, serializedAttachments = [], options = {}) {
  const expectedUpdatedAt = options.expectedUpdatedAt ?? null;
  const shouldReplaceAttachments = options.replaceAttachments !== false;
  const outcome = { conflict: false, current: null };

  return withTransaction([STORE_RECORDS, STORE_ATTACHMENTS], 'readwrite', tx => {
    const recordStore = tx.objectStore(STORE_RECORDS);

    const writeRecordAndAttachments = () => {
      recordStore.put(record);
      if (shouldReplaceAttachments) {
        replaceAttachments(tx.objectStore(STORE_ATTACHMENTS), uuid, serializedAttachments);
      }
    };

    if (expectedUpdatedAt == null) {
      writeRecordAndAttachments();
      return outcome;
    }

    const req = recordStore.get(uuid);
    req.onsuccess = () => {
      const current = req.result || null;
      if (!current || current.updatedAt !== expectedUpdatedAt) {
        outcome.conflict = true;
        outcome.current = current;
        return;
      }
      writeRecordAndAttachments();
    };
    req.onerror = () => {}; // propagado pelo tx.onerror
    return outcome;
  });
}

/**
 * Busca todos os anexos de um registro pelo UUID.
 * Formato devolvido: `{ name, type, data, lastModified, source? }`.
 * Registros antigos não têm `lastModified` (fallback 0) nem `source`
 * (assinatura do arquivo original; omitida quando ausente).
 * @param {string} uuid
 * @returns {Promise<Array<{name: string, type: string, data: string, lastModified: number, source?: object}>>}
 */
export function getAttachmentsByUuid(uuid) {
  return withTransaction(STORE_ATTACHMENTS, 'readonly', tx => {
    const store = tx.objectStore(STORE_ATTACHMENTS);
    const index = store.index('uuid');
    return index.getAll(IDBKeyRange.only(uuid));
  }).then(results => {
    if (!results) return [];
    return results
      .sort((a, b) => a.index - b.index)
      .map(({ name, type, data, lastModified, source }) => ({
        name,
        type,
        data,
        lastModified: Number.isFinite(lastModified) ? lastModified : 0,
        ...(source ? { source } : {}),
      }));
  });
}

// ── Cleanup ─────────────────────────────────────────────────────────────────

const RETENTION_DAYS = 90;

/**
 * Registros enviados que já passaram do prazo de retenção.
 * Usa sentData.sentAt; registros enviados no formato antigo (sem sentData)
 * usam updatedAt como referência.
 */
export async function getExpiredSentRecords() {
  const records = await getAllRecords();
  const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;

  return records.filter(record => {
    if (record.status !== 'sent') return false;
    const reference = record.sentData?.sentAt || record.updatedAt;
    if (!reference) return false;
    return new Date(reference).getTime() < cutoff;
  });
}

/**
 * Remove anexos cujo registro pai não existe mais (ex.: falha no meio de um
 * delete ou registros apagados por versões antigas). Devolve quantos removeu.
 */
export async function cleanupOrphanedAttachments() {
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_RECORDS, STORE_ATTACHMENTS], 'readwrite');
    const recordKeysReq = tx.objectStore(STORE_RECORDS).getAllKeys();
    const attStore = tx.objectStore(STORE_ATTACHMENTS);
    let removed = 0;

    tx.oncomplete = () => resolve(removed);
    tx.onerror = () => reject(tx.error);

    recordKeysReq.onsuccess = () => {
      const known = new Set(recordKeysReq.result.map(String));
      const cursorReq = attStore.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) return;
        if (!known.has(String(cursor.value.uuid))) {
          cursor.delete();
          removed++;
        }
        cursor.continue();
      };
    };
  });
}
