# Histórico de Auditorias das Skills

Registro das auditorias e sincronizações feitas pela skill `skill-auditor`.
Ordem cronológica (entradas novas no fim). Cada entrada é curta: o que mudou e por quê.

## Registros

### 2026-12-26 — Criação da skill de manutenção

- **Gatilho:** pedido para padronizar a auditoria e sincronização das skills do projeto.
- **Referência:** criação da skill `skill-auditor`.
- **Skills alteradas:** `skill-auditor` (criada); `AGENTS.md` (incluída na lista de skills condicionais).
- **Achados não corrigidos:** nenhum.

### 2026-12-26 — Configuração final de acionamento das skills

- **Gatilho:** auditoria da configuração/acionamento das skills e aplicação da estratégia híbrida recomendada.
- **Referência:** ajuste de configuração das skills (AGENTS.md, descrições, permissões e pipeline).
- **Skills alteradas:** as 15 tiveram descrições alinhadas ao padrão com exclusão; `pipeline-orquestrador` e `pipeline-subagente` ficaram com `opencode/autoinvoke: false` (carregamento explícito por ID); `skill-auditor` passou a validar UTF-8 sem BOM, descrição com exclusão e índice mínimo no `AGENTS.md`.
- **Achados não corrigidos:** consolidação dos arquivos globais `opencode.json`/`opencode.jsonc` e revisão do plugin Superpowers ficaram para decisão do usuário; apenas a entrada duplicada `instructions: ["AGENTS.md"]` foi removida da configuração global.

### 2027-01-01 — Descrição do Serviço movida para a seção Revisão

- **Gatilho:** mudança de layout do formulário — o campo `descricao` saiu da seção Retorno e passou para a seção 5 (Revisão), acima da pré-visualização do e-mail, em todos os Tipos de Ordem; nos tipos sem campos próprios de retorno a seção Retorno mostra um aviso apontando para a Revisão.
- **Referência:** alteração do campo Descrição do Serviço (e-mail, histórico e registros salvos não mudam).
- **Skills alteradas:** `ui-text-guide` (label da Descrição do Serviço, container `#revisao-campos`, aviso `#retorno-info`); `retorno-fields-guide` (`REVISAO_FIELD_NAMES`, `getRetornoFieldGroups()`, panorama dos tipos); `order-types-guide` (Cenários A e B — a descrição vai para a Revisão e precisa existir no array do tipo); `docs/historico-google-sheets.md` (coluna Retorno = texto da pré-visualização do e-mail).
- **Achados não corrigidos:** nenhum; `email-composition-guide` e `AGENTS.md` não tinham trecho incorreto.

### 2027-01-01 — Validação de um campo por vez, erro ao vivo em equipamentos e pré-visualização progressiva

- **Gatilho:** três mudanças de comportamento — no envio só o primeiro campo inválido visível fica destacado/focado (os demais erros são limpos e o banner do topo não mostra mais contagem de pendências); os selects de controle e as quantidades de equipamento limpam o erro ao vivo (mesmo `addBlurValidation` dos demais campos) e os selects são limpos no reset/restauração; a pré-visualização da seção 5 começa oculta, mostra só campos/itens preenchidos via `composeEmail(data, { onlyFilled: true })` (e-mail enviado e histórico iguais).
- **Referência:** alterações em `scripts/validation.js`, `scripts/email.js`, `scripts/equipment.js`, `scripts/dom.js` e `index.html` (`#email-preview`).
- **Skills alteradas:** `email-composition-guide` (seção 2 ganhou o modo `onlyFilled`; seção 4 com a omissão de blocos; seção 6 reescrita com `#email-preview` oculto e o novo `updateLivePreview()`); `ui-text-guide` (nova subseção do banner `#error-msg`, que só recebe o aviso de arquivos rejeitados, e a pré-visualização sem texto de estado vazio); `feature-development-guide` (grafo de dependências de `equipment.js` inclui `validation`; regras de validação com `highlightFirstVisibleError()`, `addBlurValidation()` e uso do banner); `AGENTS.md` (duas convenções novas e contagem real de testes: 66 arquivos, 1004 testes); `docs/historico-google-sheets.md` (coluna Retorno = corpo do e-mail enviado, não a pré-visualização).
- **Achados não corrigidos:** nenhum. A pista de que `ui-text-guide` citaria o banner "Preencha os campos destacados — N campo(s) pendente(s)" não se confirmou (`grep` em `.opencode`, `docs` e `AGENTS.md` não encontrou esse texto); nada foi removido por isso. Revisão independente posterior acrescentou 5 testes (`tests/email.test.js`, `tests/validation.test.js`) — total final: 66 arquivos, 1009 testes, refletido no `AGENTS.md`.

### 2027-01-01 — Cores por tokens do Tailwind, Inter local, piso de 12px, CSS em 10 camadas e testes de assets

