# Identidade visual uniforme ("azul único") — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aplicar a identidade visual uniforme em toda a aplicação: azul único para estrutura/ações, cinza neutro, verde/vermelho/âmbar semânticos, tudo em caixa alta, componentes (botões, modais, cards, menu lateral, ícones) padronizados e desktop limitado a 640px.

**Architecture:** Tokens e componentes visuais centralizados em `style.css`; marcação de `index.html` e módulos geradores de UI (`datepicker.js`, `timepicker.js`, `sidebar.js`, `attachments.js`, `send.js`, `ui.js`, `dom.js`) passam a usar classes padronizadas e ícones SVG; testes/fixture ajustados ao novo texto do botão Enviar e ao título/opções do modal de confirmação.

**Tech Stack:** CSS estático, Tailwind estático (`tailwind.css`), JavaScript ES modules (vanilla), Vitest + jsdom.

**Spec:** `docs/superpowers/specs/2026-12-16-identidade-visual-uniforme-design.md`

## Global Constraints

- **Todo texto visível em caixa alta** (decisão de projeto): remover `text-transform: none` e aplicar uppercase global; nenhuma exceção.
- Azul primário `#2563eb` (hover `#1d4ed8`, ativo `#1e40af`); verde `#16a34a`; vermelho `#dc2626`; âmbar de atenção `#b45309`.
- Raio 10px em cards, campos, botões, modais, itens e upload; 8px em selos/números/dias; 20px no container; sem botão comprimido de 30px.
- Cards de seção: borda 1px `#bfdbfe`, cabeçalho `#eff6ff` sem degradê, número sempre azul `#2563eb` (remover cores por seção).
- Campos: vazio azul / preenchido verde / erro vermelho; **erro sempre vence preenchido**; larguras e grades atuais preservadas.
- Botões sem degradê, sem emoji, sem mudança de tamanho/posição no hover; foco visível em todos os controles interativos (contorno azul 2px/offset 2px; branco no lightbox).
- Modais: título 16px 700, corpo 14px 400 `#475569`, ações centralizadas (cancelar à esquerda, principal à direita), confirmação destrutiva com botão vermelho.
- Desktop: container máximo 640px centralizado; menu lateral máximo 640px centralizado; no celular, ambos em largura total.
- Sem novas dependências; sem mudança de backend, persistência, validações ou conteúdo do email.
- Fluxo do projeto: branch → commit → push → PR → CI `lint-and-test` verde → merge; Husky ajusta `CACHE_NAME` sozinho.

## Review Focus

- Campo preenchido + inválido (coordenadas) precisa ficar visualmente vermelho, nunca verde.
- Layout em 330–390px não pode estourar largura nem cortar placeholders de data/hora/coordenadas.
- Menu lateral e overlay no desktop: fechar/abrir continua funcionando e o menu fica alinhado à coluna de 640px.
- `showConfirm` sem opções mantém comportamento atual (título padrão, botão azul); com `{ destructive: true }` vira botão vermelho; título por contexto é exibido.
- Botão Enviar mantém o ícone ao alternar "Enviando..." → "Enviar"; clique/disabled continuam iguais.

---

### Task 1: Tokens, tipografia, cards, campos e botões em `style.css`

**Files:**

- Modify: `style.css`

**Interfaces:**

- Consumes: classes existentes `.sec-card`, `.sec-head`, `.sec-num`, `.btn`, `.btn-primary`, `.btn-secondary`, `.btn-success`, `.btn-new-form`, `.hamburger`, `.container`.
- Produces: variáveis de cor/raio/sombra em `:root`; `.btn-danger`, `.btn-lg`; regras de foco uniformes; uppercase global; estado de erro com prioridade sobre preenchido; container com `max-width: 640px` do HTML preservado.

- [ ] **Step 1:** Adicionar tokens em `:root` e `text-transform: uppercase` no `body`; remover todos os `text-transform: none` (placeholder, select vazio, data, `.date-placeholder`).
- [ ] **Step 2:** Atualizar `.sec-card`, `.sec-head`, `.sec-num` e remover os blocos de cor por seção.
- [ ] **Step 3:** Reordenar/ajustar estados dos campos (escopo `.sec-card`, ignorar checkboxes) deixando erro por último; remover `max-width: none !important` do `.container`.
- [ ] **Step 4:** Reestilizar `.btn` e variantes (sem degradê/transform), adicionar `.btn-danger` e `.btn-lg`, ajustar `#btn-enviar`, `.btn-new-form`, `.hamburger`, `.sidebar-close` e focos visíveis.
- [ ] **Step 5:** Verificar com `npm.cmd test` (suíte existente deve continuar verde) e conferir visual depois das demais tasks.

