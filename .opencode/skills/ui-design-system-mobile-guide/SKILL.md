---
name: ui-design-system-mobile-guide
description: 'Use quando criar ou ajustar componente visual, layout, CSS, responsividade, área de toque, popover, modal, cabeçalho fixo ou modo retrato. Sintomas: elemento desproporcional, texto cortado, quebrou no celular, popover fora da tela, classe Tailwind não aplica. Não use para apenas texto — use ui-text-guide.'
---

# Guia de Design System e UI Mobile

## Quando usar

- Criar seção/componente visual, alterar espaçamento, cor, tipografia, borda, sombra ou estado de foco/erro
- Ajustar layout responsivo, áreas de toque, popovers, modais, cabeçalhos fixos ou modo retrato
- Adicionar classes Tailwind ou utilitários novos
- Revisar proporção visual de um bloco (ex.: cabeçalho do Setor 4)

Para mudar apenas textos/labels/mensagens, use `ui-text-guide`. Para criar a estrutura funcional de uma nova seção/componente, use `feature-development-guide`. Para bugs de comportamento, use `debugging-guide`.

## Fontes da verdade

### Tokens em `styles/tokens.css` (`:root`)

Use sempre as variáveis existentes antes de criar valores soltos:

- **Layout/segurança:** `--app-header-height: 69px`; paddings com `env(safe-area-inset-top/bottom)`; `scroll-margin-top: calc(var(--app-header-height) + env(safe-area-inset-top, 0px) + 48px)` nas seções
- **Espaçamento:** `--space-1` 4px, `--space-2` 8px, `--space-3` 12px, `--space-4` 16px, `--space-5` 20px, `--space-6` 24px, `--space-8` 32px
- **Raios:** `--radius-xs` 4px, `--radius-sm` 8px, `--radius-md` 10px, `--radius-lg` 12px, `--radius-container` 20px, `--radius-pill` 999px
- **Cores semânticas:** `--color-primary*`, `--color-success*`, `--color-danger*`, `--color-warning*`, `--color-text*`, `--color-surface*`, `--color-border*`, `--color-overlay`, `--color-field-*` (vazio/preenchido/erro). Comentários no CSS lembram que texto normal precisa de contraste ≥ 4,5:1 (ex.: `--color-success` foi escurecido para 5:1)
- **Canais RGB:** `--color-primary-rgb`, `--color-border-rgb` e `--color-surface-muted-rgb` são os mesmos hex acima em canais RGB; são eles que permitem os modificadores de opacidade do Tailwind (`bg-surface-muted/70`, `border-border/50`, `ring-primary/10`)
- **Ícones:** `--icon-sm` 16px, `--icon-md` 18px, `--icon-lg` 20px, `--icon-xl` 24px
- **Movimento:** `--transition-fast` 0,15s, `--transition-normal` 0,2s, `--transition-slow` 0,3s, `--ease-standard`; existe `@media (prefers-reduced-motion: reduce)`
- **Camadas:** `--z-header`, `--z-sidebar`, `--z-sidebar-overlay`, `--z-toast`, `--z-modal`, `--z-lightbox`, `--z-orientation` (não inventar z-index solto)

### Classes compartilhadas e tipografia

- `scripts/styles.js` exporta `INPUT_CLASS` e `SELECT_CLASS` (raio 10px, foco com anel). Reutilize em vez de repetir a string. Tamanho de fonte real desses campos e dos selects estáticos (`text-field`, 15px, definido em `tailwind.config.js`) fica em **16px** dentro de `.sec-card`, porque `styles/forms.css` sobrescreve tanto o `text-[17px]` da constante quanto o `text-field`
- Cabeçalhos de seção `.sec-head` usam fonte de **1rem (16px)** e `.sec-num` `0.75rem` (12px); não altere tamanho de seção isoladamente sem revisar todas
- **Piso de 12px:** nenhum texto visível abaixo de `0.75rem` (os `clamp()` têm mínimo de 12px; comentário da escala em `styles/tokens.css`). A única exceção com `font-size: 0` é o botão de ícone `.btn-new-form`
- Reutilize os blocos existentes: `.sec-card`, `.sec-head`/`.sec-body`, `.modal-overlay`/`.modal`, `.btn`, `.preview-*`, `.sidebar-*`, `.form-group` e os padrões de campo flutuante