- **Gatilho:** três entregas seguidas — (1) cores e tipografia passaram a vir dos tokens de `:root` espelhados no Tailwind (com os tokens `-rgb` para opacidade), a fonte Inter passou a ser um arquivo variável local (`fonts/inter-latin.woff2`), todo texto visível ganhou piso de 12px e o `!important` ficou restrito ao bloco `prefers-reduced-motion`; (2) o `style.css` único foi dividido nas 10 camadas de `styles/` (tokens, base, components, sidebar, overlays, attachments, forms, pickers, login, overrides), carregadas em ordem no `index.html` antes do `tailwind.css`; (3) propagação documental e testes de consistência de assets — `tests/sw.test.js` passou a conferir os CSS de `styles/` e a fonte no `STATIC_ASSETS` e a ordem dos `<link>` de `styles/` no `index.html`.
- **Referência:** mudanças em `tailwind.config.js`/`tailwind.css`, `styles/tokens.css` e demais camadas de `styles/`, `index.html`, `sw.js`, `netlify.toml`, `netlify/prepare-publish.cjs` e `tests/sw.test.js` (3 testes novos).
- **Skills alteradas:** `AGENTS.md` (contagem 66 arquivos / 1046 testes; hook de `CACHE_NAME` descrito com o padrão real do `.husky/pre-commit` — JS, CSS, HTML, JSON, imagens/ícones e fontes fora de `tests/`, `dist/`, `node_modules/`, `.husky/`; `tests/sw.test.js` confere `styles/` e `fonts/` no `STATIC_ASSETS` e a ordem dos `<link>`); `ui-design-system-mobile-guide` (`--radius-xs` 4px, tokens `-rgb`, `.sec-num` em 0,75rem, campos em 16px dentro de `.sec-card` apesar do `text-[17px]`/`text-field`, grade de preview com 3 colunas em ≤640px, piso de 12px com exceção de ícone, cores da paleta padrão do Tailwind fora do padrão (não estão no CSS atual, mas a config as mantém via `theme.extend`), utilitários nomeados `rounded-container`/`rounded-field`/`text-field`, `!important` só no bloco de movimento reduzido e mapa das 10 camadas de `styles/`); `email-composition-guide` (exemplo de `#email-preview`/`#preview-corpo` com `bg-surface-muted/70 border border-border rounded-field` e `text-text`); `pwa-offline-release-guide` (`fonts/` como pasta pública no `STATIC_ASSETS` e em `PUBLIC_DIRS` na ordem real `styles`, `icons`, `fonts`, `scripts`, `/fonts/*` imutável por 1 ano no `netlify.toml`, comando de conferência ampliado para `scripts/`, `styles/` e `fonts/`); `feature-development-guide` (ajustes da divisão das camadas).
- **Achados não corrigidos:** nenhum. Contagem final: 66 arquivos, 1046 testes.

### 2027-01-01 — Testes de acoplamento de CSS e regra de propagação de alterações

- **Gatilho:** dois testes de acoplamento passaram a travar ligações entre markup, CSS e assets — `tests/css-usage.test.js` (toda classe do `index.html` e das constantes `INPUT_CLASS`/`SELECT_CLASS` de `scripts/styles.js` tem regra em `tailwind.css` ou `styles/*.css`) e `tests/sw.test.js` (CSS de `styles/` e `/fonts/inter-latin.woff2` em `STATIC_ASSETS`, ordem dos `<link>` de `styles/` antes do `tailwind.css`) — e era preciso garantir que alterações de caminho, arquivo, classe, token, ID, texto ou contagem se propaguem pelo repositório; contagem agora em 67 arquivos de teste e 1048 testes.
- **Referência:** `tests/css-usage.test.js`, `tests/sw.test.js`; `.opencode/agents/orquestrador.md` (referência de "Fase 3.6" para "Fase 3.7" no Protocolo de Iteração).
- **Skills alteradas:** `AGENTS.md` (linha `Tests` para 67 arquivos / 1048 testes; nova convenção **Propagação de alterações** com busca reversa dos termos antigos — ignorando histórico em `docs/superpowers`, mocks e gerados — e os pontos de carga/cache/publicação: `index.html`, `sw.js` (`STATIC_ASSETS`), `netlify/prepare-publish.cjs`, `netlify.toml` quando pasta nova, testes/espelhos, comentários, `AGENTS.md` e skills donas, com registro no `AUDIT-LOG.md`); `pipeline-orquestrador` (Fase 2, item 8: o parecer do testador-revisor precisa verificar a propagação; Fase 3 ganhou `3.5 Checklist de Propagação` — busca reversa, arquivos estáticos com testes de acoplamento verdes, `tailwind.css` regenerado, contagens/docs/comentários, registro no `AUDIT-LOG` — e `Teste Funcional`/`Protocolo de Iteração` passaram a 3.6/3.7, com a referência interna à Fase 3.7 atualizada); `pipeline-subagente` (Testador-Revisor ganhou bullets de propagação, com reprovação por resíduo ou arquivo estático fora dos pontos de carga/cache/publicação; Fase 5, Auto-Revisão, item 6: busca reversa e conferência dos destinos de arquivos estáticos antes de entregar).
- **Achados não corrigidos:** nenhum. A referência desatualizada em `.opencode/agents/orquestrador.md:176` ("Fase 3.6") foi corrigida para "Fase 3.7" no ciclo de revisão; não há outra referência numérica de fase nesse arquivo.
