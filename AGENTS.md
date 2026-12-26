# Mail MVP — AGENTS.md

## Always-on skills

- **clean-code-principles** (`.opencode/skills/clean-code-principles/`): planning, modularity, dependencies and clean code — load **always** before any code change

## Conditional skills

Todas ficam em `.opencode/skills/<nome>/SKILL.md`:

- **retorno-fields-guide**: load **before** any task involving adding, modifying, or creating retorno fields for Tipos de Ordem. Triggered by mentions of "campos de retorno", "novos campos", "Tipo de Ordem", or references to `dados_projeto/tipos_ordem_template.xlsx` (planilha parcial e desatualizada — o código é a fonte de verdade).
- **order-types-guide**: adicionar um NOVO Tipo de Ordem ao dropdown de `tipo-ordem`/registrar novo tipo de serviço ("novo tipo de ordem").
- **debugging-guide**: usuário reporta bug, comportamento inesperado, regressão ou teste falhando.
- **feature-development-guide**: feature nova (seção, componente, validação, store IndexedDB, event listener, API) que não se encaixa nas skills específicas.
- **ui-text-guide**: mudar texto visível na UI (labels, placeholders, mensagens, modais, botões, títulos, estados vazios).
- **email-composition-guide**: alterar assunto, corpo, template, placeholder, variante ou formatação do e-mail enviado.
- **pwa-offline-release-guide**: adicionar/remover script, CSS, ícone ou arquivo público; alterar `sw.js`, cache offline, manifest, `netlify.toml`/`prepare-publish.cjs` ou preparar release.
- **persistence-data-integrity-guide**: alterar schema/state, `db.js`, `persistence.js`, `restore.js`, `reset.js`, rascunho, quota, limpeza de registros ou snapshot/status de envio.
- **alerting-observability-guide**: criar/alterar código de erro ou evento, telemetria, alertas, cooldowns, mensagens de alerta ou logs estruturados.
- **ui-design-system-mobile-guide**: criar/ajustar componente visual, CSS/layout, responsividade, área de toque, popover, cabeçalho fixo, modo retrato ou classe Tailwind estática.
- **attachments-pdf-pipeline-guide**: alterar upload/tipos aceitos, compressão de imagem/PDF, pré-visualização/lightbox, limites de anexo ou preparo de anexos para envio.
- **skill-auditor**: auditar, corrigir e sincronizar as demais skills após mudanças arquiteturais relevantes, criação/remoção de skill, conflito entre skill e código ou padrão recorrente de erro da IA.
- **pipeline-orquestrador**: atuando como orquestrador delegando tarefas independentes/paralelas para subagentes.
- **pipeline-subagente**: executando uma task delegada pelo orquestrador (autodescoberta de contexto do projeto).

## Stack

- Frontend: vanilla HTML/CSS/JS (ES6 modules), Tailwind CSS (static), no bundler
- Backend: Netlify Functions (CommonJS) em `netlify/functions/`: `send.cjs` (envio de e-mail com nodemailer), `validate-coordinates.cjs` (validação de coordenadas), `report.cjs` (relatos de alertas do cliente), `alert-background.cjs` (alertas do servidor), `alerting.cjs` (throttle/envio de alertas) e `alert-messages.cjs` (textos dos alertas)
- Persistence: IndexedDB (`mail-mvp` DB v3: stores `records` e `attachments`) + localStorage (UUID do registro aberto, rascunho pendente e marcas de deduplicação da telemetria)
- Tests: Vitest + jsdom, 58 arquivos de teste em `tests/` (878 testes no total)
- Deploy: merge to `main` → Netlify auto-deploys (`npm install` runs on build)

## Dev workflow

- **Local server required**: ES6 modules fail on `file://`. Run `npx netlify dev` (starts dev server + function emulator at localhost)
- **No bundler, no hot reload** — edit files then refresh browser
- **Test commands**: `npm test` (all), `npx vitest run tests/FILE.test.js` (single). No PowerShell desta máquina, use `npm.cmd`/`npx.cmd` se a política de execução bloquear os scripts `.ps1`.
- **Email sending is mocked in tests**: `tests/send.test.js` mocks `fetch` and `tests/send-backend.test.js` calls the function handler directly with a mocked nodemailer — no real SMTP in CI.
- **Test setup** (`tests/setup.js`) mocks canvas, crypto, URL and Image; the real DOM is built per suite by `tests/helpers/dom-fixture.js` (mirrors `index.html`).
- **Change workflow (mandatory)**: never commit or push directly to `main`. For every change (code, docs, config): create a branch (`git switch -c <name>`), commit, push (`git push -u origin <name>`), open a PR, and merge only after CI (`lint-and-test`) passes. `main` is protected on GitHub (admins included). Netlify auto-deploys after the merge.
- **Husky pre-commit**: Auto-bumps `CACHE_NAME` in `sw.js` when static assets (JS/CSS/HTML) change. Runs on `git commit`.
- **Husky pre-push**: runs `npm test` before every push and aborts the push if any test fails. Never bypass with `--no-verify`.