### Tailwind estático (armadilha comum)

- `tailwind.config.js` gera classes a partir de `index.html` e `scripts/**/*.js`; `tailwind-input.css` contém `@tailwind base/components/utilities`
- **Só utilitários dos tokens:** as cores da paleta padrão do Tailwind (`slate`, `gray`, `blue` etc.) não são usadas no projeto e por isso não estão no `tailwind.css` compilado atual. Use `bg-surface`, `text-text`, `border-border`, `bg-danger-soft`, etc. A paleta continua disponível na config (`theme.extend.colors` não sobrescreve os padrões) e geraria classe num rebuild se alguém a usasse
- Utilitários nomeados do projeto (em `tailwind.config.js`, sem sobrescrever os padrões): `rounded-container` (`--radius-container`), `rounded-field` (`--radius-md`) e `text-field` (15px)
- **O deploy não compila CSS:** `netlify/prepare-publish.cjs` apenas copia o `tailwind.css` já existente. Se usar uma classe utilitária nova, rode `npm run build:css` (ou adicione a regra manualmente ao `tailwind.css`; lembre que um build futuro sobrescreve edição manual)
- Classes usadas dinamicamente em strings de JS precisam existir no CSS compilado; classes só em CSS próprio devem ir para a camada correspondente em `styles/` (mapa abaixo)
- Evite inline style para aparência fixa; inline só para valores dinâmicos (ex.: `left`/`top` de popover)
- **`!important` é restrito:** o único uso do projeto é o bloco `@media (prefers-reduced-motion: reduce)` em `styles/overrides.css` (seletor universal `*`, especificidade 0,0,0). Em qualquer outra camada, resolva por ordem/especificidade (ex.: `div.classe` em `components.css`)

### CSS próprio em 10 camadas (`styles/`)

Carregado em ordem no `index.html`, antes de `tailwind.css` (a cascata depende dessa ordem); `tests/sw.test.js` confere a ordem dos `<link>` e a entrada de todos os CSS no `STATIC_ASSETS`. Edite a camada dona do assunto:

| Camada | Arquivo           | O que editar aqui                                                                                                |
| ------ | ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| 1      | `tokens.css`      | tokens `:root` (cores, canais `-rgb`, raios, sombras, ícones, z-index) e o comentário da escala                  |
| 2      | `base.css`        | reset, `@font-face` da Inter, base tipográfica, scrollbar oculta e foco visível                                  |
| 3      | `components.css`  | cards de seção, header do app, botões, estados de campo, toast e linhas do formulário                            |
| 4      | `sidebar.css`     | sidebar de registros (lista, filtro, ações e conta)                                                              |
| 5      | `overlays.css`    | overlay de orientação, lightbox e modais                                                                         |
| 6      | `attachments.css` | anexos, cards de preview e ajustes mobile da grade de preview                                                    |
| 7      | `forms.css`       | peso de títulos/rótulos/botões, labels flutuantes, equipamentos, coordenadas e `#preview-corpo`/`#email-preview` |
| 8      | `pickers.css`     | modais de seleção de hora e de data                                                                              |
| 9      | `login.css`       | tela de login por matrícula                                                                                      |
| 10     | `overrides.css`   | `prefers-reduced-motion` e melhorias de UX mobile                                                                |

## Padrões mobile do projeto