### Task 2: Modais, menu lateral, anexos, orientação e ícones em `style.css`

**Files:**

- Modify: `style.css`

**Interfaces:**

- Consumes: tokens da Task 1.
- Produces: classes `.modal-overlay`, `.modal`, `.modal-title`, `.modal-body`, `.modal-actions`, `.upload-warning`, `.upload-icon`, `.sidebar` responsivo (640px centralizado no desktop), `.file-upload-area`, `.lightbox-close`.

- [ ] **Step 1:** Definir estilos dos modais/overlay e do menu lateral (item, status, ações, busca neutra, fechar).
- [ ] **Step 2:** Definir estilos de upload, aviso de mínimo, placeholder de Retorno, orientação e lightbox; ajustar `.ret-placeholder`/ícones para SVG.
- [ ] **Step 3:** Garantir `:focus-visible` em `.btn`, `.hamburger`, `.sidebar-close`, `.sidebar-btn`, `.date-picker-nav-btn`, `.date-picker-day`, `.time-picker-wheel`, `.coord-refresh`, `.file-upload-area`, `.lightbox-close`.

### Task 3: Marcação de `index.html`

**Files:**

- Modify: `index.html`

**Interfaces:**

- Consumes: classes das Tasks 1–2.
- Produces: hamburger SVG; placeholder de Retorno com SVG; upload com SVG e aviso sem estilo inline; botão Enviar com SVG + `<span class="btn-label">Enviar</span>`; modais com `.modal-title`/`.modal-body`/`.modal-actions` (títulos novos em confirmação, anexos e envio; ordem Fechar → Novo registro; confirmação com `aria-labelledby="confirm-modal-title"`); ícone de orientação SVG.

- [ ] **Step 1:** Aplicar SVGs e ajustes de upload/envio/orientação.
- [ ] **Step 2:** Padronizar todos os modais, incluindo `#confirm-modal-title` e ordem de botões do `#send-modal`.

### Task 4: Módulos JS e fixture/testes

**Files:**

- Modify: `scripts/datepicker.js`, `scripts/timepicker.js`, `scripts/sidebar.js`, `scripts/attachments.js`, `scripts/send.js`, `scripts/ui.js`, `scripts/dom.js`
- Modify: `tests/helpers/dom-fixture.js`, `tests/send.test.js`, `tests/ui.test.js` (e demais testes afetados)

**Interfaces:**

- Consumes: classes das Tasks 1–3; `showConfirm(message, confirmLabel, options)` com `options = { title, destructive }`.
- Produces: `DOM.confirmModalTitle`; títulos de modal via `.modal-title`; setas de mês e botões do menu lateral em SVG; rótulo "Enviando..."/"Enviar" no `.btn-label`; confirmações destrutivas com `{ destructive: true }`.

- [ ] **Step 1:** `ui.js`/`dom.js`/`index.html`: `showConfirm` com título padrão "Confirmar Ação" e variante destrutiva; adicionar `confirm-modal-title` ao fixture.
- [ ] **Step 2:** `sidebar.js` (SVGs lápis/lixeira, textos "Editar"/"Excluir"), `attachments.js` (classe do preview), `send.js` (label via `.btn-label`), `datepicker.js`/`timepicker.js` (overlay/modal/título classes, chevrons SVG).
- [ ] **Step 3:** Atualizar chamadas de `showConfirm` destrutivas (`sidebar.js` excluir, `app.js` remover antigos) e contextuais (`iniciais.js` atualizar coordenadas, `send.js` reenviar).
- [ ] **Step 4:** Atualizar `tests/helpers/dom-fixture.js` e testes de botão Enviar/`showConfirm`; adicionar testes para título/destructive de `showConfirm` e para o label do Enviar.

### Task 5: Verificação, documentação e entrega

- [ ] **Step 1:** `npm.cmd run lint` (considerar avisos preexistentes de CRLF no working tree; validar arquivos alterados com prettier) e `npm.cmd test`.
- [ ] **Step 2:** Conferência visual com servidor local + Chrome headless em 390px e 1100px: inicial, preenchido, erro (coordenadas), menu lateral com registro, modais de confirmação/data/hora, parte inferior (anexos/revisão).
- [ ] **Step 3:** Prettier nos arquivos alterados; commit, push, PR, aguardar CI e mesclar.
