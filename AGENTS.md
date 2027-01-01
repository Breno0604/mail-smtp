# Mail MVP — AGENTS.md

## Skills

As skills ficam em `.opencode/skills/<id>/SKILL.md` e são descobertas automaticamente pelo OpenCode; o catálogo e os gatilhos de cada uma estão no próprio `SKILL.md` (`description`). Este bloco define só precedência e combinação:

- Carregue `clean-code-principles` antes de qualquer alteração de código.
- Feature nova: `feature-development-guide` + skill da área (`pwa-offline-release-guide`, `persistence-data-integrity-guide`, `alerting-observability-guide`, `ui-design-system-mobile-guide`, `attachments-pdf-pipeline-guide`).
- Bug/regressão/teste falhando: `debugging-guide` + skill da área quando envolver cache/offline, schema/quota, PDF/anexos ou alertas/telemetria.
- Texto visível: `ui-text-guide`; layout/CSS/toque: `ui-design-system-mobile-guide`.
- Tipo de Ordem novo: `order-types-guide`; campos de tipo existente: `retorno-fields-guide`.
- E-mail principal do formulário: `email-composition-guide`; alertas/logs: `alerting-observability-guide`.
- Auditoria/sincronização de skills: `skill-auditor`.
- Delegação: `pipeline-orquestrador` no orquestrador e `pipeline-subagente` no subagente — skills internas, ocultas do anúncio automático; carregue pelo ID exato quando estiver nesse papel.
- Para forçar uma skill específica no pedido, use `@skill-id`.

IDs disponíveis: `alerting-observability-guide`, `attachments-pdf-pipeline-guide`, `clean-code-principles`, `debugging-guide`, `email-composition-guide`, `feature-development-guide`, `order-types-guide`, `persistence-data-integrity-guide`, `pipeline-orquestrador`, `pipeline-subagente`, `pwa-offline-release-guide`, `retorno-fields-guide`, `skill-auditor`, `ui-design-system-mobile-guide`, `ui-text-guide`.

## Stack

