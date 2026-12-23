# Anexos PDF com miniatura, visualizador e otimização adaptativa — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permitir anexar PDFs junto com fotos (contando no limite de 2 a 12), mostrar miniatura da primeira página, visualizar todas as páginas com rolagem e otimizar PDFs apenas no envio quando o conjunto passar de 4 MB.

**Architecture:** Módulos novos isolam o domínio de PDF: `attachment-types.js` (tipos puros), `pdf-render.js` (pdf.js local para miniatura/visualizador/rasterização), `pdf-compress.js` (pdf-lib para remontar PDF otimizado) e `send-attachments.js` (orçamento adaptativo do envio). `attachments.js` cuida da seleção/miniatura/lightbox; `send.js` orquestra o envio e persiste o PDF otimizado somente após sucesso. Bibliotecas são vendorizadas em `scripts/vendor/` e pré-cacheadas pelo service worker.

**Tech Stack:** JavaScript ES modules (sem bundler), pdfjs-dist 6.5.438, pdf-lib 1.17.1, Canvas API, HTML/CSS estático, Vitest + jsdom, ESLint/Prettier, Husky.

**Spec:** `docs/superpowers/specs/2026-12-23-anexos-pdf-design.md`

## Global Constraints

- `ATTACHMENTS_MIN = 2`, `ATTACHMENTS_MAX = 12` valem para imagens + PDFs; `MAX_FILE_SIZE_BYTES = 8 MB` por arquivo; `MAX_TOTAL_SIZE_BYTES = 4 MB` somando anexos após compressão/otimização.
- Constantes de imagem preservadas: `MAX_SIZE = 650 * 1024`, `SKIP_SIZE = 670 * 1024`, `MAX_IMAGE_DIMENSION = 2048`.
- PDFs ficam originais no estado/rascunho; otimização só acontece no envio e somente quando o total passar de 4 MB. PDF nunca é convertido em imagem para envio.
- Escada fixa de otimização: `{ maxWidth: 1240, quality: 0.8 }`, `{ maxWidth: 1240, quality: 0.6 }`, `{ maxWidth: 900, quality: 0.7 }`, `{ maxWidth: 800, quality: 0.5 }`.
- Bibliotecas vendorizadas e locais (sem CDN): `scripts/vendor/pdfjs/pdf.min.mjs`, `scripts/vendor/pdfjs/pdf.worker.min.mjs`, `scripts/vendor/pdf-lib/pdf-lib.esm.min.js` (+ arquivos de licença). Versões fixas `pdfjs-dist@6.5.438` e `pdf-lib@1.17.1` em `devDependencies`.
- Sem mudança no backend (`netlify/functions/send.cjs`) e sem mudança de schema do IndexedDB (`mail-mvp` v3). O campo extra `contentType` no anexo é apenas repassado ao nodemailer.
- Textos exatos: área de upload `Selecionar imagens ou PDFs` / `Clique para selecionar imagens ou PDFs`; aviso `Mínimo 2 anexos (imagens ou PDFs)`; erro de tipo `<n> arquivo(s) ignorado(s) — apenas imagens e PDFs são permitidos.`; status `Carregando PDF...` / `Não foi possível exibir o PDF.`; botão `Otimizando PDF...`; erro de orçamento `Não foi possível reduzir os PDFs para caber no limite total de 4 MB. Remova ou reduza: <nomes>.`; erro de PDF `Não foi possível processar o PDF "<nome>".`
- Nomes de domínio em português; utilitários/funções em inglês. DOM via `DOM` de `dom.js` (novas entradas em `cacheDOM()`), sem `getElementById` fora dos módulos já permitidos.
- Sem dependência circular: `attachment-types` não importa ninguém; `pdf-render` importa só o vendor; `pdf-compress` importa `pdf-render` e o vendor; `send-attachments` importa `compress`, `pdf-compress`, `attachment-types`, `utils`, `limits`; `attachments` importa `attachment-types`, `pdf-render`, `limits`.
- Fluxo do projeto: não commitar direto em `main`. Implementar em branch `feat/anexos-pdf` a partir de `main`, commits pequenos por task, push, PR e merge somente com CI `lint-and-test` verde. Husky ajusta `CACHE_NAME` em `sw.js` automaticamente nos commits que mudam assets estáticos.
- Testes antes do código em cada task (TDD): escrever o teste, rodar e ver falhar pelo motivo certo, implementar mínimo, rodar o teste e depois `npm test` completo.

## Estratégia de execução (paralelismo)

- Ordem obrigatória: Task 1 cria vendor + `attachment-types.js`; Task 2 cria `pdf-render.js`. Só depois disso Tasks 3 e 4 podem rodar.
- **Tasks 3 e 4 podem rodar em paralelo** em worktrees/agentes separados, pois tocam arquivos disjuntos (`compress.js`/`pdf-compress.js` vs `attachments.js`/`index.html`/`style.css`/`dom.js`). Usar apenas o modelo atual `opencode-go/deepseek-v4.1-flash`. Integrar um commit de cada vez na branch `feat/anexos-pdf`.
- Task 5 depende da Task 3 (`optimizePdf` e `contentType`). Task 6 depende de todas as anteriores.
- Nenhum agente paralelo edita o mesmo arquivo; se um precisar de arquivo de outra task, usa a interface definida neste plano e mocka nos testes.

## Review Focus

- PDF com MIME vazio ou nome `.PDF` maiúsculo: deve ser aceito, ganhar miniatura e ser enviado como `application/pdf` (nunca `application/octet-stream`).
- PDF corrompido/protegido: miniatura cai no fallback sem erro não tratado; visualizador mostra `Não foi possível exibir o PDF.`; envio bloqueia com `Não foi possível processar o PDF "<nome>".` sem `markSendAttempt`/`fetch`.
- PDF vetorial/texto que cresce ao virar imagem: otimização nunca piora; devolve o original e, se o total continuar acima de 4 MB, bloqueia com a mensagem de orçamento.
- Usuário remove/troca anexos durante a otimização ou durante o fetch: anexo removido não é ressuscitado, status final vira `changed`, e o snapshot guarda exatamente o que foi enviado.
- PDF longo no celular: visualizador desenha páginas em sequência, fechar (botão/fundo/Esc) cancela renderização em andamento e destrói a tarefa; otimização para no primeiro degrau da escada que couber e nunca gera arquivo maior que o original.

