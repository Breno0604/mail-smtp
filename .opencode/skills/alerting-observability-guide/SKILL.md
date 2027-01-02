---
name: alerting-observability-guide
description: 'Use quando criar ou alterar código de erro/evento, telemetria, alertas, cooldown, mensagens de alerta ou logs estruturados (telemetry.js, alerting.cjs, report.cjs, alert-background.cjs, SEND_SLOW, APP_ERROR). Não use para o e-mail principal do formulário — use email-composition-guide.'
---

# Guia de Alertas e Observabilidade

## Quando usar

- Adicionar ou renomear um evento em `scripts/telemetry.js` ou um código de erro no backend
- Alterar cooldowns, limite por hora, assinatura de agrupamento ou lista de códigos permitidos/proibidos
- Mexer em `netlify/functions/alerting.cjs`, `alert-messages.cjs`, `report.cjs`, `alert-background.cjs` ou no `reportFailure` de `send.cjs`/outras functions
- Investigar alerta que não chegou, excesso de e-mails de alerta ou log estruturado ausente

Para erro funcional do app (bug de tela, validação, envio), use `debugging-guide`. Para texto do e-mail principal do formulário, use `email-composition-guide`.

## Fluxo ponta a ponta

### Cliente → `/api/report`

- `logClientEvent(code, details)` em `scripts/telemetry.js` é **fire-and-forget**, nunca lança e nunca bloqueia o usuário.
- Só envia se `code` estiver em `CLIENT_CODES` (15 códigos permitidos: `SEND_NETWORK`, `SEND_TIMEOUT`, `COMPRESS_FAILED`, `IDB_QUOTA`, `IDB_FAILED`, `DUP_CHECK_FAILED`, `RESTORE_FAILED`, `SW_FAILED`, `SENT_STATUS_FAILED`, `SEND_ATTEMPT_FAILED`, `ATTACHMENTS_SAVE_FAILED`, `STARTUP_CLEANUP_FAILED`, `SW_CACHE_FAILED`, `RESTORE_ATTACHMENTS_FAILED`, `APP_ERROR`).
- **Dedupe no aparelho:** `DEDUPE_MS = 6h` por código; para `APP_ERROR`, assinatura `errCode|mensagem normalizada (até 120 chars)` com `APP_ERROR_DEDUPE_MS = 24h` — erros diferentes continuam alertando.
- **Limite de sessão:** `MAX_PER_SESSION = 3` envios por carregamento.
- **Sanitização:** `action` (120), `message` (200), `errCode` (100), `requestId` (100), UA (200); remove quebras de linha; inclui `ms`/`bytes` se numéricos e `uc`/`os`/`data` do `state`.
- Envia POST para `/api/report` com `keepalive: true`; qualquer falha é ignorada.

### `/api/report` → alerta por e-mail

- `netlify/functions/report.cjs`: aceita somente POST, payload ≤ 2048 bytes, JSON válido e `code` na lista `CLIENT_CODES` (inclui `SEND_SLOW` legado); caso contrário responde 204 silenciosamente.
- `extractAlertDetails()` (em `alerting.cjs`) mantém apenas campos permitidos, sanitiza quebras de linha e corta tamanhos (`uc` 30, `os` 40, `data` 20, `action` 120, `errCode` 100, `message` 200, `requestId` 100, `ua` 200; normaliza `ms` → `durMs`). Nunca inclui dados sensíveis.
- `createThrottle().allow(code, details)` decide se gera e-mail.
- Loga `CLIENT_ALERT` (JSON) e, se permitido, `sendAlert(buildAlert({ code, origin: 'cliente', details }))`.

### Servidor → `alert-background`

