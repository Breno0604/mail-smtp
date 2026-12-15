# Compressão cirúrgica de anexos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Corrigir a compressão de anexos do app mantendo JPEG para fotos: estratégia qualidade/dimensão, preservação de PNG/alpha, cache único, orçamento total de envio e erros visíveis.

**Architecture:** `scripts/compress.js` concentra a estratégia e o cache (`WeakMap` por `File`); `persistence.js` e `send.js` apenas consomem `compressImageFile`/`compressAttachments`. Constantes de imagem ficam em `utils.js` e o orçamento total em `limits.js`; o envio valida o total comprimido antes de `markSendAttempt`/`fetch`.

**Tech Stack:** JavaScript ES modules (vanilla), canvas API, Vitest + jsdom, ESLint/Prettier.

**Spec:** `docs/superpowers/specs/2026-12-14-compressao-anexos-design.md`

## Global Constraints

- `MAX_SIZE = 650 * 1024`, `SKIP_SIZE = 670 * 1024`, `MAX_IMAGE_DIMENSION = 2048`.
- `MAX_TOTAL_SIZE_MB = 4`, `MAX_TOTAL_SIZE_BYTES = MAX_TOTAL_SIZE_MB * 1024 * 1024`.
- Arquivo ≤ `SKIP_SIZE` ou não-imagem: passa intacto.
- Saída JPEG: `<base>_red.jpg`; saída PNG: `<base>_red.png`; nunca devolver blob acima de `MAX_SIZE`.
- Sem novas dependências, sem mudança no backend, sem alterar schema do IndexedDB.
- Fluxo do projeto: `git add -A; if ($?) { git commit -m "..." }`; o hook Husky ajusta `CACHE_NAME` em `sw.js` automaticamente.

## Review Focus

- Imagem com maior lado < 2048 px e > 670 KB: não deve ser ampliada; só escada de qualidade e redução.
- PNG grande com transparência: saída continua PNG (alpha preservado); só converte para JPEG branco se não couber após as tentativas.
- Imagem impossível de caber em 650 KB: deve rejeitar com erro nomeando o arquivo, nunca devolver blob grande.
- `loadImage` rejeitando ou `toBlob` devolvendo `null`: erro claramente propagado; no envio vira modal, não aborto silencioso.
- Total comprimido acima de 4 MB: envio bloqueado com modal, sem `markSendAttempt` nem `fetch`.

---

### Task 1: Constantes e estratégia de compressão

**Files:**

- Modify: `scripts/utils.js`
- Modify: `scripts/limits.js`
- Modify: `scripts/compress.js`
- Test: `tests/utils.test.js`, `tests/compress.test.js`

**Interfaces:**

- Consumes: `loadImage`, `toBase64`, `MAX_SIZE`, `SKIP_SIZE` de `utils.js`.
- Produces: `MAX_IMAGE_DIMENSION` (`utils.js`), `MAX_TOTAL_SIZE_MB`/`MAX_TOTAL_SIZE_BYTES` (`limits.js`), `compressImageFile(file): Promise<File>`, `compressAttachments(files)`, `getTotalAttachmentBytes(attachments): number` (`compress.js`).

- [ ] **Step 1: Write failing tests**

Em `tests/utils.test.js`, adicionar asserções para `MAX_IMAGE_DIMENSION === 2048` e `MAX_TOTAL_SIZE_BYTES === 4 * 1024 * 1024` (importar de `limits.js`).

Em `tests/compress.test.js`, ajustar o mock de `loadImage` para `vi.fn()` (sem rejeição padrão) e adicionar:

```js
it('limita o maior lado a 2048px e tenta qualidades 0.85, 0.8, 0.75, 0.7 antes de reduzir', async () => {
  const { loadImage } = await import('../scripts/utils.js');
  loadImage.mockResolvedValueOnce({ naturalWidth: 4096, naturalHeight: 2048 });
  const calls = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb, type, quality) {
    calls.push({ width: this.width, height: this.height, type, quality });
    cb(new Blob([new Uint8Array(quality === 0.7 ? 10 : MAX_SIZE + 1)]));
  });
  const result = await compressImageFile(createFile('photo.jpg', 800 * 1024));
  expect(result.name).toBe('photo_red.jpg');
  expect(calls.map(c => c.quality)).toEqual([0.85, 0.8, 0.75, 0.7]);
  expect(calls.every(c => c.width === 2048 && c.height === 1024 && c.type === 'image/jpeg')).toBe(
    true
  );
});

it('reduz largura ×0.8 com qualidade 0.75 depois de esgotar a escada de qualidade', async () => {
  const { loadImage } = await import('../scripts/utils.js');
  loadImage.mockResolvedValueOnce({ naturalWidth: 2048, naturalHeight: 1024 });
  const calls = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb, type, quality) {
    calls.push({ width: this.width, quality });
    cb(new Blob([new Uint8Array(calls.length <= 5 ? MAX_SIZE + 1 : 10)]));
  });
  const result = await compressImageFile(createFile('photo.jpg', 800 * 1024));
  expect(result.name).toBe('photo_red.jpg');
  expect(calls).toHaveLength(6);
  expect(calls[3]).toMatchObject({ width: 2048, quality: 0.7 });
  expect(calls[4]).toMatchObject({ width: 1638, quality: 0.75 });
});

it('mantém PNG como PNG e preserva transparência', async () => {
  const { loadImage } = await import('../scripts/utils.js');
  loadImage.mockResolvedValueOnce({ naturalWidth: 3000, naturalHeight: 1000 });
  const types = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb, type) {
    types.push(type);
    cb(new Blob([new Uint8Array(10)], { type }));
  });
  const result = await compressImageFile(createFile('print.png', 800 * 1024, 'image/png'));
  expect(result.name).toBe('print_red.png');
  expect(result.type).toBe('image/png');
  expect(types.every(t => t === 'image/png')).toBe(true);
});

it('converte PNG para JPEG sobre fundo branco só após esgotar tentativas PNG', async () => {
  const { loadImage } = await import('../scripts/utils.js');
  loadImage.mockResolvedValueOnce({ naturalWidth: 100, naturalHeight: 100 });
  const calls = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb, type, quality) {
    calls.push({ type, quality });
    cb(new Blob([new Uint8Array(type === 'image/png' ? MAX_SIZE + 1 : 10)], { type }));
  });
  const result = await compressImageFile(createFile('print.png', 800 * 1024, 'image/png'));
  expect(result.name).toBe('print_red.jpg');
  expect(result.type).toBe('image/jpeg');
  expect(calls.filter(c => c.type === 'image/png')).toHaveLength(11);
  expect(calls.at(-1)).toMatchObject({ type: 'image/jpeg', quality: 0.75 });
});

it('rejeita com erro nomeando o arquivo quando não cabe em MAX_SIZE', async () => {
  const { loadImage } = await import('../scripts/utils.js');
  loadImage.mockResolvedValueOnce({ naturalWidth: 2048, naturalHeight: 1024 });
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => {
    cb(new Blob([new Uint8Array(MAX_SIZE + 1)]));
  });
  await expect(compressImageFile(createFile('grande.jpg', 800 * 1024))).rejects.toThrow(
    'grande.jpg'
  );
});

it('rejeita quando canvas.toBlob devolve null', async () => {
  const { loadImage } = await import('../scripts/utils.js');
  loadImage.mockResolvedValueOnce({ naturalWidth: 100, naturalHeight: 100 });
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(null));
  await expect(compressImageFile(createFile('x.jpg', 800 * 1024))).rejects.toThrow('x.jpg');
});

it('cacheia a compressão por File', async () => {
  const { loadImage } = await import('../scripts/utils.js');
  loadImage.mockResolvedValueOnce({ naturalWidth: 100, naturalHeight: 100 });
  const file = createFile('cache.jpg', 800 * 1024);
  const a = await compressImageFile(file);
  const b = await compressImageFile(file);
  expect(a).toBe(b);
  expect(loadImage).toHaveBeenCalledTimes(1);
});

it('getTotalAttachmentBytes estima bytes a partir do base64', () => {
  expect(getTotalAttachmentBytes([{ content: 'AAAA' }, { content: 'AAAA' }])).toBe(6);
  expect(getTotalAttachmentBytes([])).toBe(0);
});
```

