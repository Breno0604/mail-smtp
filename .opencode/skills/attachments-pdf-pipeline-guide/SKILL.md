---
name: attachments-pdf-pipeline-guide
description: 'Use quando alterar upload, tipos aceitos, compressão de imagem/PDF, pré-visualização/lightbox, limites ou preparo de anexos para envio (attachments.js, compress.js, pdf-render.js, pdf-compress.js, send-attachments.js, limits.js). Não use para textos/estados do Setor 4 (ui-text-guide) nem gravação/quota (persistence-data-integrity-guide).'
---

# Guia do Pipeline de Anexos e PDF

## Quando usar

- Alterar upload, validação de tipo/tamanho, contagem ou remoção de anexos
- Mexer em compressão de imagem (`compress.js`), renderização/compressão de PDF (`pdf-render.js`, `pdf-compress.js`) ou pré-visualização/lightbox
- Alterar o preparo dos anexos para envio (`send-attachments.js`) ou limites de tamanho
- Investigar anexo que não salva, PDF que não abre, envio grande demais ou consumo de memória

Para textos, estados vazios, popover e cabeçalho do Setor 4, use `ui-text-guide` e a seção "Setor 4 — Anexos" de `feature-development-guide`. Para gravação/quota, use `persistence-data-integrity-guide`. Para UI/CSS, use `ui-design-system-mobile-guide`.

## Limites e regras de negócio (`scripts/limits.js`)

| Constante                      | Valor | Onde vale                                          |
| ------------------------------ | ----- | -------------------------------------------------- |
| `ATTACHMENTS_MIN`              | 2     | Validação de mínimo (modal `showAnexosModal`)      |
| `ATTACHMENTS_MAX`              | 12    | Contador, upload, validação e backend              |
| `MAX_FILE_SIZE_MB` / `_BYTES`  | 8 MB  | Validação por arquivo                              |
| `MAX_TOTAL_SIZE_MB` / `_BYTES` | 4 MB  | Soma dos anexos já comprimidos no envio do cliente |

- O backend (`netlify/functions/send.cjs`) **espelha de propósito** os valores por ser outro runtime: aceita até 12 anexos, até 8 MB cada e payload JSON ≤ 10 MB. A duplicação é coberta por `tests/send-backend.test.js` — mude os dois lados juntos.
- O teto de 4 MB no cliente existe porque 4 MB brutos ≈ 5,33 MB em base64, abaixo do limite de ~6 MB das Netlify Functions (comentário em `limits.js`).
- Textos do Setor 4 em `index.html` e no modal têm números fixos; se mudar limites, atualize-os também (ver `ui-text-guide`).

## Fluxo do arquivo até o envio

### 1. Entrada e estado

- `scripts/attachments.js`:
  - `handleUploadClick()` bloqueia quando `state.attachments.length > ATTACHMENTS_MAX` (em 12/12 ainda permite adicionar para o usuário ver o excesso).
  - `handleFileChange(e)` aceita somente `isSupportedAttachment(file)` (`attachment-types.js`: imagem por MIME `image/*` ou PDF por MIME/extensão `.pdf`), avisa `${rejectedCount} arquivo(s) ignorado(s) — apenas imagens e PDFs são permitidos.`, adiciona todos os aceitos em `state.attachments` (sem cortar no limite; o excesso vira miniaturas + aviso no Setor 4, sem banner no topo), chama `renderPreviews()`, `updateFileCount()`, zera `DOM.fileInput.value` e persiste com `saveState()`.
  - `updateFileCount()` mostra `N/12`; acima de 12 exibe `#anexos-limit-warning` com `getAttachmentExcessMessage` (`limits.js`) e desabilita o clipe; a validação de envio (`validateSection4`) bloqueia com modal específico de excesso.
  - `removeFile(index)` remove do array, re-renderiza, atualiza contagem e salva.