- Frontend: vanilla HTML/CSS/JS (ES6 modules), Tailwind CSS (static), no bundler
- Backend: Netlify Functions (CommonJS) em `netlify/functions/`: `send.cjs` (envio de e-mail com nodemailer), `auth.cjs` (login/sessão por matrícula), `auth-session.cjs` (helpers de sessão), `validate-coordinates.cjs` (validação de coordenadas), `report.cjs` (relatos de alertas do cliente), `alert-background.cjs` (alertas do servidor), `history-background.cjs` (histórico no Sheets em background), `history-sheet.cjs` (monta/envia a linha ao Apps Script), `alerting.cjs` (throttle/envio de alertas) e `alert-messages.cjs` (textos dos alertas)
- Persistence: IndexedDB (`mail-mvp` DB v3: stores `records` e `attachments`) + localStorage (UUID do registro aberto, rascunho pendente, marcas de deduplicação da telemetria e nome do técnico logado `auth_tecnico`)
- Tests: Vitest + jsdom, 66 arquivos de teste em `tests/` (1009 testes no total)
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
- **Validation on send shows one field at a time**: `validateAll()` runs every section validator (all invalid fields get `.error`), then `highlightFirstVisibleError()` (`scripts/validation.js`) keeps only the first invalid visible field marked — focused and scrolled into view — and clears the rest. `#error-msg` (`showError()`) no longer shows a pending-field count; only `attachments.js` writes rejected-file notices there. `addBlurValidation()` clears errors live (equipment control selects and quantity inputs included).
- **Live preview is progressive**: `updateLivePreview()` calls `composeEmail(data, { onlyFilled: true })` and hides `#email-preview` while the result is empty; the sent email and the Sheets history call `composeEmail(data)` without the option and keep every line (`—` / `(NAO PREENCHIDO)` for empty values).
- **Variáveis de ambiente das functions** (lista completa, sem segredos, em `.env.example`): `URL` é preenchida pela própria Netlify; as demais ficam em Netlify → Site configuration → Environment variables:
  - **Envio de e-mail**: `SMTP_HOST`, `SMTP_PORT` (padrão `465`), `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (remetente, precisa ser e-mail válido) e `SMTP_TO` (destinatários). Sem `SMTP_FROM`/`SMTP_TO` válidos o envio responde 500 `CONFIG`. Recipients come from `SMTP_TO` only — not from form — exceto sessão admin (ver abaixo).
  - **Login por matrícula**: `TECNICOS_MATRICULAS` (obrigatória; ausente = ninguém entra) e `SESSION_SECRET` (obrigatória, sem valor padrão: `auth-session.cjs` loga `SESSION_SECRET_MISSING` e não assina nem aceita sessão, então o login responde 500 `AUTH_SESSION_FAILED` e o envio 401 `AUTH_REQUIRED`). **Definir ou trocar `SESSION_SECRET` invalida as sessões já emitidas** — inclusive ao ativar essa exigência, cada técnico precisa entrar de novo com a matrícula uma vez.
  - **Admin**: `MATRICULA_ADMIN` (aceita também `matricula_admin`) e `email_admin` (aceita `EMAIL_ADMIN`; até 3 e-mails válidos).
  - **Alertas e histórico**: `ALERT_KEY` (obrigatória; é a chave do header `x-alert-key` usado por `send.cjs`/`alerting.cjs` para chamar `alert-background.cjs` e `history-background.cjs`, **sem fallback para `SMTP_PASS`**). Sem ela, `notifyServerError()` e `dispatchHistoryRow()` apenas registram log (`ALERT_DISPATCH_FAILED` / `HISTORY_SHEET_FAILED`, `reason: 'missing_config'`, `field: 'ALERT_KEY'`) e as functions background respondem 401 a qualquer chamada; o envio de e-mail não é afetado. `HISTORY_SHEET_URL` e `HISTORY_SHEET_TOKEN` são opcionais (ver `docs/historico-google-sheets.md`).
  - `TECNICOS` alimenta o campo Líder (separado por vírgula; os nomes de `TECNICOS_MATRICULAS` entram sozinhos).
- **Login por matrícula** (`auth.cjs`, `auth-session.cjs`, `scripts/auth.js`, `scripts/login.js`): `TECNICOS_MATRICULAS` guarda uma linha `Nome=matricula` por técnico (4–6 dígitos, zeros à esquerda preservados; também aceita uma linha só com `;`, `,`, espaço ou pares colados, pois o campo secreto da Netlify é de linha única e pode remover quebras ao colar; duplicados/inválidos ignorados; variável ausente = ninguém entra). `POST /api/auth` com `{ matricula }` define o cookie HttpOnly `mail_sessao` (1 ano, renovado no `GET /api/auth`, SameSite=Lax, Secure); a assinatura HMAC é derivada de `SESSION_SECRET` + a matrícula atual, então trocar/remover a matrícula ou o `SESSION_SECRET` invalida as sessões daquela pessoa. `DELETE /api/auth` limpa o cookie. `GET/POST/DELETE` são roteados por `netlify.toml` para `/api/auth`. Rate limit em memória por IP (5 falhas/min → 1 min de bloqueio) + espera de 200 ms na falha; é parcial entre instâncias.
- **Sessão e envio**: `send.cjs` exige sessão válida no POST (401 `AUTH_REQUIRED`, verificado antes de ler o corpo); o GET de saúde/aquecimento, `/api/tecnicos` e `/api/report` continuam públicos. Se a matrícula da sessão for igual a `MATRICULA_ADMIN`, o destinatário vem de `email_admin` (lista válida até 3; vazio/inválido → 500) em vez de `SMTP_TO`. `/api/tecnicos` une `TECNICOS` + nomes de `TECNICOS_MATRICULAS` (dedupe sem diferenciar maiúsculas; a grafia do cadastro de login vence) e nunca expõe matrículas.
- **Gate de login no app** (`scripts/login.js`, `scripts/app.js`, `scripts/iniciais.js`): no `DOMContentLoaded`, `initLoginGate()` roda antes do resto e decide entre mostrar `#login-screen` ou `#app-container` (o app continua inicializando escondido). localStorage guarda só o nome (`auth_tecnico`), nunca a matrícula; sem cache → tela de entrada (login precisa de internet); com cache → abre offline e valida em segundo plano; só 401 desloga, erro de rede mantém. 401 no envio chama `expireSession()` (mantém o formulário e abre a tela de entrada; a tentativa de envio é limpa). O Líder é pré-preenchido no `resetForm()` e após o login via `preencherLiderComTecnico()` apenas se o campo estiver vazio (continua editável; nome fora da lista é adicionado). Logout no menu de registros pede confirmação, limpa o cache, chama `DELETE /api/auth`, faz `resetForm()` e volta para a tela de entrada.
- **Pré-preenchimento e cache de técnicos**: `updateSelectOptions()` (`tecnicos.js`) preserva o valor anterior comparando sem diferenciar maiúsculas/minúsculas; o nome devolvido pelo login é canônico e vem da união de `/api/tecnicos`. A pré-carga offline continua valendo para quem já entrou; login e envio exigem conexão.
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
- **Attachments persist on every `saveState()`**: `saveState()` always serializes `state.attachments` and saves them atomically via `saveRecordAtomic()` (`persistence.js`). There is no dirty-tracking flag - changing `state.attachments` followed by `saveState()` (or `debouncedSave()`) is sufficient for persistence. No `markAttachmentsDirty()` call needed.
- **Silent attachment processing** (`scripts/attachment-processing.js`): images are compressed when chosen, and images/PDFs are silently reduced in the background when the total exceeds 4 MB (one file at a time, yielding to the UI, no spinner/toast/label changes). `send.js` awaits `waitForAttachmentProcessing()` before validating. Limits: 2-12 valid, interface hard cap 24, raw file cap 30 MB, 8 MB per file after compression, 4 MB total after reductions; warnings appear only in `#anexos-limit-warning` / `showAnexosModal` (never the top banner) and only after the queue settles. Duplicate files are ignored silently using the original-file signature (`attachment-identity.js`, persisted as `source`).
- **saveState guards**: Won't save until UC+OS fields filled (`state.iniciaisValido` flag). Won't save with no data at all.
- **Collectors pattern** (`scripts/collectors.js`): Always use collectors.js to read form data into state (`collectIniciais()`, `collectRetorno()`, `collectEquipamentos()`). Never read DOM directly for data extraction. These are called automatically by `saveState()` and `updateLivePreview()`.
- **Conditional field system** (`retornos.js`): Fields can depend on other fields. Supports string values, arrays, and negation. Parent fields must appear before children in the array (cascading order).
- **Select inputs** get a "Selecione" placeholder `<option>` as first child (in `iniciais.js`).
- **Date in email**: Dates are reversed from YYYY-MM-DD to DD-MM-YYYY inside `composeEmail()` (`scripts/email.js`).
- **Coordinates are manual by default**: the field sits to the right of `municipio` in the same row (`.linha-municipio-coordenadas`), is editable and starts empty on a new form; stored values are kept when opening a record. The ↻ button requests the current location, asks for confirmation only when replacing an existing value, and never overwrites the field on failure (a toast is shown).
- **Coordinates format**: exactly `-3.12345678,-38.41567890` (negative latitude with 1 digit, negative longitude with 2, dot decimals up to 8, single comma, no spaces). `formatCoordinateInput()` (`scripts/utils.js`) inserts `-` before the first typed digit and right after the comma, collapses duplicated signs and skips deletion events so backspace/cursor keep working; the decimal dot is still typed by the user, and the format error appears only on blur or on send. Rule lives in `COORDINATES_PATTERN` (`scripts/utils.js`) + `validateCoordinates()` (`scripts/validation.js`) + the server mirror `netlify/functions/validate-coordinates.cjs`. Sent-snapshot comparisons in `persistence.js` are key-order-insensitive so field reordering never marks records as `changed`.
- **Time fields use an in-app modal**: `hora_inicio`/`hora_fim` are read-only text inputs — clicking or pressing Enter on them opens `openTimePicker()` (`scripts/timepicker.js`), so the native time picker never appears. Empty fields start at the device's current time (rounded to 5 minutes); filled fields load their own value; the field is only updated on "Salvar" (Cancel/Esc/backdrop resolve `null` and keep the previous value).
- **Alertas operacionais** (`telemetry.js`, `send.js`, `alerting.cjs`, `report.cjs`, `alert-background.cjs`): `SEND_SLOW` é somente-log (nunca envia e-mail; o cliente novo nem o envia, e o backend só aceita o código legado para registro). `APP_ERROR` é agrupado por assinatura (`errCode` + mensagem normalizada com até 120 caracteres): cooldown de 12h no servidor (em memória, por instância) e 24h por assinatura no mesmo aparelho; erros diferentes continuam alertando. Os demais códigos mantêm cooldown de 30 min por código e limite global de 5 alertas por hora. `LOG_ONLY_CODES`/`isLogOnlyCode` são a defesa central contra e-mail de códigos somente-log.
- **Histórico no Google Sheets** (`send.cjs`, `history-background.cjs`, `history-sheet.cjs`): só após o SMTP confirmar, `send.cjs` despacha a função background com `x-alert-key: ALERT_KEY` (timeout curto, best-effort; sem `ALERT_KEY` só registra `HISTORY_SHEET_FAILED`, `reason: 'missing_config'`); a background grava via Apps Script com timeout de 20 s e sem retry (requisição abortada pode ter gravado e duplicaria a linha). Falha de histórico não muda a resposta do envio.
- **Conversão para maiúsculas** (`app.js`): `handleFieldChange` só aplica uppercase e `setSelectionRange` em `TEXTAREA` e `INPUT` de tipos textuais; checkbox, radio, number, date, time etc. não têm valor alterado nem seleção de texto.
- **Modo retrato** (`manifest.json`, `orientation.js`, `style.css`): o manifest trava o PWA instalado em `portrait`; no início `lockPortraitOrientation()` tenta `screen.orientation.lock('portrait')` (em aba comum o navegador pode recusar e o erro é ignorado). O overlay de orientação em `style.css` fica como fallback em paisagem real (largura mínima 500px), sem voltar a aparecer quando o teclado encolhe o viewport.