- Functions chamam `reportFailure({ level, logCode, alertCode, ...details })` em `send.cjs`: faz `log(level, { code: logCode, ... })` e `notifyServerError({ code: alertCode, ... })`.
- `notifyServerError()` só dispara se `process.env.URL` e `process.env.ALERT_KEY` existirem (sem `URL` ou sem `ALERT_KEY` loga `ALERT_DISPATCH_FAILED`, `reason: 'missing_config'`, `field: 'URL'`/`'ALERT_KEY'`, e não envia) e se o código estiver em `ALLOWED_CODES`; faz POST para `${URL}/.netlify/functions/alert-background` com header `x-alert-key: ALERT_KEY` (não há fallback para `SMTP_PASS`), timeout de 1s.
- `alert-background.cjs`: exige POST, valida `x-alert-key` contra `ALERT_KEY` com `safeEqual` em tempo constante (401 e log `ALERT_UNAUTHORIZED` se não bater ou se `ALERT_KEY` não estiver definida), payload ≤ 4096 bytes, `code` em `ALLOWED_CODES`; aplica throttle, loga `SERVER_ALERT` e chama `sendAlert`.

### Regras centrais em `alerting.cjs`

- **Cooldown por código:** `CODE_COOLDOWN_MS = 30 min`; para `APP_ERROR`, `APP_ERROR_COOLDOWN_MS = 12h` por assinatura `APP_ERROR|errCode|mensagem normalizada (até 120 chars)`. Throttle em memória **por instância** (reinicia em cold start).
- **Limite global:** `WINDOW_MS = 60 min`, `WINDOW_MAX = 5` alertas por e-mail por hora (compartilhado entre códigos na instância).
- **Códigos somente-log:** `LOG_ONLY_CODES = new Set(['SEND_SLOW'])` e `isLogOnlyCode()` barram em `createThrottle`, `sendAlert`, `notifyServerError` e nos handlers (`report.cjs`/`alert-background.cjs`). `SEND_SLOW` nunca gera e-mail nem consome a janela; o cliente novo nem o envia (o servidor registra `SEND_OK` com `durMs`/`smtpMs`/`bytes`/`attachments`). Clientes antigos em cache ainda podem relatar `SEND_SLOW` e o backend aceita só para log.
- **`ALLOWED_CODES`:** `SMTP_*` (classificados por `classifySmtpError`), `SMTP_OTHER`, `CONFIG`, `COORDS_REJECTED`, `UNEXPECTED`, todos os `CLIENT_CODES`, `APP_ERROR`, `SEND_SLOW` e `PAYLOAD_REJECTED`.
- **Textos:** `alert-messages.cjs` (`describeAlert(code)`) fornece `summary` e `hint` para cada código. O teste "has a specific summary and hint for every allowed code" garante cobertura de `ALLOWED_CODES`; o hint de `CONFIG` cita `MATRICULA_ADMIN` e `email_admin`, e o de `PAYLOAD_REJECTED` cita 12 anexos, 8 MB por anexo, 4 MB no total e 10 MB de corpo bruto.
- **Envio do alerta:** `adminEmails()` lê `email_admin` ou `EMAIL_ADMIN` (até 3 e-mails válidos, sem duplicatas); se vazio, loga `ADMIN_EMAIL_INVALID` e não envia. Remetente `SMTP_FROM` precisa ser válido (`CONFIG` caso contrário). O transporter (`createTransport()`, compartilhado via `smtp-transport.cjs` no envio) usa `disableFileAccess: true` e `disableUrlAccess: true`. Timeouts de transporte: conexão 4s, greeting 4s, socket 8s; timeout total do alerta 6s; TLS com `rejectUnauthorized: false` (certificado self-signed intencional). `ALERT_SENT`, `ALERT_FAILED`, `ALERT_EMAIL_SUPPRESSED`, `ALERT_THROTTLED`, `ALERT_DISPATCH_FAILED` são logs estruturados.
- **Formato do e-mail de alerta:** assunto `[mail-mvp][ALERTA] ${code}`; corpo com quando, o que aconteceu (`summary`), código, origem (`cliente`/`servidor`), UC/OS/Data, referência (`requestId`), o que estava fazendo, erro, detalhe, tempo, tamanho, nº de anexos, dispositivo/navegador e ação sugerida (`hint`).
- **Logs estruturados:** sempre `log(level, { code, ... })` (JSON com `ts`, `level`); não usar `console.log` cru no backend. Exemplos de códigos de log: `SEND_OK`, `CONFIG`, `PAYLOAD_413`, `COORDS_REJECTED`, `ALERT_SENT`, `ALERT_EMAIL_SUPPRESSED`, `ALERT_THROTTLED`, `CLIENT_ALERT`, `SERVER_ALERT`, `ALERT_UNAUTHORIZED`, `ALERT_DROPPED`, `ALERT_HANDLER_FAILED`.
- **Redação no cliente de envio:** `send.js` usa `redactAttachmentNames()` (`"..."` → `"anexo"`) antes de reportar erro de compressão; nunca envie `filename`, `content` base64 ou nome real de anexo em alertas.