---

### Task 1: Bibliotecas vendorizadas e tipos de anexo

**Files:**

- Modify: `package.json`, `package-lock.json`, `eslint.config.js`
- Create: `.prettierignore` (contém `scripts/vendor/`)
- Create: `scripts/vendor/pdfjs/pdf.min.mjs`, `scripts/vendor/pdfjs/pdf.worker.min.mjs`, `scripts/vendor/pdfjs/LICENSE`
- Create: `scripts/vendor/pdf-lib/pdf-lib.esm.min.js`, `scripts/vendor/pdf-lib/LICENSE.md`
- Create: `scripts/attachment-types.js`
- Test: `tests/attachment-types.test.js`, `tests/pdf-vendor.test.js`

**Interfaces:**

- Consumes: nenhum módulo do app.
- Produces:
  - `isImageFile(file): boolean`
  - `isPdfFile(file): boolean`
  - `isSupportedAttachment(file): boolean`
  - `attachmentContentType(file): string` — `file.type` quando presente; senão `application/pdf` para `.pdf`; senão `application/octet-stream`

- [ ] **Step 1: Escrever os testes falhando**

`tests/attachment-types.test.js`:

```js
import { describe, it, expect } from 'vitest';
import {
  isImageFile,
  isPdfFile,
  isSupportedAttachment,
  attachmentContentType,
} from '../scripts/attachment-types.js';

const makeFile = (name, type = '') => new File(['x'], name, { type });

describe('attachment types', () => {
  it('identifica PDF por MIME e por extensão sem diferenciar maiúsculas', () => {
    expect(isPdfFile(makeFile('doc.pdf', 'application/pdf'))).toBe(true);
    expect(isPdfFile(makeFile('doc.pdf', ''))).toBe(true);
    expect(isPdfFile(makeFile('FOTO.PDF', ''))).toBe(true);
    expect(isPdfFile(makeFile('foto.jpg', 'image/jpeg'))).toBe(false);
    expect(isPdfFile(null)).toBe(false);
  });

  it('identifica imagens e anexos suportados', () => {
    expect(isImageFile(makeFile('foto.jpg', 'image/jpeg'))).toBe(true);
    expect(isImageFile(makeFile('doc.pdf', 'application/pdf'))).toBe(false);
    expect(isSupportedAttachment(makeFile('foto.png', 'image/png'))).toBe(true);
    expect(isSupportedAttachment(makeFile('doc.pdf', 'application/pdf'))).toBe(true);
    expect(isSupportedAttachment(makeFile('nota.txt', 'text/plain'))).toBe(false);
  });

  it('resolve contentType com fallback seguro', () => {
    expect(attachmentContentType(makeFile('doc.pdf', 'application/pdf'))).toBe('application/pdf');
    expect(attachmentContentType(makeFile('doc.pdf', ''))).toBe('application/pdf');
    expect(attachmentContentType(makeFile('foto.jpg', 'image/jpeg'))).toBe('image/jpeg');
    expect(attachmentContentType(makeFile('nota.txt', 'text/plain'))).toBe('text/plain');
    expect(attachmentContentType(makeFile('sem-tipo', ''))).toBe('application/octet-stream');
  });
});
```

`tests/pdf-vendor.test.js`: usar `fs.existsSync` e tamanho > 0 para os três arquivos vendorizados (`pdf.min.mjs`, `pdf.worker.min.mjs`, `pdf-lib.esm.min.js`), `scripts/vendor/pdfjs/LICENSE` e `scripts/vendor/pdf-lib/LICENSE.md`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/attachment-types.test.js tests/pdf-vendor.test.js`
Expected: FAIL por módulo/arquivos inexistentes.

- [ ] **Step 3: Instalar versões fixas e copiar vendor**

```powershell
npm.cmd install --save-dev pdfjs-dist@6.5.438 pdf-lib@1.17.1
New-Item -ItemType Directory -Force scripts\vendor\pdfjs, scripts\vendor\pdf-lib
Copy-Item node_modules\pdfjs-dist\build\pdf.min.mjs scripts\vendor\pdfjs\pdf.min.mjs
Copy-Item node_modules\pdfjs-dist\build\pdf.worker.min.mjs scripts\vendor\pdfjs\pdf.worker.min.mjs
Copy-Item node_modules\pdf-lib\dist\pdf-lib.esm.min.js scripts\vendor\pdf-lib\pdf-lib.esm.min.js
Copy-Item node_modules\pdfjs-dist\LICENSE scripts\vendor\pdfjs\LICENSE
Copy-Item node_modules\pdf-lib\LICENSE.md scripts\vendor\pdf-lib\LICENSE.md
```

Adicionar `'scripts/vendor/'` ao array `ignores` de `eslint.config.js` (o ESLint não deve analisar os arquivos minificados de terceiros) e criar `.prettierignore` com `scripts/vendor/`.

Criar `scripts/attachment-types.js` com as quatro funções exportadas (`isPdfFile` aceita `type === 'application/pdf'` ou `/\.pdf$/i.test(name)`, usando string vazia quando não houver nome/tipo; `attachmentContentType` retorna `file.type` se não vazio, senão `isPdfFile(file) ? 'application/pdf' : 'application/octet-stream'`).

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/attachment-types.test.js tests/pdf-vendor.test.js`
Expected: PASS.

- [ ] **Step 5: Rodar o suíte e commitar**

