---
name: persistence-data-integrity-guide
description: 'Use quando alterar schema do state/registro, db.js, persistence.js, restore.js, reset.js, rascunho, quota, IndexedDB, autosave ou snapshot/status de envio. Sintomas: dado some ao recarregar, anexo não persiste, erro de quota, conflito entre abas. Não use para upload/compressão/PDF — use attachments-pdf-pipeline-guide.'
---

# Guia de Persistência e Integridade de Dados

## Quando usar

- Mudar o formato de `state` (`scripts/state.js`), do registro salvo ou das stores do IndexedDB
- Mexer em `scripts/db.js`, `scripts/persistence.js`, `scripts/pending-draft.js`, `scripts/restore.js` ou `scripts/reset.js`
- Alterar anexos persistidos, compressão na gravação, tratamento de quota, limpeza automática ou rascunho de emergência
- Alterar status do registro (`draft`/`sent`/`changed`), `sentData.snapshot`, `lastAttemptAt` ou fila de gravação do envio

Para a camada de apresentação/uso dos anexos, use `attachments-pdf-pipeline-guide`. Para erros observados em produção, use `debugging-guide`.

## Estrutura atual

- **Banco:** IndexedDB `mail-mvp`, `DB_VERSION = 3` (`scripts/db.js`), stores:
  - `records` — `keyPath: 'uuid'`
  - `attachments` — `keyPath: 'id'` (`${uuid}_${index}`), índice `uuid` (não único)
- **Schema do registro:** `RECORD_SCHEMA_VERSION = 1` (`persistence.js`), gravado em cada save como `schemaVersion`
- **Conexão:** `openDB()` guarda uma conexão única; `onversionchange` fecha a conexão para não bloquear upgrade de outra aba; `onblocked` rejeita com erro pedindo fechar outras abas
- **Chave do registro aberto:** `currentUUID` no localStorage (`scripts/uuid.js`, espelhada em `state.currentUUID` via `state.js`)
- **Rascunho de emergência:** chave `pendingDraft` no localStorage (`scripts/pending-draft.js`)

## Invariantes de `persistence.js`

1. **Gate de gravação:** `saveState()` só coleta e persiste quando `state.iniciaisValido` é verdadeiro (UC + OS preenchidos). `saveStateNow()` também sai se não houver nenhum dado.
2. **Fila única:** todo save passa por `saveChain` (`saveState`/`debouncedSave`) e gravações de envio usam `enqueuePersistence(task)`. Nunca chame `saveRecordAtomic` direto de outro módulo fora dessa fila — um save pode sobrescrever `lastAttemptAt`, `sentData` ou `status`.
3. **Gravação atômica:** `saveRecordAtomic(uuid, data, attachments, options)` grava `records` + `attachments` na mesma transação, com `expectedUpdatedAt` (concorrência otimista). Conflito → lê de novo e tenta até 3 vezes; persistindo → avisa "alterado em outra aba". Se alterações desta aba prevalecerem sobre outra aba, avisa também.
4. **Registro excluído em outra aba:** se o registro já existia nesta aba (tinha `_lastSeenUpdatedAt`) e a leitura volta `null`, **não ressuscitar** o mesmo UUID; avisar, limpar rascunho/UUID e resetar metadados (`handleDeletedElsewhere`).
5. **Falha de leitura:** erro ao ler o registro existente não pode degradar metadados; aborta o save com aviso e preserva o rascunho.
6. **Quota:** em `QuotaExceededError` (nome ou mensagem contendo `quota`), grava só o registro preservando `attachmentCount`/`attachmentsFingerprint` anteriores com `replaceAttachments: false`; nunca apaga anexos salvos. Avisa: "Espaço insuficiente: os anexos novos não foram salvos, mas os anexos anteriores e os dados do formulário foram preservados."
7. **Falha ao serializar anexos:** mantém os anexos anteriores e grava os dados do formulário com aviso; não zera a contagem de anexos.
8. **Chaves legadas:** `keepLegacyKeys()` preserva chaves antigas desconhecidas em `iniciais`/`retorno` (campos/opções removidos do schema). Campos conhecidos seguem o valor atual, inclusive vazio.
9. **Status/snapshot:** `determineRecordStatus()` compara `sentData.snapshot` com o estado atual usando `sortKeysDeep` (ordem de chaves irrelevante); se o snapshot tiver `attachments`, compara também o fingerprint. Registros legados sem snapshot comparam os campos gravados no registro.
10. **Preservação no save:** `sentData` e `lastAttemptAt` vêm do registro existente; um save concorrente durante o fetch não pode apagá-los.
11. **Rascunho síncrono:** `persistPendingDraft()` grava `{ uuid, savedAt, iniciais, retorno, equipamentos }` em localStorage antes do debounce de 1s, cobrindo o fechamento da aba nessa janela. `clearPendingDraft(uuid, upTo)` só limpa se o UUID bater e `savedAt <= upTo`.
12. **Ciclo de vida:** `debouncedSave()` agenda save em 1s; `flushPendingSave()` grava imediatamente no `pagehide`/`visibilitychange` (hidden); `cancelDebouncedSave()` limpa timer e rascunho (usado no reset). O startup lê o rascunho pendente em `app.js`.
13. **Anexos na gravação:** a compactação acontece na escolha (`attachment-processing.js`, fila silenciosa); `serializeAttachments()` ainda passa imagens por `compressImageFile()` (cache compartilhado, então imagens já prontas ≤670 KB passam intactas), converte para base64 e guarda fora do registro, na store `attachments`, incluindo `lastModified` e `source` (assinatura do arquivo original via `attachment-identity.js`) para detectar duplicatas após restaurar. Cache de compressão/serialização usa `WeakMap` e é limpo em rejeição. `restore.js` registra a assinatura de volta e reenfileira o processamento silencioso para anexos restaurados.

