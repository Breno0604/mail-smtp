# Endurecimento da Persistência — Plano de Implementação

> **For agentic workers:** Executar as tarefas em ordem, mantendo os testes verdes ao final de cada uma.

**Goal:** Eliminar os 8 riscos apontados na auditoria de persistência (perda de anexos em falha/quota, corrida exclusão × gravação, vínculo sumindo em erro de leitura, abertura bloqueada por `storage.persist`, conflito entre abas, perda da última edição ao fechar a aba, reprocessamento/reescrita de anexos sem mudança).

**Architecture:** Manter IndexedDB local como fonte de verdade. A gravação de registro+anexos passa a aceitar conferência atômica de `updatedAt` e a opção de não substituir anexos. Rascunho leve síncrono em `localStorage` cobre a janela do debounce. Cache em memória evita reconverter/reescrever anexos inalterados.

**Tech Stack:** vanilla ES modules, IndexedDB, localStorage, Vitest + fake-indexeddb + jsdom.

## Decisões e interfaces

1. **db.js — `saveRecordAtomic(uuid, record, serializedAttachments, options = {})`**
   - `options.expectedUpdatedAt` (string|null): quando informado, a transação lê o registro atual e só grava se `current.updatedAt === expectedUpdatedAt`; senão resolve `{ conflict: true, current }` sem gravar nada.
   - `options.replaceAttachments` (default `true`): quando `false`, grava só o registro (preserva anexos existentes).
   - Retorno: `{ conflict: boolean, current: object|null }` (testes com mock resolvendo `undefined` continuam tratados como sucesso).
2. **persistence.js**
   - Capturar `uuid` e `saveStartedAt` no início de `saveStateNow`; abortar se `state.currentUUID !== uuid` após awaits.
   - `serializeAttachments` com cache `WeakMap` por arquivo armazenado (resultado `{name,type,data}`) e cache de fingerprint por entrada serializada.
   - Campo `attachmentsFingerprint` no registro; se fingerprint e contagem iguais aos existentes, salvar só o registro (`replaceAttachments:false`).
   - Falha de serialização: logar `ATTACHMENTS_SAVE_FAILED`, mostrar toast, gravar só o registro preservando `attachmentCount`/`attachmentsFingerprint` existentes (não apagar anexos).
   - Quota: logar `IDB_QUOTA` e gravar só o registro preservando metadados de anexos existentes.
   - Conflito entre abas: reexecutar leitura+gravação com o registro atualizado (até 3 tentativas); se registro sumiu, avisar e não recriar; ao gravar com `changedElsewhere`, toast atual. Em sucesso limpar rascunho pendente salvo até `saveStartedAt`.
   - `debouncedSave` e `saveState` chamam `persistPendingDraft()` (somente com `currentUUID` e `iniciaisValido`).
3. **scripts/pending-draft.js** (novo)
   - `savePendingDraft({uuid, savedAt, iniciais, retorno, equipamentos})`, `readPendingDraft()`, `clearPendingDraft(uuid?, upTo?)`; todas as operações de `localStorage` com try/catch; JSON inválido retorna `null`.
4. **restore.js**
   - Carregar/converter anexos ANTES de mutar `state`; em erro logar `RESTORE_ATTACHMENTS_FAILED` e lançar erro (sem fallback para lista vazia).
5. **app.js**
   - `navigator.storage.persist()` sem bloquear/rejeitar a inicialização (try/catch + `.catch`), sem await.
   - `restoreLastRecord`: em erro de leitura ou de `applyRecord`, limpar apenas `state.currentUUID` em memória e manter `localStorage` para nova tentativa; só limpar `localStorage` quando o registro realmente não existe.
   - Recuperar rascunho pendente no startup quando `draft.uuid === record.uuid` e `draft.savedAt > Date.parse(record.updatedAt)`, mesclando `iniciais`, `retorno`, `equipamentos` e `tipoOrdem`, aplicar e chamar `saveState()` para persistir/limpar rascunho.
6. **sidebar.js / reset.js**
   - Exclusão passa pela fila de persistência (`enqueuePersistence`) e, se for o registro aberto, cancela debounce antes de excluir; `resetForm` após concluir.
   - `cancelDebouncedSave` limpa rascunho pendente.

## Tarefas

- [x] **Tarefa 1 — Proteção de anexos e quota:** implementar opções em `saveRecordAtomic`, cache/fingerprint em `persistence.js`, fallback record-only; atualizar G4 (`gaps-edge-cases`) para esperar erro na restauração; testes DB/persistence de falha de serialização e quota preservando anexos antigos.
- [x] **Tarefa 2 — Corridas:** exclusão enfileirada em `sidebar.js`, guarda de `uuid` em `saveStateNow`, verificação atômica `expectedUpdatedAt` + retry; testes de conflito entre abas (getRecord obsoleto → retry), registro excluído em outra aba e exclusão do registro aberto durante gravação lenta.
- [x] **Tarefa 3 — Restauração e abertura:** `restore.js` carrega anexos antes de mutar estado; `restoreLastRecord` preserva `localStorage` em erro; `persist()` não bloqueia; testes em `app.test.js` para erro de leitura mantendo UUID, erro de `applyRecord` e falha de `persist()`.
- [x] **Tarefa 4 — Rascunho pendente:** novo `pending-draft.js`, integração em `persistence.js`/`restore`/`app.js`/`reset.js`; testes de gravação do rascunho, recuperação no startup, não recuperação quando mais antigo que o registro e limpeza após gravação.
- [x] **Tarefa 5 — Cache de anexos:** testes de não reconversão entre saves e de não reescrita quando a lista não mudou; rodar suíte completa, lint e formato.

## Critérios de aceite

- Todos os testes existentes e novos passam (`npm test`), lint sem erros.
- Nenhum caminho de falha apaga anexos já salvos; registro excluído não ressurge; erro de leitura não apaga vínculo salvo; `persist()` rejeitado não impede a tela de abrir; conflito entre abas nunca sobrescreve em silêncio; última edição < 1s recuperável; anexos inalterados não são reconvertidos/reescritos.