Run: `npm.cmd test`
Expected: todos os testes existentes continuam verdes.
Commit: `git add package.json package-lock.json eslint.config.js .prettierignore scripts/vendor scripts/attachment-types.js tests/attachment-types.test.js tests/pdf-vendor.test.js` e `git commit -m "feat: adiciona bibliotecas locais de PDF e identificação de anexos"`.

---

### Task 2: Renderização de PDF (miniatura, visualizador e rasterização)

**Files:**

- Create: `scripts/pdf-render.js`
- Test: `tests/pdf-render.test.js`

**Interfaces:**

- Consumes: `scripts/vendor/pdfjs/pdf.min.mjs` via `import()` dinâmico e `pdf.worker.min.mjs` como `workerSrc`.
- Produces:
  - `renderPdfThumbnail(file, { maxWidth = 360 } = {})` → `Promise<string>` (data URL JPEG da página 1; cache `WeakMap<File, Promise<string>>`, limpa cache em erro).
  - `openPdfViewer(file, container, { maxWidth = 1400 } = {})` → `{ ready: Promise<void>, close: () => Promise<void> }`; limpa o container e anexa um `<canvas class="pdf-page-canvas">` por página; `close` é idempotente, cancela render em curso, destrói a tarefa de carregamento e limpa o container.
  - `rasterizePdfPages(file, { maxWidth, quality })` → `Promise<Array<{ bytes: Uint8Array, width: number, height: number }>>`; codifica cada página com `canvas.toBlob('image/jpeg', quality)`; destrói a tarefa em sucesso ou erro.

- [ ] **Step 1: Escrever `tests/pdf-render.test.js` falhando**

Mockar o vendor com `vi.hoisted` + `vi.mock('../scripts/vendor/pdfjs/pdf.min.mjs', ...)`:

```js
const { getDocumentMock, workerOptions } = vi.hoisted(() => ({
  getDocumentMock: vi.fn(),
  workerOptions: { workerSrc: '' },
}));
vi.mock('../scripts/vendor/pdfjs/pdf.min.mjs', () => ({
  GlobalWorkerOptions: workerOptions,
  getDocument: getDocumentMock,
}));
```

Helper `fakePdf(pageCount)` retorna `loadingTask` com `promise` resolvendo `{ numPages, getPage: vi.fn(async () => page) }` e `destroy: vi.fn(async () => {})`; `page` tem `getViewport: vi.fn(({ scale }) => ({ width: 600 * scale, height: 800 * scale }))` e `render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }))`. Mockar no teste `HTMLCanvasElement.prototype.toDataURL` → `'data:image/jpeg;base64,thumb'` e `toBlob` chamando `cb(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }))`.

Casos obrigatórios:

- `renderPdfThumbnail` retorna data URL, usa página 1, configura `workerOptions.workerSrc` terminando em `/scripts/vendor/pdfjs/pdf.worker.min.mjs` e chama `loadingTask.destroy`.
- Cacheia por `File`: duas chamadas no mesmo arquivo → `getDocument` uma vez; se rejeitar, cache é limpo e nova chamada tenta de novo.
- `openPdfViewer` com 3 páginas anexa 3 canvases `.pdf-page-canvas`, `ready` resolve; `close()` destrói a tarefa e esvazia o container; chamar `close()` duas vezes não lança.
- `close()` durante render pendente cancela a renderização (`renderTask.cancel`) e `ready` resolve sem rejeitar (tratar erro `{ name: 'RenderingCancelledException' }`).
- Erro de `getDocument` ou de renderização rejeita `ready` e chama `destroy`.
- `rasterizePdfPages(file, { maxWidth: 900, quality: 0.7 })` retorna 2 entradas com `bytes` `Uint8Array`, `width`/`height` do viewport e chama `toBlob` com `'image/jpeg', 0.7`; erro de render/toBlob nulo rejeita e chama `destroy`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/pdf-render.test.js`
Expected: FAIL por `scripts/pdf-render.js` inexistente.

- [ ] **Step 3: Implementar `scripts/pdf-render.js`**

- `loadPdfJs()` com promessa cacheada; `import('./vendor/pdfjs/pdf.min.mjs')`; em sucesso define `GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href`; em erro limpa a promessa.
- `openPdfDocument(file)` usa `getDocument({ data: new Uint8Array(await file.arrayBuffer()) })`; retorna `{ loadingTask, pdf }`.
- `renderPdfThumbnail`: viewport base `getViewport({ scale: 1 })`, escala `maxWidth / base.width`, canvas com `Math.max(1, Math.floor(viewport.width/height))`, `page.render({ canvasContext: ctx, viewport }).promise`, `canvas.toDataURL('image/jpeg', 0.8)`, `finally` destrói `loadingTask`.
- `openPdfViewer`: limpa `container`, mantém `cancelled`, `loadingTask`, `renderTask`; loop `for (let n = 1; n <= pdf.numPages; n++)`; escala `Math.min(3, Math.max(1, maxWidth / base.width))`; cria canvas `.pdf-page-canvas`, adiciona ao container, renderiza; `close()` marca `cancelled`, chama `renderTask.cancel()` se ativo, aguarda `renderTask.promise.catch(() => {})`, destrói `loadingTask`, limpa container. Erro real (não cancelado) rejeita `ready`; cancelado resolve.
- `rasterizePdfPages`: loop de páginas, canvas com `maxWidth / base.width`, `page.render`, `canvas.toBlob` via Promise (rejeitar `new Error` se `null` com nome do arquivo), converte blob em `Uint8Array(await blob.arrayBuffer())`; `finally` destrói `loadingTask`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/pdf-render.test.js`
Expected: PASS.

- [ ] **Step 5: Commitar**

`git add scripts/pdf-render.js tests/pdf-render.test.js` e `git commit -m "feat: renderiza miniatura e páginas de PDF com pdf.js local"`.

---

### Task 3: Otimização adaptativa de PDF e contentType do anexo

**Files:**

- Create: `scripts/pdf-compress.js`
- Modify: `scripts/compress.js`
- Test: `tests/pdf-compress.test.js`, `tests/compress.test.js`