## Checklist — adicionar novo código

- [ ] Escolher o nome em `UPPER_SNAKE_CASE` e decidir: **alerta por e-mail** (ação humana) ou **somente-log**?
- [ ] Se nasce no cliente: adicionar em `CLIENT_CODES` de `scripts/telemetry.js` e em `CLIENT_CODES` de `netlify/functions/report.cjs`, e chamar `logClientEvent('NOVO_CODIGO', { action, message?, errCode?, ms?, bytes?, requestId? })`
- [ ] Se nasce no servidor: adicionar em `ALLOWED_CODES` de `netlify/functions/alerting.cjs` e disparar via `reportFailure`/`notifyServerError` com `logCode` e `alertCode`
- [ ] Adicionar `summary` e `hint` em `netlify/functions/alert-messages.cjs`
- [ ] Se for somente-log: adicionar em `LOG_ONLY_CODES` e garantir que nenhum caminho de e-mail o envie; não incluir no `CLIENT_CODES` do cliente novo se ele não deve gerar tráfego
- [ ] Só alterar `buildAlertSignature`/`cooldownMsFor` se o agrupamento precisar ser especial (hoje só `APP_ERROR` tem assinatura composta)
- [ ] Garantir que os detalhes passem por `extractAlertDetails`/`cleanText` e não incluam dados sensíveis
- [ ] Atualizar os testes: `tests/telemetry.test.js`, `tests/alerting.test.js`, `tests/report-backend.test.js`, `tests/alert-backend.test.js` e, se tocar no envio, `tests/send-backend.test.js`
- [ ] Conferir se `npm test` passa (inclui teste de cobertura de mensagens para todo `ALLOWED_CODES`)

## Checklist — alterar cooldown/limites

- [ ] Alterar apenas as constantes em `alerting.cjs`/`telemetry.js` e refletir nos testes de throttle (`30 min`, `APP_ERROR` 12h por assinatura, 6º envio bloqueado na hora)
- [ ] Lembrar que o cooldown do servidor é por instância (não persistido); o dedupe do aparelho é que fica no localStorage
- [ ] Não transformar código log-only em alerta sem decisão explícita e revisão de risco de enxurrada de e-mails

## Situações a evitar

- ❌ Adicionar código só no cliente (o backend descarta em silêncio) ou só no `alerting.cjs` (o cliente/relatório não envia)
- ❌ Esquecer `alert-messages.cjs` — o teste de cobertura quebra ou o alerta sai sem instrução
- ❌ Fazer `SEND_SLOW` ou outro código somente-log gerar e-mail
- ❌ Gravar log cru com `console.log` no backend em vez do JSON de `log()`
- ❌ Incluir nome real de anexo, conteúdo base64, stack completa ou dados sensíveis no payload do alerta
- ❌ Remover `LOG_ONLY_CODES`/`isLogOnlyCode` das defesas centrais (elas são a barreira contra e-mail indevido)
- ❌ Confiar em `alerting.cjs` para estado compartilhado entre instâncias ou execuções
- ❌ Expor `SMTP_PASS`, `ALERT_KEY` ou o header `x-alert-key` em logs, respostas ou no frontend
- ❌ Usar `SMTP_PASS` (ou outra variável) como valor do `x-alert-key`: a chave é `ALERT_KEY` e não tem fallback — sem ela o alerta do servidor é suprimido com log
