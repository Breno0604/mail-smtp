# Anexos PDF com miniatura, visualizador e otimização adaptativa — Design

## Objetivo

Permitir anexar PDFs junto com fotos no formulário de retorno, mantendo a regra de 2 a 12 anexos e o limite total de 4 MB, sem abrir mão da visualização das páginas e sem fazer o envio falhar quando um PDF grande puder ser reduzido.

## Escopo

- Aceitar imagens e PDFs na seleção de anexos; qualquer outro tipo é ignorado com aviso.
- PDFs contam no mesmo limite de 2 a 12 anexos e no limite individual de 8 MB já existente.
- Exibir na grade a miniatura da primeira página do PDF, com selo "PDF" e nome do arquivo; em falha, mostrar um cartão com ícone de PDF.
- Ao ampliar um PDF, exibir todas as páginas em sequência na vertical, com rolagem, dentro da mesma tela de ampliação usada pelas fotos.
- No envio, manter os PDFs originais quando o conjunto couber em 4 MB. Quando não couber, otimizar os PDFs dos maiores para os menores, transformando as páginas em imagens JPEG e remontando um PDF menor, até caber.
- Se nem no mínimo aceitável os PDFs couberem, bloquear o envio com uma mensagem dizendo quais PDFs precisam ser reduzidos ou removidos.
- Depois de um envio bem-sucedido com PDF otimizado, guardar a versão otimizada no registro para que o status continue "Enviado". Se o envio falhar, manter os originais para nova tentativa.

## Fora do escopo

- Converter o PDF em uma única imagem ou enviar imagem no lugar do PDF.
- Enviar PDFs grandes como link de armazenamento externo.
- Preservar texto pesquisável/selecionável no PDF otimizado (as páginas viram imagens).
- Alterar o backend ou o schema do IndexedDB.
- Validação de assinatura/malware do conteúdo do PDF.

## Regras e limites

- `ATTACHMENTS_MIN = 2`, `ATTACHMENTS_MAX = 12` continuam valendo para o total de imagens + PDFs.
- `MAX_FILE_SIZE_BYTES = 8 MB` por arquivo continua valendo.
- `MAX_TOTAL_SIZE_MB = 4` / `MAX_TOTAL_SIZE_BYTES = 4 * 1024 * 1024` é o orçamento final do envio (soma decodificada dos anexos em base64).
- Fotos continuam sendo comprimidas como hoje (`MAX_SIZE = 650 KB`, `SKIP_SIZE = 670 KB`, `MAX_IMAGE_DIMENSION = 2048`).
- PDFs não são alterados ao anexar nem ao salvar o rascunho; a otimização acontece somente no envio e somente se o total passar de 4 MB.
- Escada de otimização de PDF, do melhor para o menor:
  1. largura máxima de página 1240 px, JPEG qualidade 0,8;
  2. 1240 px, qualidade 0,6;
  3. 900 px, qualidade 0,7;
  4. 800 px, qualidade 0,5 (piso mínimo).
- Cada tentativa otimiza o PDF inteiro (todas as páginas) e remonta um PDF com o mesmo nome e tipo `application/pdf`.
- Se o PDF otimizado não ficar menor que o original, mantém o original.
- Ordem de otimização: PDFs do maior para o menor; para cada um, o alvo é o tamanho atual menos o excesso total. Se o alvo não for atingido, usa o menor resultado obtido na escada e passa para o próximo PDF.
- Se o total continuar acima de 4 MB depois de percorrer os PDFs, o envio para e mostra:
  `Não foi possível reduzir os PDFs para caber no limite total de 4 MB. Remova ou reduza: <nomes na ordem original>.`
- Se não houver PDF entre os anexos e o total passar de 4 MB, mantém a mensagem atual de excesso de anexos.
- Se um PDF não puder ser lido/processado, o envio para com:
  `Não foi possível processar o PDF "<nome>".`
- Bibliotecas locais (offline):
  - `pdfjs-dist@6.5.438` — renderização/miniaturas/visualização (`build/pdf.min.mjs` + `build/pdf.worker.min.mjs`);
  - `pdf-lib@1.17.1` — remontagem do PDF otimizado (`dist/pdf-lib.esm.min.js`).
    Arquivos copiados para `scripts/vendor/pdfjs/` e `scripts/vendor/pdf-lib/`, versionados no repositório e adicionados ao cache do service worker.

## Textos da interface

- Área de upload (texto e `aria-label`): `Selecionar imagens ou PDFs` / `Clique para selecionar imagens ou PDFs`.
- Aviso de mínimo: `Mínimo 2 anexos (imagens ou PDFs)`.
- `accept` do input: `image/*,application/pdf,.pdf`.
- Aviso de arquivo ignorado: `<n> arquivo(s) ignorado(s) — apenas imagens e PDFs são permitidos.`
- Status do visualizador: `Carregando PDF...` e, em erro, `Não foi possível exibir o PDF.`
- Rótulo do botão durante a otimização: `Otimizando PDF...` (depois volta para `Enviando...` / `Enviar` como hoje).

## Arquitetura e decisões