**Interfaces:**

- Consumes: `rasterizePdfPages` de `pdf-render.js`; `attachmentContentType` de `attachment-types.js`; `scripts/vendor/pdf-lib/pdf-lib.esm.min.js` via `import()` dinâmico.
- Produces:
  - `PDF_COMPRESSION_TIERS` = `[{ maxWidth: 1240, quality: 0.8 }, { maxWidth: 1240, quality: 0.6 }, { maxWidth: 900, quality: 0.7 }, { maxWidth: 800, quality: 0.5 }]`
  - `buildPdfFromJpegs(pages)` → `Promise<Uint8Array>` (`PDFDocument.create`, `embedJpg`, `addPage([width, height])`, `drawImage(image, { x: 0, y: 0, width, height })`, `save`)
  - `optimizePdf(file, { maxBytes, rasterize = rasterizePdfPages, buildPdf = buildPdfFromJpegs } = {})` → `Promise<File>`; cache por `File` + `maxBytes`; retorna `File` com `name` e `type: 'application/pdf'`; devolve o próprio `file` se nenhum degrau reduzir; erros viram `Error('Não foi possível processar o PDF "<nome>".')`.

- [ ] **Step 1: Escrever testes falhando**

`tests/pdf-compress.test.js`:

- Mockar `../scripts/vendor/pdf-lib/pdf-lib.esm.min.js` com `PDFDocument.create` falso para testar `buildPdfFromJpegs` (verificar `embedJpg` chamado com `bytes`, `addPage([width, height])`, `drawImage` com dimensões e retorno `Uint8Array` do `save`). O mock do pdf-lib deve ser feito com `vi.mock` no topo do arquivo de teste; para os testes de `optimizePdf` passar `rasterize` e `buildPdf` falsos por parâmetro.
- Casos de `optimizePdf`:
  - escada: `rasterize`/`buildPdf` falsos devolvem 9000 bytes no 1º degrau, 5000 no 2º; chamada com `{ maxBytes: 6000 }` retorna `File` de 5000 bytes, `type 'application/pdf'`, nome igual, e `rasterize` foi chamado com `{ maxWidth: 1240, quality: 0.8 }` e depois `{ maxWidth: 1240, quality: 0.6 }` (para no primeiro que couber, sem chamar 3º/4º).
  - retorna o original quando todos os degraus geram >= tamanho original.
  - retorna o menor resultado (< original) quando nenhum degrau atinge `maxBytes`.
  - cache: mesma `file` + mesmo `maxBytes` retorna o mesmo `File` e não repete `rasterize`; rejeição limpa o cache e permite retry.
  - erro de `rasterize`/`buildPdf` rejeita com `Não foi possível processar o PDF "doc.pdf".`