- **Área de toque ≥ 44px** para todo controle interativo. Botões visualmente menores (ex.: `i` com 24px, contador 28px, clipe 28px) mantêm alvo de 44px com pseudo-elemento: elemento `position: relative` + `::after { content: ''; position: absolute; inset: -Npx; }` e `touch-action: manipulation`
- **Campos com label flutuante:** o placeholder do input é `' '` ou exemplo curto (`FIELD_PLACEHOLDERS` em `scripts/iniciais.js`); o label sobreposto é quem identifica o campo. Não coloque o label como placeholder
- **Data e hora usam pickers internos:** `scripts/datepicker.js` e `scripts/timepicker.js`; o input é somente-leitura e o seletor nativo nunca abre. Preserve isso ao estilizar/alterar campos
- **Cabeçalhos fixos:** `.app-header` sticky no topo com altura `--app-header-height` + safe area; `.sec-head.is-stuck` é alternado por `scripts/sticky-headers.js` (lê a altura real do header e a variável CSS). Respeite `scroll-margin-top`
- **Popovers/modais fixos:** use `position: fixed`, margem de 8px da viewport e clamp para não sair da tela (exemplo: `positionAnexosInfoPopover()` em `scripts/attachments.js`); reposicione em `resize` e `scroll`; feche por botão, clique fora e `Esc`, restaurando foco quando fizer sentido
- **Modo retrato:** `manifest.json` tem `"orientation": "portrait"`; `lockPortraitOrientation()` (`scripts/orientation.js`) tenta `screen.orientation.lock('portrait')` e ignora recusa; o overlay CSS `.orientation-overlay` só aparece em paisagem real (`@media (orientation: landscape) and (max-height: 500px) and (min-width: 500px)`) — não use largura sozinha para exibir overlay, pois o teclado Android reduz o viewport
- **Breakpoints existentes:** `@media (max-width: 360px)` para telas muito estreitas, `@media (min-width: 641px)` para desktop; a grade de preview nasce com `grid-cols-4 max-sm:grid-cols-2` no `index.html`, mas em telas ≤640px `#preview-grid` fica com **3 colunas** pela regra de `styles/attachments.css`
- **Acessibilidade:** preserve `:focus-visible` com contraste (anel de foco), `aria-label`/`title` coerentes, `aria-expanded` em disclosure, `role="status"` em avisos, botões com `type="button"`, e não comunique estado apenas por cor

## Checklist — alteração visual

- [ ] Identificar tokens/classes existentes antes de criar valores novos (cor, espaçamento, raio, ícone, z-index)
- [ ] Reutilizar componente existente em vez de criar variante visual parecida
- [ ] Se usar classe Tailwind nova, garantir que ela exista em `tailwind.css` (`npm run build:css` ou regra manual)
- [ ] Conferir alvo de toque ≥ 44px e que o elemento visual não cresceu só para atingir isso
- [ ] Testar em viewport larga e estreita (≈360px e mobile normal), com teclado aberto se possível
- [ ] Conferir popover/modal: cabe na tela, reposiciona em scroll/resize, fecha por Esc/clique fora, não cobre contador/clipe
- [ ] Conferir foco visível, contraste e textos com `aria-label`/`title`
- [ ] Salvar HTML/DOM alterado sem quebrar `tests/helpers/dom-fixture.js` (ele espelha `index.html`)
- [ ] Rodar `npm test` e os testes de UI relacionados

## Testes e conferência local

- Testes de referência: `tests/ui-refinement.test.js`, `tests/layout-lider-parceiro.test.js`, `tests/anexos-ui.test.js`, `tests/orientation.test.js`, `tests/sticky-headers.test.js`, `tests/gps-feedback.test.js`, `tests/ui.test.js`
- Servidor local obrigatório (`npx netlify dev` ou servidor HTTP estático — módulos ES falham em `file://`); limpar cache do service worker/hard refresh ao comparar CSS novo
- Medidas reais podem ser conferidas no navegador via `getBoundingClientRect()`/`getComputedStyle()` antes de fechar a mudança

## Situações a evitar

- ❌ Criar hex/px/raio novo quando existe token semântico em `styles/tokens.css`
- ❌ Usar classe Tailwind que não existe no `tailwind.css` estático
- ❌ Usar cor da paleta padrão do Tailwind (`bg-slate-50`, `text-gray-700`) — o projeto só usa os utilitários dos tokens; essas classes só existiriam no CSS depois de um rebuild
- ❌ Usar `!important` fora do bloco `prefers-reduced-motion` de `styles/overrides.css`
- ❌ Baixar texto visível abaixo de 12px (`0.75rem`)
- ❌ Aumentar o círculo/ícone visual para atingir 44px em vez de usar área de toque por pseudo-elemento
- ❌ Popover `position: absolute/fixed` sem margem/clamp da viewport ou sem reposicionar em scroll/resize
- ❌ Exibir overlay de orientação em qualquer tela estreita (o teclado Android dispara falso positivo)
- ❌ Reintroduzir picker nativo de data/hora ou trocar input flutuante por placeholder = label
- ❌ Inventar z-index fora das variáveis `--z-*`
- ❌ Remover `:focus-visible`, `aria-*` ou estado textual/role por causa de aparência
- ❌ Alterar tamanho de `.sec-head` em um único bloco — o padrão é global (1rem)