- `renderPreviews()`:
  - Revoga todas as `ObjectURL` anteriores antes de recriar a grade (`previewObjectUrls`); guarda as novas URLs para revogação futura.
  - PDF usa `renderPdfThumbnail(file)` com fallback visual "PDF" e badge; imagem usa `URL.createObjectURL(file)`.
  - Usa `previewRenderId` + `isConnected` para ignorar thumbnails atrasados de renderizações antigas.
  - Clique abre lightbox de imagem ou `openPdfViewer` (PDF); `closeLightbox()` fecha/destrói o visualizador ativo e devolve o foco ao elemento que abriu.

### 2. Compressão de imagem (`scripts/compress.js`)

- `compressImageFile(file)`: se `file.size <= SKIP_SIZE` (670 KB) ou não for imagem, devolve o arquivo intacto; cache por arquivo em `WeakMap` (apaga entrada em rejeição).
- Limites de saída: `MAX_SIZE = 650 KB`, `MAX_IMAGE_DIMENSION = 2048`; `MAX_SIZE`/`SKIP_SIZE`/`MAX_IMAGE_DIMENSION` vêm de `scripts/utils.js` (exportados junto com `toBase64`, `loadImage`).
- JPEG: qualidades `0.85 → 0.8 → 0.75 → 0.7`; se ainda passar, reduz largura em 20% até 10 vezes com qualidade `0.75`.
- PNG: tenta PNG reduzindo dimensões até 10 vezes; se não couber, converte para JPEG em fundo branco (`0.75`).
- Saída renomeada com sufixo `_red.jpg` ou `_red.png`; erros trazem o nome do arquivo.
- `compressAttachments(files)` gera payload `{ filename, content(base64), encoding: 'base64', contentType }` (via `attachmentContentType`). `getTotalAttachmentBytes()` estima os bytes decodificados a partir do base64.
- A compressão é compartilhada entre persistência e envio pelo cache de `compressImageFile`.

### 3. PDF (`scripts/pdf-render.js`, `scripts/pdf-compress.js`)

- `pdf-render.js` carrega `pdfjs` sob demanda por import dinâmico de `./vendor/pdfjs/pdf.min.mjs` e worker `pdf.worker.min.mjs`; `pdf-compress.js` carrega `pdf-lib` dinamicamente de `./vendor/pdf-lib/pdf-lib.esm.min.js`.
- Guardas de canvas para celular: `MAX_CANVAS_PIXELS = 12_000_000`, `MAX_CANVAS_DIMENSION = 8192`, `MAX_VIEWER_SCALE = 3`; thumbnail padrão 360px, visualizador 1400px.
- `renderPdfThumbnail()` tem cache `WeakMap`; `openPdfViewer()` controla visualizador ativo e limpa `loadingTask` (destruir ao fechar/abrir outro); `rasterizePdfPages()` rasteriza páginas para JPEG (usado na compressão).
- `optimizePdf(file, { maxBytes })`: tenta os tiers `PDF_COMPRESSION_TIERS` (1240/0.8, 1240/0.6, 900/0.7, 800/0.5 — largura máxima/qualidade JPEG), rasteriza páginas e monta novo PDF com `buildPdfFromJpegs`; guarda o menor resultado que ficou menor que o original e retorna assim que couber em `maxBytes`; se nada reduzir, devolve o arquivo original; cache por `(file, maxBytes)`; erro vira `Não foi possível processar o PDF "${file.name}".` com `cause`.

### 4. Preparo para envio (`scripts/send-attachments.js` + `send.js`)

- `prepareSendAttachments(files, { maxTotalBytes, onOptimizingPdf })`:
  1. Comprime imagens (`compressAttachments`).
  2. Se o total já cabe em `maxTotalBytes`, retorna `{ payload, replacements: [] }`.
  3. Se exceder, só tenta PDFs; se não houver PDF ou se apenas os não-PDF já ocuparem o limite, retorna sem otimizar.
  4. Ordena PDFs do maior para o menor; para cada um calcula `targetBytes = currentBytes - excess - 2` (folga para arredondamento base64), chama `optimizePdf`, substitui o payload quando reduz e registra `{ original, optimized }`.
  5. Chama `onOptimizingPdf` uma vez antes da primeira otimização (em `send.js`: botão vira "Otimizando PDF...", `aria-busy`, classe `is-loading`).
  6. Se ainda exceder, lança erro `name: 'PdfBudgetError'` com mensagem listando os PDFs a remover/reduzir; `send.js` mostra `showSendModal`.