- `tests/compress.test.js`: adicionar asserções de `contentType`:
  - `doc.pdf` (`application/pdf`) → `result[0].contentType === 'application/pdf'`
  - `small.jpg` → `'image/jpeg'`
  - arquivo `'doc.pdf'` com `type: ''` → `'application/pdf'`

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/pdf-compress.test.js tests/compress.test.js`
Expected: FAIL por `pdf-compress.js` inexistente e `contentType` ausente.

- [ ] **Step 3: Implementar**

`scripts/compress.js`: importar `attachmentContentType` de `attachment-types.js`; em `compressAttachments`, incluir `contentType: attachmentContentType(compressed)` em cada objeto.

`scripts/pdf-compress.js`:

```js
const PDF_COMPRESSION_TIERS = [
  { maxWidth: 1240, quality: 0.8 },
  { maxWidth: 1240, quality: 0.6 },
  { maxWidth: 900, quality: 0.7 },
  { maxWidth: 800, quality: 0.5 },
];
```

- `buildPdfFromJpegs(pages)`: import dinâmico `const { PDFDocument } = await import('./vendor/pdf-lib/pdf-lib.esm.min.js')`; cria doc; para cada página `embedJpg(page.bytes)`, `addPage([page.width, page.height])`, `drawImage(image, { x: 0, y: 0, width: page.width, height: page.height })`; retorna `await doc.save()`.
- `optimizePdf(file, options = {})`: verificar cache `WeakMap<File, Map<number, Promise<File>>>`; executar `runOptimization(file, maxBytes, rasterize, buildPdf)`; em erro limpar entrada do cache e rejeitar com `Error(\`Não foi possível processar o PDF "${file.name}".\`)`; em sucesso armazenar promessa no cache.
- `runOptimization`: iterar `PDF_COMPRESSION_TIERS`; `const pages = await rasterize(file, { maxWidth, quality }); const bytes = await buildPdf(pages);` (converter para `Uint8Array` se necessário); guardar menor candidato `< file.size`; se `bytes.byteLength <= maxBytes` retornar `new File([bytes], file.name, { type: 'application/pdf' })` imediatamente; ao final retornar `File` do menor candidato ou `file`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/pdf-compress.test.js tests/compress.test.js`
Expected: PASS.

- [ ] **Step 5: Commitar**

`git add scripts/pdf-compress.js scripts/compress.js tests/pdf-compress.test.js tests/compress.test.js` e `git commit -m "feat: otimiza PDF em degraus e envia contentType nos anexos"`.

---

### Task 4: Interface de anexos (PDF na seleção, miniatura e visualizador)

**Files:**

- Modify: `index.html`, `scripts/dom.js`, `scripts/attachments.js`, `style.css`
- Modify: `tests/helpers/dom-fixture.js`, `tests/dom.test.js`, `tests/attachments.test.js`, `tests/matrix-fields-validation.test.js`

**Interfaces:**

- Consumes: `isPdfFile`, `isSupportedAttachment` de `attachment-types.js`; `renderPdfThumbnail`, `openPdfViewer` de `pdf-render.js`; `ATTACHMENTS_MAX` de `limits.js`.
- Produces: `DOM.lightboxPdf`, `DOM.lightboxPdfStatus`; classes CSS `.preview-badge`, `.preview-pdf-fallback`, `.preview-pdf-image`, `.lightbox-pdf`, `.lightbox-pdf-status`, `.pdf-page-canvas`; comportamento de clique/close no lightbox.

- [ ] **Step 1: Atualizar testes para o novo comportamento (falhando)**

`tests/helpers/dom-fixture.js`: adicionar `#lightbox-pdf-status` e `#lightbox-pdf` dentro de `#lightbox`; atualizar input de upload com `accept="image/*,application/pdf,.pdf"` e textos/aria-label novos; atualizar `aria-label` da área de upload.

`tests/dom.test.js`: esperar `DOM.lightboxPdf` e `DOM.lightboxPdfStatus` como `HTMLElement` no primeiro teste.

`tests/attachments.test.js`: mockar `../scripts/pdf-render.js` no topo com `vi.hoisted`:

```js
const { renderThumbnailMock, openPdfViewerMock } = vi.hoisted(() => ({
  renderThumbnailMock: vi.fn(),
  openPdfViewerMock: vi.fn(),
}));
vi.mock('../scripts/pdf-render.js', () => ({
  renderPdfThumbnail: renderThumbnailMock,
  openPdfViewer: openPdfViewerMock,
}));
```

No `beforeEach`: `renderThumbnailMock.mockResolvedValue('data:image/jpeg;base64,thumb')`; `openPdfViewerMock.mockReturnValue({ ready: Promise.resolve(), close: vi.fn(() => Promise.resolve()) })`.
Casos novos/ajustados:

- `handleFileChange` aceita PDF (`application/pdf`) junto com imagem; `state.attachments` contém ambos e `fileCount` mostra `2 / 12`.
- Rejeita `.txt` com mensagem contendo `apenas imagens e PDFs são permitidos`.
- `renderPreviews` de PDF cria `.preview-item` com `.preview-badge` texto `PDF`, chama `renderThumbnailMock(file)` e, após resolver, exibe `<img>` com `src` data URL e classe `preview-pdf-image`; em rejeição mantém `.preview-pdf-fallback` e não gera erro não tratado.
- Miniatura atrasada de PDF removido/rerenderizado não aparece na grade nova (usar promessa adiada; após `renderPreviews`/remoção resolver a promessa antiga e verificar que a grade não contém imagem daquele arquivo).
- Clique no cartão de PDF: `DOM.lightbox` visível, `DOM.lightboxImg.classList.contains('hidden') === true`, `DOM.lightboxPdf` sem `hidden`, `DOM.lightboxPdfStatus` texto `Carregando PDF...`; `openPdfViewerMock` chamado com `(file, DOM.lightboxPdf, { maxWidth: 1400 })` (ou opções equivalentes definidas); quando `ready` resolve, status fica oculto; `closeLightbox` chama `close`, esvazia `DOM.lightboxPdf`, oculta `lightboxPdf` e reexibe `lightboxImg`.
- `ready` rejeitando mostra `Não foi possível exibir o PDF.` no status.
- Clique em imagem continua apenas preenchendo `DOM.lightboxImg.src` e não chama `openPdfViewer`.
- `matrix-fields-validation.test.js` T16: atualizar título/caso para aceitar PDF além de imagem e continuar rejeitando `.txt`; manter limites 2/12 e tamanho.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/dom.test.js tests/attachments.test.js tests/matrix-fields-validation.test.js`
Expected: FAIL nos novos elementos/comportamentos.

- [ ] **Step 3: Implementar HTML/DOM/CSS/JS**

`index.html`:

- Upload: `aria-label="Selecionar imagens ou PDFs"` na área e no input, texto `Clique para selecionar imagens ou PDFs`, aviso `Mínimo 2 anexos (imagens ou PDFs)`, `accept="image/*,application/pdf,.pdf"`.
- Lightbox: após `#lightbox-img`, adicionar `<p class="lightbox-pdf-status hidden" id="lightbox-pdf-status" aria-live="polite"></p>` e `<div class="lightbox-pdf hidden" id="lightbox-pdf"></div>`.

`scripts/dom.js`: `fresh.lightboxPdf = document.getElementById('lightbox-pdf')`; `fresh.lightboxPdfStatus = document.getElementById('lightbox-pdf-status')`.

`scripts/attachments.js`:

- `handleFileChange`: filtrar `isSupportedAttachment`; mensagem atualizada; restante da lógica igual (limite, render, save).
- `renderPreviews`: gerar `renderId = ++previewRenderId`; para PDF criar cartão com `<span class="preview-badge">PDF</span>`, fallback `.preview-pdf-fallback` (ícone/`PDF`), `<img class="preview-pdf-image hidden" alt="">`; chamar `renderPdfThumbnail(file)` e quando resolver, somente se `renderId === previewRenderId` e cartão ainda conectado, setar `img.src`, remover `hidden` da imagem e ocultar fallback; em erro não fazer nada (fallback permanece). Fotos mantêm `URL.createObjectURL` e revogação atuais.
- Abrir clique: função `openAttachmentPreview(file, opener)`:
  - PDF: fechar visualizador ativo anterior; `DOM.lightbox.classList.remove('hidden')`; `DOM.lightboxImg.classList.add('hidden')`; `DOM.lightboxPdf.classList.remove('hidden')`; status `Carregando PDF...` visível; `activePdfViewer = openPdfViewer(file, DOM.lightboxPdf, { maxWidth: 1400 })`; `activePdfViewer.ready.then(...)` oculta status se ainda for o viewer atual; `.catch(...)` mostra `Não foi possível exibir o PDF.` se ainda atual; foco no botão fechar.
  - Imagem: fechar viewer de PDF (se houver), ocultar status e `lightboxPdf`, remover `hidden` do `lightboxImg`, setar `src`/`alt` (usar `img.src` do preview ou objeto URL; manter `lightboxOpener`).
- `closeLightbox`: chama `activePdfViewer?.close()` sem await, limpa `activePdfViewer`, `DOM.lightboxPdf.innerHTML = ''`, adiciona `hidden` em `lightboxPdf` e status, remove `hidden` de `lightboxImg` (para próximo uso), oculta lightbox, limpa `lightboxOpener` e devolve foco se conectado.

`style.css`: adicionar estilos:

- `.preview-pdf-image { object-fit: contain; background: #fff; }`
- `.preview-pdf-fallback { display:flex; align-items:center; justify-content:center; width:100%; aspect-ratio:1/1; background:#fff; color: var(--color-text-muted); font-weight:700; }`
- `.preview-badge { position:absolute; top: var(--space-1); left: var(--space-1); padding: 1px 6px; border-radius: 4px; background: rgba(15,23,42,.78); color:#fff; font-size:10px; font-weight:700; letter-spacing:.04em; pointer-events:none; }`
- `.lightbox-pdf { width:100%; max-width: min(92vw, 900px); max-height: 90vh; overflow-y: auto; display:flex; flex-direction:column; align-items:center; gap: var(--space-3); padding: 56px var(--space-2) var(--space-2); -webkit-overflow-scrolling: touch; }`
- `.lightbox-pdf.hidden, .lightbox-pdf-status.hidden { display:none; }`
- `.lightbox-pdf-status { position:absolute; bottom: var(--space-4); left:50%; transform:translateX(-50%); color:#fff; font-size:0.875rem; background: rgba(0,0,0,.55); padding: var(--space-1) var(--space-2); border-radius: var(--radius-md); }`
- `.pdf-page-canvas { display:block; width:100%; height:auto; max-width:100%; background:#fff; border-radius: var(--radius-md); box-shadow: 0 2px 12px rgba(0,0,0,.35); }`

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/dom.test.js tests/attachments.test.js tests/matrix-fields-validation.test.js tests/restore.test.js tests/reset.test.js tests/app-init.test.js`
Expected: PASS.

- [ ] **Step 5: Commitar**

`git add index.html scripts/dom.js scripts/attachments.js style.css tests/helpers/dom-fixture.js tests/dom.test.js tests/attachments.test.js tests/matrix-fields-validation.test.js` e `git commit -m "feat: aceita PDF nos anexos com miniatura e visualizador"`.

---

### Task 5: Orçamento adaptativo no envio e persistência do PDF otimizado

**Files:**

- Create: `scripts/send-attachments.js`
- Modify: `scripts/send.js`
- Test: `tests/send-attachments.test.js`, `tests/send.test.js`

**Interfaces:**

- Consumes: `compressAttachments`, `getTotalAttachmentBytes` de `compress.js`; `optimizePdf` de `pdf-compress.js`; `isPdfFile`, `attachmentContentType` de `attachment-types.js`; `toBase64` de `utils.js`; `MAX_TOTAL_SIZE_MB`, `MAX_TOTAL_SIZE_BYTES` de `limits.js`.
- Produces: `prepareSendAttachments(files, { maxTotalBytes = MAX_TOTAL_SIZE_BYTES, onOptimizingPdf } = {})` → `Promise<{ payload: Array<{ filename, content, encoding, contentType }>, replacements: Array<{ original: File, optimized: File }> }>`

- [ ] **Step 1: Escrever testes falhando**

`tests/send-attachments.test.js`: mockar `../scripts/compress.js`, `../scripts/pdf-compress.js` e `../scripts/utils.js` (`toBase64` retornando `'A'.repeat(Math.ceil(file.size * 4 / 3))`; escolher tamanhos múltiplos de 3 nos testes para o cálculo fechar exato). Usar arquivos sintéticos pequenos e `maxTotalBytes` pequeno (ex.: 1000) para não alocar MB.

Casos obrigatórios:

- Sem PDFs e total <= limite: devolve `payload` do `compressAttachments` e `replacements: []`; não chama `optimizePdf`.
- Sem PDFs e total > limite: devolve o `payload` base sem lançar (o `send.js` mantém a mensagem atual de total excedido).
- Com PDFs e total <= limite: não chama `optimizePdf` nem `onOptimizingPdf`; mantém originais.
- Com foto 300 B + PDF A 600 B + PDF B 300 B e limite 1000: excesso 200; chama `onOptimizingPdf` uma vez; chama `optimizePdf(pdfA, { maxBytes: 400 })` primeiro (maior PDF); se `optimizePdf` devolver File de 390 B, substitui a entrada do PDF A no payload (`filename`, `content` via `toBase64`, `encoding: 'base64'`, `contentType: 'application/pdf'`), `replacements` tem `{ original: pdfA, optimized }`, total final 990 <= 1000 e não chama `optimizePdf` para o PDF B.
- Se o maior PDF não reduzir (`optimizePdf` devolve o próprio original), passa para o próximo PDF; se após todos o total continuar > limite, rejeita com `Error` nome `PdfBudgetError` e mensagem exata `Não foi possível reduzir os PDFs para caber no limite total de 4 MB. Remova ou reduza: <nomes na ordem original>.` — no teste com `maxTotalBytes: 1000`, afirmar a mensagem completa com `docA.pdf, docB.pdf` (a constante `MAX_TOTAL_SIZE_MB` da mensagem continua sendo 4).
- Se não-PDFs já somam >= limite: devolve payload base sem chamar `optimizePdf`.
- Rejeição de `optimizePdf` é propagada (mensagem `Não foi possível processar o PDF "doc.pdf".`).

`tests/send.test.js`:

- Adicionar mock de `../scripts/send-attachments.js` (`prepareSendAttachmentsMock`) e de `../scripts/persistence.js` (`saveStateMock`, `enqueuePersistence: task => task()`); no `beforeEach`, `prepareSendAttachmentsMock.mockImplementation(async files => ({ payload: await compressMock(files), replacements: [] }))`, `saveStateMock.mockResolvedValue()`. Ajustar asserção do teste que esperava `compressMock` chamado diretamente para verificar `prepareSendAttachmentsMock` chamado com `(state.attachments, { maxTotalBytes: MAX_TOTAL_SIZE_BYTES, onOptimizingPdf: expect.any(Function) })` (e payload continua vindo do `compressMock` via implementação padrão).
- Teste de callback de progresso: preparar promessa adiada; iniciar `sendEmail`; capturar opções passadas a `prepareSendAttachmentsMock` e chamar `onOptimizingPdf()`; verificar que `.btn-label` do botão enviar mostra `Otimizando PDF...`; resolver e aguardar; verificar que ao final o label volta a `Enviar`.
- Teste de erro de orçamento: `prepareSendAttachmentsMock.mockRejectedValueOnce` com `Error` nome `PdfBudgetError` e mensagem; verificar modal com a mensagem, `markSendAttempt` não chamado, `fetch` não chamado, `COMPRESS_FAILED` logado com nomes redigidos quando houver aspas (manter redação atual).
- Teste de envio com PDF otimizado: `state.attachments = [originalPdf]`; `originalPdf`/`optimizedFile`; `prepareSendAttachmentsMock` devolve `{ payload: [payloadOtimizado], replacements: [{ original: originalPdf, optimized: optimizedFile }] }`; `compressMock` devolve `payloadOtimizado` para o fingerprint pós-envio; `fetch` responde sucesso; verificar:
  - `state.attachments` passou a conter `optimizedFile` no lugar de `originalPdf`;
  - `updateStatusMock` recebeu snapshot com `attachments: fingerprintAttachments(payloadOtimizado)` e status `sent`;
  - `saveStateMock` foi chamado depois de `updateStatusMock` (verificar ordem com `mock.invocationCallOrder`), total 2 chamadas (inicial + pós-envio).
- Teste de PDF removido durante envio: `prepareSendAttachmentsMock` devolve replacement de `originalPdf`, mas `state.attachments = []` antes de resolver o fetch; verificar que `state.attachments` continua vazio, status `changed`, snapshot usa payload enviado.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/send-attachments.test.js tests/send.test.js`
Expected: FAIL por `send-attachments.js` inexistente e mocks/comportamentos novos.

- [ ] **Step 3: Implementar `scripts/send-attachments.js`**

```js
export async function prepareSendAttachments(files, options = {}) {
  const maxTotalBytes = options.maxTotalBytes ?? MAX_TOTAL_SIZE_BYTES;
  const payload = await compressAttachments(files);
  if (getTotalAttachmentBytes(payload) <= maxTotalBytes) return { payload, replacements: [] };

  const pdfEntries = files
    .map((file, index) => ({ file, index }))
    .filter(({ file }) => isPdfFile(file));
  if (pdfEntries.length === 0) return { payload, replacements: [] };

  const nonPdfBytes = getTotalAttachmentBytes(
    payload.filter((_, index) => !isPdfFile(files[index]))
  );
  if (nonPdfBytes >= maxTotalBytes) return { payload, replacements: [] };

  const current = payload.slice();
  const replacements = [];
  let notified = false;
  const ordered = pdfEntries
    .slice()
    .sort(
      (a, b) =>
        getTotalAttachmentBytes([current[b.index]]) - getTotalAttachmentBytes([current[a.index]])
    );

  for (const { file, index } of ordered) {
    const total = getTotalAttachmentBytes(current);
    if (total <= maxTotalBytes) break;
    if (!notified) {
      notified = true;
      options.onOptimizingPdf?.();
    }
    const excess = total - maxTotalBytes;
    const currentBytes = getTotalAttachmentBytes([current[index]]);
    const targetBytes = Math.max(1, currentBytes - excess);
    const optimized = await optimizePdf(file, { maxBytes: targetBytes });
    if (optimized === file) continue;
    const content = await toBase64(optimized);
    current[index] = {
      filename: optimized.name,
      content,
      encoding: 'base64',
      contentType: attachmentContentType(optimized),
    };
    replacements.push({ original: file, optimized });
  }

  if (getTotalAttachmentBytes(current) > maxTotalBytes) {
    const names = pdfEntries.map(({ file }) => file.name).join(', ');
    const error = new Error(
      `Não foi possível reduzir os PDFs para caber no limite total de ${MAX_TOTAL_SIZE_MB} MB. Remova ou reduza: ${names}.`
    );
    error.name = 'PdfBudgetError';
    throw error;
  }
  return { payload: current, replacements };
}
```

- [ ] **Step 4: Implementar mudanças em `scripts/send.js`**

- Importar `prepareSendAttachments` de `send-attachments.js` (manter `compressAttachments`/`getTotalAttachmentBytes` de `compress.js`).
- Antes de preparar: `const originalAttachments = state.attachments.slice();`
- Substituir `compressAttachments(state.attachments)` por:
  ```js
  let prepared;
  try {
    prepared = await prepareSendAttachments(originalAttachments, {
      maxTotalBytes: MAX_TOTAL_SIZE_BYTES,
      onOptimizingPdf: () => {
        setSendButtonLabel(btn, 'Otimizando PDF...');
        btn.setAttribute('aria-busy', 'true');
        btn.classList.add('is-loading');
      },
    });
  } catch (err) {
    // mesmo tratamento atual: console.error, telemetria COMPRESS_FAILED com nomes redigidos, showSendModal
  }
  const attachments = prepared.payload;
  const sentSnapshot = {
    ...snapshotSections,
    attachments: fingerprintAttachments(attachments),
  };
  ```
  Manter a checagem `getTotalAttachmentBytes(attachments) > MAX_TOTAL_SIZE_BYTES` e mensagem atual.
- No sucesso `res.ok && data.success`, antes de calcular `currentFingerprint`: para cada `{ original, optimized }` de `prepared.replacements`, se `state.attachments.indexOf(original) !== -1` substituir na mesma posição por `optimized` (nunca ressuscitar removido).
- Manter cálculo de `currentFingerprint` com `compressAttachments(state.attachments)` e comparison com `sentSnapshot`; `finalStatus` segue igual.
- Depois de `updateRecordStatus` (dentro do mesmo `try`), se `prepared.replacements.length > 0` chamar `await saveState();` para persistir os anexos otimizados. Falha continua caindo no catch/log `SENT_STATUS_FAILED` sem mudar o retorno `true` do envio.

- [ ] **Step 5: Rodar e ver passar**

Run: `npx vitest run tests/send-attachments.test.js tests/send.test.js`
Expected: PASS.

- [ ] **Step 6: Commitar**

`git add scripts/send-attachments.js scripts/send.js tests/send-attachments.test.js tests/send.test.js` e `git commit -m "feat: otimiza PDFs adaptativamente no envio e persiste versão enviada"`.

---

### Task 6: Service worker offline e verificação final

**Files:**

- Modify: `sw.js`
- Test: `tests/sw.test.js`

**Interfaces:**

- Consumes: novos módulos e arquivos vendor das Tasks 1–5.
- Produces: pré-cache offline dos novos assets em `STATIC_ASSETS`.

- [ ] **Step 1: Escrever teste falhando em `tests/sw.test.js`**

Ajustar `loadServiceWorker` para capturar também o handler `install` e expor `runInstall()` que executa o `event.waitUntil` e aguarda a promessa. Adicionar teste:

```js
it('pré-cacheia módulos de PDF e bibliotecas locais existentes', async () => {
  const { runInstall, cacheMock } = loadServiceWorker();
  await runInstall();
  const assets = cacheMock.addAll.mock.calls[0][0];
  expect(assets).toEqual(
    expect.arrayContaining([
      '/scripts/attachment-types.js',
      '/scripts/pdf-render.js',
      '/scripts/pdf-compress.js',
      '/scripts/send-attachments.js',
      '/scripts/vendor/pdfjs/pdf.min.mjs',
      '/scripts/vendor/pdfjs/pdf.worker.min.mjs',
      '/scripts/vendor/pdf-lib/pdf-lib.esm.min.js',
    ])
  );
  for (const asset of assets.filter(a => a.startsWith('/scripts/'))) {
    expect(fs.existsSync(path.resolve(__dirname, '..', asset.slice(1)))).toBe(true);
  }
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/sw.test.js`
Expected: FAIL porque os assets ainda não estão em `STATIC_ASSETS`.

- [ ] **Step 3: Atualizar `sw.js`**

Adicionar a `STATIC_ASSETS`:
`/scripts/attachment-types.js`, `/scripts/pdf-render.js`, `/scripts/pdf-compress.js`, `/scripts/send-attachments.js`, `/scripts/vendor/pdfjs/pdf.min.mjs`, `/scripts/vendor/pdfjs/pdf.worker.min.mjs`, `/scripts/vendor/pdf-lib/pdf-lib.esm.min.js` (manter lista existente; não editar `CACHE_NAME` manualmente — Husky ajusta no commit).

- [ ] **Step 4: Rodar testes, lint e suíte completa**

Run: `npx vitest run tests/sw.test.js`
Expected: PASS.
Run: `npm.cmd test`
Expected: suíte inteira verde (nenhuma falha; registrar no relatório qualquer falha pré-existente).
Run: `npm.cmd run lint`
Expected: sem erros (corrigir formatação/ESLint se apontar).

- [ ] **Step 5: Teste manual no navegador (obrigatório antes do PR)**

Com `npx netlify dev`, verificar:

1. Upload mostra textos novos, aceita imagens + PDF e conta `n / 12`; `.txt` é ignorado com a mensagem nova.
2. PDF de 1 página e PDF de várias páginas mostram miniatura da primeira página e selo `PDF`; abrir mostra todas as páginas com rolagem; fechar por botão, fundo e Esc limpa o visualizador.
3. PDF corrompido/protegido mostra fallback na grade e `Não foi possível exibir o PDF.` ao abrir.
4. Envio com conjunto <= 4 MB chega com PDF original anexado (verificar nome/MIME no email).
5. Envio com conjunto > 4 MB mostra `Otimizando PDF...`, envia PDF otimizado e o email chega com o PDF menor e legível; registro fica `Enviado`; reabrir restaura miniatura.
6. PDF grande demais para o piso mostra a mensagem de orçamento e não envia; simular falha de rede durante envio e confirmar que o PDF original permanece no rascunho.
7. Com o app instalado/offline (após carregar uma vez), anexar, visualizar e restaurar PDFs funciona sem rede.
8. Repetir os itens 2 e 5 no celular (Android/iPhone) ou em emulação móvel.

- [ ] **Step 6: Commitar e abrir PR**

`git add sw.js tests/sw.test.js` (e quaisquer ajustes de lint) e `git commit -m "chore: inclui módulos de PDF no cache offline do service worker"`.
Push da branch `feat/anexos-pdf`, abrir PR; aguardar CI `lint-and-test`; só então mergear (Netlify publica depois).

## Autoverificação do plano

- Cobertura do spec: seleção/limites (Tasks 1, 4), miniatura e visualizador (Tasks 2, 4), otimização adaptativa e envio (Tasks 3, 5), persistência/snapshot e falhas (Task 5), offline (Tasks 1, 6), testes/lint/manual (Task 6).
- Interfaces entre tasks conferidas: `renderPdfThumbnail`/`openPdfViewer`/`rasterizePdfPages` (Task 2) usados em 3 e 4; `optimizePdf`/`PDF_COMPRESSION_TIERS`/`buildPdfFromJpegs` (Task 3) usados em 5; `prepareSendAttachments` (Task 5) usado em `send.js`; caminhos vendor idênticos em Tasks 1, 3, 6.
- Cada linha do Review Focus tem teste na task dona: MIME vazio/`.PDF` (Task 1), PDF corrompido (Tasks 2/4/5), PDF que cresce (Task 3), edição/remoção durante envio (Task 5), PDF longo/cancelamento (Task 2) e piso da escada (Task 3).
