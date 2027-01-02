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
- **Raios:** `--radius-sm` 8px, `--radius-md` 10px, `--radius-lg` 12px, `--radius-container` 20px, `--radius-pill` 999px
- **Cores semânticas:** `--color-primary*`, `--color-success*`, `--color-danger*`, `--color-warning*`, `--color-text*`, `--color-surface*`, `--color-border*`, `--color-overlay`, `--color-field-*` (vazio/preenchido/erro). Comentários no CSS lembram que texto normal precisa de contraste ≥ 4,5:1 (ex.: `--color-success` foi escurecido para 5:1)
- **Ícones:** `--icon-sm` 16px, `--icon-md` 18px, `--icon-lg` 20px, `--icon-xl` 24px
- **Movimento:** `--transition-fast` 0,15s, `--transition-normal` 0,2s, `--transition-slow` 0,3s, `--ease-standard`; existe `@media (prefers-reduced-motion: reduce)`
- **Camadas:** `--z-header`, `--z-sidebar`, `--z-sidebar-overlay`, `--z-toast`, `--z-modal`, `--z-lightbox`, `--z-orientation` (não inventar z-index solto)

### Classes compartilhadas e tipografia

- `scripts/styles.js` exporta `INPUT_CLASS` e `SELECT_CLASS` (campos com fonte 17px, raio 10px, foco com anel). Reutilize em vez de repetir a string
- Cabeçalhos de seção `.sec-head` usam fonte de **1rem (16px)** e `.sec-num` 0,7rem; não altere tamanho de seção isoladamente sem revisar todas
- Reutilize os blocos existentes: `.sec-card`, `.sec-head`/`.sec-body`, `.modal-overlay`/`.modal`, `.btn`, `.preview-*`, `.sidebar-*`, `.form-group` e os padrões de campo flutuante

### Tailwind estático (armadilha comum)

- `tailwind.config.js` gera classes a partir de `index.html` e `scripts/**/*.js`; `tailwind-input.css` contém `@tailwind base/components/utilities`
- **O deploy não compila CSS:** `netlify/prepare-publish.cjs` apenas copia o `tailwind.css` já existente. Se usar uma classe utilitária nova, rode `npm run build:css` (ou adicione a regra manualmente ao `tailwind.css`; lembre que um build futuro sobrescreve edição manual)
- Classes usadas dinamicamente em strings de JS precisam existir no CSS compilado; classes só em CSS próprio devem ir para a camada correspondente em `styles/`
- Evite inline style para aparência fixa; inline só para valores dinâmicos (ex.: `left`/`top` de popover)

## Padrões mobile do projeto

- **Área de toque ≥ 44px** para todo controle interativo. Botões visualmente menores (ex.: `i` com 24px, contador 28px, clipe 28px) mantêm alvo de 44px com pseudo-elemento: elemento `position: relative` + `::after { content: ''; position: absolute; inset: -Npx; }` e `touch-action: manipulation`
- **Campos com label flutuante:** o placeholder do input é `' '` ou exemplo curto (`FIELD_PLACEHOLDERS` em `scripts/iniciais.js`); o label sobreposto é quem identifica o campo. Não coloque o label como placeholder
- **Data e hora usam pickers internos:** `scripts/datepicker.js` e `scripts/timepicker.js`; o input é somente-leitura e o seletor nativo nunca abre. Preserve isso ao estilizar/alterar campos
- **Cabeçalhos fixos:** `.app-header` sticky no topo com altura `--app-header-height` + safe area; `.sec-head.is-stuck` é alternado por `scripts/sticky-headers.js` (lê a altura real do header e a variável CSS). Respeite `scroll-margin-top`
- **Popovers/modais fixos:** use `position: fixed`, margem de 8px da viewport e clamp para não sair da tela (exemplo: `positionAnexosInfoPopover()` em `scripts/attachments.js`); reposicione em `resize` e `scroll`; feche por botão, clique fora e `Esc`, restaurando foco quando fizer sentido
- **Modo retrato:** `manifest.json` tem `"orientation": "portrait"`; `lockPortraitOrientation()` (`scripts/orientation.js`) tenta `screen.orientation.lock('portrait')` e ignora recusa; o overlay CSS `.orientation-overlay` só aparece em paisagem real (`@media (orientation: landscape) and (max-height: 500px) and (min-width: 500px)`) — não use largura sozinha para exibir overlay, pois o teclado Android reduz o viewport
- **Breakpoints existentes:** `@media (max-width: 360px)` para telas muito estreitas, `@media (min-width: 641px)` para desktop; grades de preview usam `grid-cols-4 max-sm:grid-cols-2`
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
- ❌ Aumentar o círculo/ícone visual para atingir 44px em vez de usar área de toque por pseudo-elemento
- ❌ Popover `position: absolute/fixed` sem margem/clamp da viewport ou sem reposicionar em scroll/resize
- ❌ Exibir overlay de orientação em qualquer tela estreita (o teclado Android dispara falso positivo)
- ❌ Reintroduzir picker nativo de data/hora ou trocar input flutuante por placeholder = label
- ❌ Inventar z-index fora das variáveis `--z-*`
- ❌ Remover `:focus-visible`, `aria-*` ou estado textual/role por causa de aparência
- ❌ Alterar tamanho de `.sec-head` em um único bloco — o padrão é global (1rem)