- **`scripts/attachment-types.js`**: funções puras `isPdfFile(file)`, `isImageFile(file)`, `isSupportedAttachment(file)`, `attachmentContentType(file)`. PDF é identificado por `type === 'application/pdf'` ou nome terminado em `.pdf` (sem diferenciar maiúsculas/minúsculas); tipo vazio usa fallback por extensão.
- **`scripts/pdf-render.js`**: único módulo que conhece `pdfjs-dist` (import dinâmico para manter o carregamento leve e os testes isolados). Exporta:
  - `renderPdfThumbnail(file, { maxWidth = 360 } = {})` → `Promise<string>` (data URL JPEG da primeira página, cacheado por `File` em `WeakMap`; cache limpo em erro).
  - `openPdfViewer(file, container, { maxWidth = 1400 } = {})` → `{ ready, close }`; limpa o container, desenha as páginas sequencialmente em `<canvas class="pdf-page-canvas">` e destrói a tarefa de carregamento ao fechar; `close()` é idempotente e cancela renderização em andamento.
  - `rasterizePdfPages(file, { maxWidth, quality })` → `Promise<Array<{ bytes: Uint8Array, width, height }>>`; renderiza cada página no canvas e codifica em JPEG com a qualidade pedida; destrói a tarefa de carregamento no fim ou em erro.
  - `GlobalWorkerOptions.workerSrc` aponta para o worker local via `new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href`.
- **`scripts/pdf-compress.js`**: usa `rasterizePdfPages` e `pdf-lib` (import dinâmico) para remontar o PDF. Exporta `PDF_COMPRESSION_TIERS`, `buildPdfFromJpegs(pages)`, `optimizePdf(file, { maxBytes, rasterize, buildPdf } = {})`. Dependências `rasterize`/`buildPdf` são injetáveis para teste; por padrão usam as implementações reais. `optimizePdf` cacheia por `File` + `maxBytes` em `WeakMap` (limpa em erro), percorre a escada, devolve o primeiro resultado `<= maxBytes`, ou o menor resultado menor que o original, ou o próprio original se nada reduzir. Erros de leitura/remontagem viram `Não foi possível processar o PDF "<nome>".`
- **`scripts/send-attachments.js`**: `prepareSendAttachments(files, { maxTotalBytes = MAX_TOTAL_SIZE_BYTES, onOptimizingPdf } = {})` → `{ payload, replacements }`, onde `replacements` é `Array<{ original: File, optimized: File }>`. Usa `compressAttachments` (fotos) e depois aplica a regra adaptativa de PDFs descrita acima. Só chama `onOptimizingPdf` uma vez, antes da primeira otimização. Se não houver PDF ou se o peso dos não-PDFs já for `>= maxTotalBytes`, devolve o payload base (o `send.js` mantém a mensagem atual de excesso).
- **`scripts/compress.js`**: `compressAttachments` passa a incluir `contentType: attachmentContentType(compressed)` em cada anexo; o backend já repassa esse campo ao nodemailer.
- **`scripts/attachments.js`**: seleção usa `isSupportedAttachment`; miniaturas de PDF são preenchidas de forma assíncrona com token de geração para não inserir resultado atrasado após remover/rerenderizar; o clique em PDF abre o visualizador no lightbox (esconde a imagem, mostra o container de PDF e o status); `closeLightbox` fecha o visualizador, limpa o container e restaura a imagem. Fotos mantêm o comportamento atual.
- **`scripts/send.js`**: captura a lista original de anexos, chama `prepareSendAttachments`, mantém a verificação de total e o tratamento de erro atuais. Em sucesso, substitui em `state.attachments` apenas os arquivos originais ainda presentes pelos otimizados, calcula o fingerprint final com `compressAttachments(state.attachments)` e, se houve substituição, chama `saveState()` depois de `updateRecordStatus` para persistir os PDFs otimizados.
- **Persistência/restauração**: sem mudança de schema; PDF original ou otimizado continua serializado em base64 no store `attachments` e restaurado como `File` com o tipo salvo; a miniatura é regenerada na restauração.
- **DOM/HTML/CSS**: `index.html` ganha `#lightbox-pdf` e `#lightbox-pdf-status` dentro do lightbox; `dom.js` e `tests/helpers/dom-fixture.js` cacheiam os novos elementos; estilos novos para cartão de PDF, selo, fallback e rolagem vertical das páginas.
- **Service worker**: adiciona os novos módulos e os três arquivos vendorizados em `STATIC_ASSETS`; `CACHE_NAME` continua sendo ajustado automaticamente pelo Husky no commit de assets estáticos.

## Critérios de aceite

- É possível anexar imagem + PDF, apenas PDFs ou apenas imagens, respeitando 2–12 anexos.
- PDF na grade mostra miniatura da primeira página; PDF inválido/protegido mostra fallback sem quebrar a tela.
- Clicar no PDF abre o lightbox com todas as páginas roláveis; fechar (botão, fundo ou Esc) encerra a renderização e libera a tarefa de PDF.
- Conjunto até 4 MB envia PDFs originais; conjunto acima otimiza PDFs grandes até caber; se não couber, bloqueia antes de marcar tentativa ou chamar o envio.
- Após envio com PDF otimizado, o registro fica "Enviado" e o anexo persistido é a versão otimizada; em falha de envio, os PDFs originais permanecem.
- App funciona offline para anexar, visualizar e restaurar PDFs depois de instalado.
- `npm test` e `npm run lint` passam.