- `send.js` também verifica o total após o preparo: acima do limite mostra "Os anexos somam X MB após a compressão e excedem o limite total de Y MB..." e aborta. Em sucesso, troca os anexos originais pelos otimizados em `state.attachments` e salva de novo se houve substituição.
- Se `prepareSendAttachments` lançar (compressão/PDF), `send.js` loga `COMPRESS_FAILED` (com `redactAttachmentNames`) e mostra erro.

## Checklist — alterar tipos/limites

- [ ] Atualizar `scripts/limits.js` e espelhar em `netlify/functions/send.cjs` (12/8 MB/10 MB) quando aplicável
- [ ] Atualizar textos fixos do Setor 4 (`index.html`, `showAnexosModal`) conforme `ui-text-guide`
- [ ] Atualizar `attachment-types.js` e o `accept` do `#file-input` se novos tipos forem aceitos
- [ ] Atualizar validação em `scripts/validation.js` e testes `tests/validation.test.js`, `tests/attachments.test.js`, `tests/anexos-ui.test.js`, `tests/send-backend.test.js`
- [ ] Confirmar que contador, estado de excesso (miniaturas de todos, aviso para remover, clipe bloqueado acima de 12) e reset continuam coerentes (`updateFileCount`, `resetAttachmentUi`)

## Checklist — alterar compressão/PDF

- [ ] Preservar os limites de canvas e o fallback (imagem/PDF que não reduz continua utilizável)
- [ ] Manter caches `WeakMap` e limpar em rejeição
- [ ] Manter `destroy()` de loading task, fechamento do visualizador e revogação de `ObjectURL`s
- [ ] Manter imports dinâmicos de `scripts/vendor/**` (não adicionar esses arquivos ao `STATIC_ASSETS`; ver `pwa-offline-release-guide`)
- [ ] Garantir que `contentType` e extensão do arquivo comprimido batem (`image/jpeg`/`_red.jpg`, `image/png`/`_red.png`, PDF `application/pdf`)
- [ ] Atualizar `tests/compress.test.js`, `tests/pdf-render.test.js`, `tests/pdf-compress.test.js`, `tests/pdf-vendor.test.js`, `tests/send-attachments.test.js`

## Checklist — alterar envio de anexos

- [ ] Manter `prepareSendAttachments` puro o suficiente para testar com `maxTotalBytes` e `onOptimizingPdf` injetados
- [ ] Manter callback único, ordem maior→menor e a folga de 2 bytes
- [ ] Testar cenários: sem PDFs, PDF que reduz, PDF que não reduz, mistura imagem+PDF, total maior que o limite, falha de PDF
- [ ] Conferir `tests/send-attachments.test.js`, `tests/send.test.js` e `tests/send-backend.test.js`

## Situações a evitar

- ❌ Aceitar qualquer arquivo ou confiar só na extensão para imagem (use `attachment-types.js`)
- ❌ Gravar anexo no `records` ou salvar imagem sem passar por `compressImageFile`
- ❌ Esquecer de revogar `ObjectURL`s ou destruir o loading task do PDF (vazamento de memória)
- ❌ Colocar `scripts/vendor/pdf*` no `STATIC_ASSETS` (aumenta o install em cerca de 2,3 MB)
- ❌ Assumir que `optimizePdf` sempre reduz — ele devolve o original quando não compensa
- ❌ Alterar limites só no cliente ou só no backend
- ❌ Silenciar erro de compressão/PDF sem mostrar mensagem ao usuário
- ❌ Desligar `redactAttachmentNames` ao reportar erro de envio (vaza nome real em alerta)
- ❌ Mexer nos textos/estados do Setor 4 sem consultar `ui-text-guide` e a seção própria em `feature-development-guide`
