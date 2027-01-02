---
name: pwa-offline-release-guide
description: 'Use quando adicionar/remover/renomear script, CSS, ícone ou arquivo público; alterar sw.js, sw-update.js, manifest.json, netlify.toml ou prepare-publish.cjs; investigar cache antigo, modo offline, PWA desatualizado ou release. Não use para bug funcional sem relação com cache — use debugging-guide.'
---

# Guia de PWA, Cache Offline e Release

## Quando usar

- Criar ou remover arquivo em `scripts/`, `scripts/data/`, `styles/`, `fonts/` ou na raiz pública (`index.html`, ícones)
- Alterar `sw.js`, `scripts/sw-update.js`, `manifest.json`, `netlify.toml` ou `netlify/prepare-publish.cjs`
- Investigar app desatualizado no celular, erro offline, cache antigo ou arquivo 404 somente em produção
- Preparar uma mudança para deploy na Netlify

Para criar uma funcionalidade comum, use também `feature-development-guide`. Para textos visíveis, use `ui-text-guide`. Para bug funcional sem relação com cache, use `debugging-guide`.

## Os pontos que precisam ficar sincronizados

| Onde                                           | O que controla                                                 | Quando atualizar                                                                                                                                                                          |
| ---------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sw.js` → `STATIC_ASSETS`                      | Pré-cache instalado pelo service worker                        | Todo script novo em `scripts/` (exceto `scripts/vendor/**`), todo CSS novo em `styles/` e toda fonte em `fonts/` (hoje só `fonts/inter-latin.woff2`)                                      |
| `sw.js` → `CACHE_NAME` (`retorno-v{N}`)        | Versão do cache                                                | **Automático** pelo `.husky/pre-commit` ao commitar `.js/.css/.html/.json/.png/.ico/.svg/.woff/woff2` fora de `tests/`, `dist/`, `node_modules/` e `.husky/`                              |
| `netlify/prepare-publish.cjs` → `PUBLIC_FILES` | Arquivos da raiz copiados para `dist/`                         | Todo arquivo público novo na raiz (ex.: favicon, `.webmanifest`, `robots.txt`)                                                                                                            |
| `netlify/prepare-publish.cjs` → `PUBLIC_DIRS`  | Pastas copiadas inteiras                                       | `['styles', 'icons', 'fonts', 'scripts']` já estão em runtime; `scripts` é copiada inteira, inclusive `scripts/vendor`; `fonts/` precisa também do `STATIC_ASSETS` para funcionar offline |
| `netlify.toml` → `redirects`                   | Rotas `/api/*` para Netlify Functions                          | Toda function nova que o cliente chamar por `/api/...`                                                                                                                                    |
| `manifest.json`                                | Nome, ícones, cor, orientação (`portrait`), `start_url`        | Mudança de identidade, ícones ou PWA                                                                                                                                                      |
| `scripts/sw-update.js`                         | Registro do SW, `registration.update()` e modal de atualização | Mudança no fluxo de atualização                                                                                                                                                           |

> **Conferência obrigatória:** o `STATIC_ASSETS` é mantido à mão. Antes de fechar uma mudança, compare os scripts, os CSS de `styles/` e as fontes de `fonts/` com a lista (o comando ao final faz isso; `tests/sw.test.js` também confere) — já houve módulos atuais ficando de fora. Scripts em `scripts/vendor/**` são **propositalmente** excluídos do install (as bibliotecas de PDF são grandes e carregadas sob demanda).

## Mapa do `sw.js` atual

- **Escopo:** só intercepta `GET` em `http(s)`; outros métodos seguem direto para a rede.
- **`/api/`:** bypass total do cache (sempre rede).
- **Navegação (`request.mode === 'navigate'`):** rede primeiro; guarda a resposta 200; offline cai para `/index.html` do cache.
- **Scripts e CSS** (`destination === 'script'/'style'`, URL com `/scripts/` ou terminando em `.css`): **rede primeiro**, cache só como fallback offline. Isso evita HTML novo com CSS/validação antigos.
- **Demais arquivos** (ícones, manifest, imagens): **cache primeiro**; busca na rede e guarda na primeira vez (somente resposta `200` do tipo `basic`).
- **Install:** `installCache()` abre o cache e roda `cache.addAll(STATIC_ASSETS)`; só depois do `addAll` completo chama `self.skipWaiting()`. Se falhar, envia `SW_CACHE_FAILED` para `/api/report` e rejeita o install (sem `skipWaiting`, para nunca ativar cache parcial).
- **Activate:** `activateCache()` verifica se o cache atual contém todos os `STATIC_ASSETS`; se estiver incompleto, preserva os caches antigos e sai (sem apagar nem `clients.claim()`). Se estiver completo, apaga os caches com nome diferente do `CACHE_NAME` atual e chama `self.clients.claim()`.
- **Bibliotecas de PDF:** `scripts/vendor/pdfjs/pdf.min.mjs`, `pdf.worker.min.mjs` e `scripts/vendor/pdf-lib/pdf-lib.esm.min.js` são importadas dinamicamente e cacheadas sob demanda pelo handler de scripts; não vão para `STATIC_ASSETS` nem para o install.
- **Atualização:** `sw-update.js` registra `/sw.js`, chama `registration.update()` com `.catch()` (offline rejeita e não pode virar unhandledrejection) e mostra o modal "Sistema atualizado" quando `controllerchange` acontece com um controller anterior; o botão OK usa `onclick` único (não acumula listeners). Falha de registro gera `SW_FAILED` na telemetria.

## Checklist — adicionar ou remover script

- [ ] Criar o arquivo em `scripts/` (a pasta já é copiada inteira no deploy)
- [ ] Adicionar `/scripts/novo.js` em `STATIC_ASSETS` do `sw.js` (se não for `scripts/vendor/**`)
- [ ] Se o script for um módulo novo de PDF/vendor, manter fora do install e confirmar que o import é dinâmico
- [ ] Atualizar `tests/sw.test.js` quando o módulo fizer parte de um grupo testado (anexos/PDF etc.)
- [ ] Conferir se o hook pré-commit bumpou `CACHE_NAME` em `sw.js` (mudança só de documentação não bumpa)
- [ ] Em remoção: tirar do `STATIC_ASSETS`, conferir imports órfãos e atualizar os testes

## Checklist — novo arquivo público na raiz

- [ ] Adicionar o nome em `PUBLIC_FILES` de `netlify/prepare-publish.cjs`
- [ ] Se precisar funcionar offline, adicionar `/arquivo` em `STATIC_ASSETS`
- [ ] Se precisar de cache próprio, adicionar regra em `netlify.toml` (padrão atual: `sw.js` sem cache; `manifest.json` 1h; `icons/*` e `/fonts/*` imutáveis por 1 ano)
- [ ] Confirmar que o deploy copia o arquivo para `dist/` — o build da Netlify roda `node netlify/prepare-publish.cjs`, não roda `npm run build`

## Checklist — alterar estratégia de cache ou atualização

- [ ] Ler `tests/sw.test.js` antes: ele verifica rede-primeiro para CSS, pré-cache dos módulos de anexos/PDF sem baixar vendor, cache sob demanda das bibliotecas de PDF, os CSS de `styles/` e `/fonts/inter-latin.woff2` no `STATIC_ASSETS`, a ordem dos `<link>` de `styles/` no `index.html` e o install/activate (skipWaiting só após addAll OK; activate só apaga/claim com cache completo). `tests/sw-update.test.js` cobre a rejeição de `registration.update()` e o `onclick` único
- [ ] Manter rede-primeiro para scripts e CSS; cache-primeiro só para assets estáticos
- [ ] Manter bypass de `/api/` e o fallback de navegação para `/index.html`
- [ ] Se mudar `sw.js`, o hook já bumpa o `CACHE_NAME`; não usar `--no-verify`
- [ ] Testar localmente servindo por HTTP (`npx netlify dev` ou servidor estático): carregar online, ir offline e recarregar, depois simular nova versão e conferir o modal de atualização
- [ ] Em DevTools: Application > Service Workers (Update/Unregister) e Cache Storage > `retorno-v{N}`

## Checklist — release

- [ ] Branch + PR + CI `lint-and-test` verde (ver `AGENTS.md` → Dev workflow); `main` é protegida
- [ ] `npm test` cobre `tests/sw.test.js` e o restante da suíte
- [ ] Conferir `netlify.toml`: build `node netlify/prepare-publish.cjs`, publish `dist`, functions `netlify/functions`, `NODE_VERSION = 22`
- [ ] Confirmar que `tailwind.css` estático está atualizado se classes Tailwind mudaram (ver `ui-design-system-mobile-guide`)
- [ ] Após o deploy, abrir o app publicado no celular, recarregar e confirmar que o modal de atualização aparece quando há nova versão

## Comando de conferência (PowerShell)

```powershell
Get-ChildItem scripts, styles, fonts -Recurse -File |
  Where-Object { $_.FullName -notmatch '\\vendor\\' -and $_.Extension -match '^\.(js|css|woff2?)$' } |
  ForEach-Object { '/' + $_.FullName.Replace((Get-Location).Path + '\', '').Replace('\', '/') } |
  Where-Object { -not (Select-String -Path sw.js -SimpleMatch $_ -Quiet) }
```

Se o comando listar algum arquivo (`/scripts/…`, `/styles/…` ou `/fonts/…`), ele está fora do cache offline. `tests/sw.test.js` já cobre a lista de `styles/` (os 10 CSS), `/fonts/inter-latin.woff2`, todos os scripts fora de `vendor` e a ordem dos `<link>` de `styles/` no `index.html` antes de `tailwind.css`.

## Situações a evitar

- ❌ Criar script novo e esquecer `STATIC_ASSETS` — o app pode falhar offline
- ❌ Criar arquivo público na raiz e esquecer `PUBLIC_FILES` — 404 no deploy
- ❌ Colocar `scripts/vendor/**` no `STATIC_ASSETS` — install baixa cerca de 2,3 MB de bibliotecas de PDF sem necessidade
- ❌ Trocar scripts/CSS para cache-primeiro — volta o problema de HTML novo com CSS/validação antiga
- ❌ Cachear `/api/` ou requisições não-GET — quebra envio, alertas e dados dinâmicos
- ❌ Usar `git commit --no-verify` ou `git push --no-verify` — pula o bump de cache e os testes
- ❌ Adicionar rota `/api/nova` sem o redirect correspondente em `netlify.toml`
- ❌ Esquecer de atualizar `tests/sw.test.js` ao mudar a estratégia de cache