## Limpeza e manutenção (`db.js` + `app.js`)

- `deleteRecord(uuid)` apaga o registro e todos os anexos do mesmo `uuid` na mesma transação.
- `getExpiredSentRecords()` lista registros `sent` com mais de **90 dias** (`sentData.sentAt` ou `updatedAt` para legados).
- `offerCleanupOldRecords()` pergunta com `showConfirm` antes de excluir e **nunca** apaga o registro aberto (`state.currentUUID`).
- `cleanupOrphanedAttachments()` remove anexos cujo registro pai não existe; roda no startup sem bloquear.
- Falhas dessas rotinas geram telemetria (`STARTUP_CLEANUP_FAILED`, `RESTORE_FAILED`, `RESTORE_ATTACHMENTS_FAILED`), não quebram o app.

## Checklist — alterar schema/estado

- [ ] Atualizar `createDefaultEquipamentos()`/`state` inicial em `scripts/state.js`
- [ ] Atualizar coletores em `scripts/collectors.js` (`collectIniciais`, `collectRetorno`, `collectEquipamentos`) — `saveState()` sempre recoleta do DOM
- [ ] Atualizar validação (`scripts/validation.js`), `reset.js`, `restore.js`, `email.js` e (se necessário) `persistence.js`
- [ ] Se mudar store/índice/versão: incrementar `DB_VERSION` e adicionar migração idempotente em `onupgradeneeded` (guardando com `objectStoreNames.contains('...')`)
- [ ] Manter `keepLegacyKeys()` para não perder campos antigos ao abrir registros legados
- [ ] Atualizar `tests/helpers/dom-fixture.js` se IDs/estrutura do HTML mudarem
- [ ] Atualizar os testes de `db`, `persistence`, `restore`, `reset` e `state` afetados

## Checklist — alterar autosave/quota/envio

- [ ] Não trocar `debouncedSave()` por `saveState()` direto em handler de input
- [ ] Preservar serialização por `saveChain`/`enqueuePersistence`
- [ ] Em retry/salvamento parcial, nunca reduzir `attachmentCount` nem apagar anexos já guardados
- [ ] Manter `sentData.snapshot` como cópia do que foi enviado (incluindo fingerprint de anexos quando aplicável)
- [ ] Manter `lastAttemptAt` preservado por saves concorrentes
- [ ] Testar cenários de conflito entre abas, quota, rascunho e restore

## Testes de referência

- `tests/db.test.js` — CRUD e transações
- `tests/db-blocked.test.js` — banco bloqueado por outra aba
- `tests/db-versionchange.test.js` — `onversionchange`/upgrade
- `tests/db-maintenance.test.js` — limpeza de 90 dias e anexos órfãos
- `tests/persistence.test.js`, `tests/persistence-flow.test.js`, `tests/persistence-hardening.test.js` — saves, quota, conflitos, snapshots, rascunho
- `tests/restore.test.js`, `tests/reset.test.js`, `tests/state.test.js`, `tests/app-cleanup.test.js`

## Situações a evitar

- ❌ Usar `saveState()` direto em inputs — use `debouncedSave()` (1s) e deixe o flush para `pagehide`/`visibilitychange`
- ❌ Gravar no IndexedDB por fora de `saveState`/`enqueuePersistence` (exceto helpers de teste)
- ❌ Guardar anexos dentro do registro `records` ou gravar arquivo sem compressão
- ❌ Bump de `DB_VERSION` sem migração idempotente no `onupgradeneeded`
- ❌ Apagar anexos existentes quando a serialização ou a quota falhar
- ❌ Limpar `pendingDraft` sem conferir `uuid`/`savedAt` ou usar `localStorage` sem try/catch
- ❌ Excluir registro aberto na limpeza de 90 dias
- ❌ Remover `sortKeysDeep`/snapshot — reordenação de campos passaria a marcar registros como `changed`
- ❌ Ignorar conflito de outra aba e sobrescrever o registro silenciosamente