Importar `MAX_SIZE` e `getTotalAttachmentBytes` no teste. Usar `vi.restoreAllMocks()` no `afterEach` para restaurar `toBlob`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run tests/compress.test.js tests/utils.test.js`
Expected: FAIL (novas constantes/funções indefinidas e estratégia antiga).

- [ ] **Step 3: Implementar**

`scripts/utils.js`: exportar `MAX_IMAGE_DIMENSION = 2048`.

`scripts/limits.js`: exportar `MAX_TOTAL_SIZE_MB = 4` e `MAX_TOTAL_SIZE_BYTES = MAX_TOTAL_SIZE_MB * 1024 * 1024` com comentário curto explicando o teto de ~6 MB da Netlify via base64.

`scripts/compress.js`:

- Remover o loop antigo; criar helpers privados: `encodeCanvas(canvas, type, quality)` (promessa; rejeita com erro nomeando arquivo se `blob === null`), `renderOnCanvas(canvas, img, width, height, backgroundColor)` (define dimensões, limpa/preenche fundo se necessário, `drawImage`), `scaledSize(w, h, maxSide)` e `makeCompressedFile(blob, file, extension)`.
- `compressImageFile(file)`: retorno imediato se `file.size <= SKIP_SIZE || !file.type.startsWith('image/')`; cache `WeakMap<File, Promise<File>>` (em erro, remover do cache e repropagar); erro de `loadImage` vira `Error` com nome do arquivo.
- Caminho PNG (`file.type === 'image/png'`): renderizar em `min(2048, maior lado)` mantendo proporção, tentar `image/png`; se > `MAX_SIZE`, reduzir largura ×0.8 e repetir até 10 vezes (mesmo total de 11 tentativas de encode); se ainda > `MAX_SIZE`, renderizar o último tamanho sobre `#ffffff` e tentar JPEG 0.75; se ainda > `MAX_SIZE`, lançar erro.
- Caminho JPEG/outros: renderizar em `min(2048, maior lado)`; tentar qualidades `[0.85, 0.8, 0.75, 0.7]`; depois até 10 reduções de largura ×0.8 com qualidade 0.75; se nada couber, lançar erro nomeando o arquivo.
- `getTotalAttachmentBytes(attachments)`: `Math.ceil(totalBase64Chars * 3 / 4)`.
- `compressAttachments(files)`: mantém o contrato atual.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run tests/compress.test.js tests/utils.test.js tests/persistence-hardening.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add scripts/utils.js scripts/limits.js scripts/compress.js tests/utils.test.js tests/compress.test.js
if ($?) { git commit -m "rewrite attachment compression strategy and constants" }
```

---

### Task 2: Cache compartilhado na persistência

**Files:**

- Modify: `scripts/persistence.js`
- Test: `tests/persistence-hardening.test.js`

**Interfaces:**

- Consumes: `compressImageFile(file)` de `compress.js` (cache compartilhado).
- Produces: persistência continua gravando anexo comprimido; em erro de compressão grava o original.

- [ ] **Step 1: Write failing test**

Em `tests/persistence-hardening.test.js` (describe `P2 — anexos comprimidos e quota`), adicionar:

```js
it('mantém o arquivo original quando a compressão falha', async () => {
  state.attachments = [new File([new ArrayBuffer(800 * 1024)], 'foto.jpg', { type: 'image/jpeg' })];
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(null));
  const spy = vi.spyOn(dbModule, 'saveRecordAtomic').mockResolvedValue(undefined);

  await saveState();

  expect(spy.mock.calls[0][2][0].name).toBe('foto.jpg');
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/persistence-hardening.test.js -t "mantém o arquivo original"`
Expected: FAIL (hoje `toBlob` nulo quebra em `blob.size` e o anexo não é gravado com nome original).

- [ ] **Step 3: Implementar**

Em `scripts/persistence.js`: remover `compressedFileCache` e a lógica de cache local; `getStoredFile(file)` passa a ser apenas `try { return await compressImageFile(file); } catch (err) { console.error(...); return file; }` (o cache agora vive em `compress.js`).

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run tests/persistence-hardening.test.js tests/persistence.test.js tests/persistence-flow.test.js tests/compress.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add scripts/persistence.js tests/persistence-hardening.test.js
if ($?) { git commit -m "share attachment compression cache with persistence" }
```

---

### Task 3: Erros visíveis e orçamento total no envio

**Files:**

- Modify: `scripts/send.js`
- Test: `tests/send.test.js`

**Interfaces:**

- Consumes: `compressAttachments(files)`, `getTotalAttachmentBytes(attachments)` de `compress.js`; `MAX_TOTAL_SIZE_MB`, `MAX_TOTAL_SIZE_BYTES` de `limits.js`; `showSendModal`.
- Produces: `sendEmail()` retorna `false` com modal e sem `fetch` quando compressão falha ou total excede 4 MB.

- [ ] **Step 1: Write failing tests**

Em `tests/send.test.js`: adicionar `getTotalAttachmentBytesMock` ao bloco `vi.hoisted`/`vi.mock('../scripts/compress.js')` com implementação `atts => Math.ceil(atts.reduce((n, a) => n + (a.content?.length || 0), 0) * 3 / 4)`; importar `MAX_TOTAL_SIZE_BYTES` de `limits.js`. Adicionar:

```js
it('mostra modal e não envia quando a compressão falha', async () => {
  compressMock.mockRejectedValueOnce(new Error('Não foi possível comprimir "foto.jpg".'));
  const result = await sendEmail();
  expect(result).toBe(false);
  expect(showSendModalMock).toHaveBeenCalledWith('Não foi possível comprimir "foto.jpg".');
  expect(markAttemptMock).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it('mostra modal e não envia quando o total comprimido excede 4 MB', async () => {
  const chars = Math.ceil((MAX_TOTAL_SIZE_BYTES * 4) / 3) + 4;
  compressMock.mockResolvedValueOnce([
    { filename: 'a.jpg', content: 'A'.repeat(chars), encoding: 'base64' },
  ]);
  const result = await sendEmail();
  expect(result).toBe(false);
  expect(showSendModalMock).toHaveBeenCalledWith(
    expect.stringContaining('excedem o limite total de 4 MB')
  );
  expect(markAttemptMock).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run tests/send.test.js`
Expected: FAIL nos dois novos testes (erro sem modal e total não validado).

- [ ] **Step 3: Implementar**

Em `scripts/send.js`: envolver `await compressAttachments(state.attachments)` em `try/catch`; no catch, `console.error('[send] compress error:', err)` e `showSendModal(err?.message || 'Não foi possível processar os anexos. Tente novamente.')`, retornando `false`. Após obter `attachments`, calcular `getTotalAttachmentBytes(attachments)`; se `> MAX_TOTAL_SIZE_BYTES`, montar total em MB com uma casa decimal (`toFixed(1).replace('.', ',')`) e chamar `showSendModal(\`Os anexos somam ${totalMB} MB após a compressão e excedem o limite total de ${MAX_TOTAL_SIZE_MB} MB. Remova ou substitua anexos antes de enviar.\`)`, retornando `false`. Fazer isso antes de `markSendAttempt`/`fetch`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run tests/send.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add scripts/send.js tests/send.test.js
if ($?) { git commit -m "handle attachment compression errors and total payload budget on send" }
```

---

### Task 4: Verificação final

**Files:** nenhum novo; validar repositório.

- [ ] **Step 1: Rodar suíte completa e lint**

Run: `npm test; if ($?) { npm run lint }`
Expected: todos os testes PASS; lint sem erros.

- [ ] **Step 2: Atualizar grafo e conferir diff**

Run: `$env:PATH = "$env:USERPROFILE\.local\bin;$env:PATH"; graphify update .`
Run: `git status -s`

Expected: grafo atualizado sem erros (arquivos `graphify-out/` podem ficar sujos); revisar que `sw.js` teve `CACHE_NAME` incrementado pelo hook e que só arquivos esperados mudaram.

- [ ] **Step 3: Commit final (se houver resíduos do hook/grafo)**

```powershell
git add -A
if ($?) { git commit -m "chore: update graph and cache version" }
```
