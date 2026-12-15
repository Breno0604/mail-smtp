# Compressão cirúrgica de anexos — desenho

**Data:** 2026-12-14
**Abordagem escolhida:** A (cirúrgica)

## Intenção

Melhorar a compressão de imagens anexadas sem trocar o canal (e-mail) nem o formato padrão (JPEG para fotos). Corrigir falhas silenciosas, evitar compressão dupla, impedir envio acima do payload real da Netlify e preservar PNG/transparência.

## Escopo

1. **Estratégia de compressão (`scripts/compress.js`)**
   - Fotos > 670 KB: limitar o maior lado a 2048 px; tentar qualidades JPEG 0.85, 0.8, 0.75, 0.7 na mesma dimensão; depois reduzir largura ×0.8 (até 10 vezes, qualidade 0.75).
   - `toBlob === null`, falha de `loadImage` ou resultado final acima de `MAX_SIZE` viram erro explícito (nunca devolver blob acima do alvo).
   - PNG > 670 KB: redimensionar e reencodar como PNG (preserva alpha/texto). Se não couber após as tentativas, converter o último canvas para JPEG 0.75 sobre fundo branco.
   - GIF/WebP animado e HEIC continuam sem tratamento dedicado; falha de decode vira erro tratado.
2. **Cache compartilhado (`scripts/compress.js`, `scripts/persistence.js`)**
   - `WeakMap` de compressão vive em `compress.js` (cacheia a Promise por `File`; remove em caso de erro). Persistência e envio reutilizam o mesmo resultado.
3. **Orçamento total no envio (`scripts/limits.js`, `scripts/send.js`)**
   - Manter 12 anexos e 650 KB por arquivo; validar total comprimido ≤ 4 MB brutos (≈ 5,33 MB em base64, cabe nos ~6 MB da Netlify).
   - Excesso e falha de compressão mostram `showSendModal` com mensagem clara e abortam antes de `markSendAttempt`/`fetch`.

## Fora do escopo

Tratamento dedicado de HEIC/animação, preservação do original no IndexedDB, migração de base64 para Blob, gravação sob demanda de anexos, mudança no backend.

## Decisões

- Constante `MAX_IMAGE_DIMENSION = 2048` em `scripts/utils.js`.
- Orçamento total em `scripts/limits.js`: `MAX_TOTAL_SIZE_MB = 4`, `MAX_TOTAL_SIZE_BYTES = MAX_TOTAL_SIZE_MB * 1024 * 1024`.
- Nome do arquivo comprimido: `<base>_red.jpg` (JPEG) ou `<base>_red.png` (PNG).
- Pequenos (`≤ SKIP_SIZE`) e não-imagens passam intactos.