## PowerShell Rules (Windows 5.1)

**Este projeto roda em PowerShell 5.1 — não bash/zsh.**

| ❌ Proibido      | ✅ Correto                               |
| ---------------- | ---------------------------------------- |
| `cmd1 && cmd2`   | `cmd1; if ($?) { cmd2 }`                 |
| `cmd1 \|\| cmd2` | `cmd1; if (-not $?) { cmd2 }`            |
| `head -n N`      | `Select-Object -First N`                 |
| `grep "pat"`     | `Select-String "pat"` ou `findstr "pat"` |
| `chmod +x`       | `git update-index --chmod=+x`            |
| `timeout N cmd`  | Evite / use `Start-Job`                  |
| `\` escape       | `` ` `` (acento grave)                   |

- Separador: `;` (sequencial), `; if ($?)` (condicional sucesso), `; if (-not $?)` (condicional falha)
- Strings: `"interpola $var"`, `'literal'`
- Caminhos com espaço: `"C:\pasta\arquivo"`

## Key conventions an agent might miss

- **DOM cache** (`scripts/dom.js`): All static DOM lookups happen once in `cacheDOM()`. Import `DOM` from `dom.js`; `getElementById` só para campos dinâmicos criados após `cacheDOM()` (`validation.js`, `collectors.js`, `equipment.js`, `restore.js`, `retornos.js`, `utils.js`).
- **DOM.tipoOrdem uses a getter** (`scripts/dom.js`): `Object.defineProperty` getter always queries DOM live via `document.getElementById('tipo-ordem')`. This avoids stale references when `renderIniciais()` recreates the element. No manual assignment needed.
- **CACHE_NAME** in `sw.js`: Bump this number every time static assets (HTML, CSS, JS) change. Backend-only changes skip this. **Auto-bumped by Husky pre-commit hook**.
- **Tipo de Ordem names** in `scripts/fields.js` must match **exactly** between `iniciaisFields` dropdown options and `retornoFieldsByTipo` keys.
- **Hidden fields excluded from email**: `collectRetorno()` and `collectAllData()` filter `display: none` fields. `composeEmail()` double-checks field exists in data. Both layers protect against sending hidden field values.
- **Validation skips hidden fields**: `validateSection3` checks `group.style.display === "none"` before validating.
- **Backend env vars (6 required)**: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_TO`. Recipients come from `SMTP_TO` only — not from form.
- **SMTP TLS**: `rejectUnauthorized: false` is intentional (self-signed certs in production).
- **Conditional fields with empty control value**: `updateConditionalFields()` in `retornos.js` hides conditional fields when the control field has no value (placeholder "Selecione"). This prevents conditional fields (including `negado: true`) from showing prematurely (e.g., `motivo_cancelamento_telemedicao` for `TELEMEDIÇÃO MANUTENÇÃO`).
- **Idioma (PT/EN)**: Nomes de domínio/negócio (campos de formulário, labels, conceitos do negócio) em **português**; nomes de infraestrutura/utilitários (funções JS, variáveis de sistema, módulos técnicos) em **inglês**. Ex.: `"nome do campo retorno"` (PT, domínio) vs `collectRetorno()` (EN, infraestrutura).
- **showConfirm pattern** (`ui.js`): `showConfirm(message)` returns `Promise<boolean>`. Used for destructive actions (delete record, re-send, coordinates refresh). Always await it before proceeding.
- **Auto-cleanup** (`db.js`): `getExpiredSentRecords()` lists sent records older than 90 days (fallback to `updatedAt` for legacy records without `sentData`). `offerCleanupOldRecords()` in `app.js` asks for confirmation (`showConfirm`) before deleting them and never deletes the currently open record. `cleanupOrphanedAttachments()` deletes attachments whose parent record no longer exists. Both are fire-and-forget on startup.
- **Keyboard scroll fix** (`app.js`): `visualViewport` resize listener scrolls focused inputs into view on Android keyboards. Uses optional chaining for graceful degradation.
- **Single-flight send** (`send.js`): the `isSending` module guard blocks re-entry synchronously (before any await) and the button is disabled from the start. There is no automatic retry; on `navigator.onLine === false` the catch shows "Sem internet", otherwise an ambiguous failure (fetch throw or non-JSON response) shows the "não foi possível confirmar o envio" message instead of inviting a blind retry. Immediately before `fetch`, `markSendAttempt` persists `lastAttemptAt` (unconfirmed attempt): a reload mid-send leaves it behind, ambiguous failures keep it, and the next send warns via `checkDuplicate` ("Envio não confirmado") instead of silently duplicating; confirmed sends clear it (`updateRecordStatus` sets `lastAttemptAt = null`), as do offline/definitive server-error paths (`clearSendAttempt`). `saveStateNow` preserves `lastAttemptAt` so concurrent saves during the fetch don't wipe it. A `sentData.snapshot` (deep copy of exactly what was emailed) makes the `changed` detection reliable even when the user edits during a slow send: `send.js` computes the final status against the snapshot, and `persistence.js` compares `sentData.snapshot` when present (legacy records without a snapshot fall back to comparing the stored `iniciais`/`retorno`/`equipamentos` fields).

## Non-obvious architecture facts

- **No JS navigation between sections**: All 5 sections are flat in HTML (sec-inicio, sec-retorno, sec-equipamentos, sec-anexos, sec-revisao). No prev/next buttons. Old docs listing `animator.js` and `sectionManager.js` are stale — those files don't exist.
- **IndexedDB schema** (`scripts/db.js`): DB `mail-mvp` v3, two stores — `records` (keyPath: uuid) and `attachments` (keyPath: id, index on uuid). Attachments stored separately since v3. Migration from v2 is transparent in `restore.js`.
- **Attachments persist on every `saveState()`**: `saveState()` always serializes `state.attachments` and saves them atomically via `saveRecordAtomic()` (`persistence.js`). There is no dirty-tracking flag — changing `state.attachments` followed by `saveState()` (or `debouncedSave()`) is sufficient for persistence. No `markAttachmentsDirty()` call needed.
- **saveState guards**: Won't save until UC+OS fields filled (`state.iniciaisValido` flag). Won't save with no data at all.
- **Collectors pattern** (`scripts/collectors.js`): Always use collectors.js to read form data into state (`collectIniciais()`, `collectRetorno()`, `collectEquipamentos()`). Never read DOM directly for data extraction. These are called automatically by `saveState()` and `updateLivePreview()`.
- **Conditional field system** (`retornos.js`): Fields can depend on other fields. Supports string values, arrays, and negation. Parent fields must appear before children in the array (cascading order).
- **Select inputs** get a "Selecione" placeholder `<option>` as first child (in `iniciais.js`).
- **Date in email**: Dates are reversed from YYYY-MM-DD to DD-MM-YYYY inside `composeEmail()` (`scripts/email.js`).
- **Coordinates are manual by default**: the field sits to the right of `municipio` in the same row (`.linha-municipio-coordenadas`), is editable and starts empty on a new form; stored values are kept when opening a record. The ↻ button requests the current location, asks for confirmation only when replacing an existing value, and never overwrites the field on failure (a toast is shown).
- **Coordinates format**: exactly `-3.12345678,-38.41567890` (negative latitude with 1 digit, negative longitude with 2, dot decimals up to 8, single comma, no spaces). `formatCoordinateInput()` (`scripts/utils.js`) inserts `-` before the first typed digit and right after the comma, collapses duplicated signs and skips deletion events so backspace/cursor keep working; the decimal dot is still typed by the user, and the format error appears only on blur or on send. Rule lives in `COORDINATES_PATTERN` (`scripts/utils.js`) + `validateCoordinates()` (`scripts/validation.js`) + the server mirror `netlify/functions/validate-coordinates.cjs`. Sent-snapshot comparisons in `persistence.js` are key-order-insensitive so field reordering never marks records as `changed`.
- **Time fields use an in-app modal**: `hora_inicio`/`hora_fim` are read-only text inputs — clicking or pressing Enter on them opens `openTimePicker()` (`scripts/timepicker.js`), so the native time picker never appears. Empty fields start at the device's current time (rounded to 5 minutes); filled fields load their own value; the field is only updated on "Salvar" (Cancel/Esc/backdrop resolve `null` and keep the previous value).
- **Alertas operacionais** (`telemetry.js`, `send.js`, `alerting.cjs`, `report.cjs`, `alert-background.cjs`): `SEND_SLOW` é somente-log (nunca envia e-mail; o cliente novo nem o envia, e o backend só aceita o código legado para registro). `APP_ERROR` é agrupado por assinatura (`errCode` + mensagem normalizada com até 120 caracteres): cooldown de 12h no servidor (em memória, por instância) e 24h por assinatura no mesmo aparelho; erros diferentes continuam alertando. Os demais códigos mantêm cooldown de 30 min por código e limite global de 5 alertas por hora. `LOG_ONLY_CODES`/`isLogOnlyCode` são a defesa central contra e-mail de códigos somente-log.
- **Conversão para maiúsculas** (`app.js`): `handleFieldChange` só aplica uppercase e `setSelectionRange` em `TEXTAREA` e `INPUT` de tipos textuais; checkbox, radio, number, date, time etc. não têm valor alterado nem seleção de texto.
- **Modo retrato** (`manifest.json`, `orientation.js`, `style.css`): o manifest trava o PWA instalado em `portrait`; no início `lockPortraitOrientation()` tenta `screen.orientation.lock('portrait')` (em aba comum o navegador pode recusar e o erro é ignorado). O overlay de orientação em `style.css` fica como fallback em paisagem real (largura mínima 500px), sem voltar a aparecer quando o teclado encolhe o viewport.
