---
name: ui-text-guide
description: 'Use quando pedir para mudar texto visível na UI: labels, placeholders, mensagens de erro, modais, botões, títulos, estados vazios. Sintomas: mudar o texto de..., alterar o label..., trocar a mensagem. Não use para layout/CSS — use ui-design-system-mobile-guide; para template de email use email-composition-guide.'
---

# Guia de Alteração de Textos da UI

## Quando usar

Use esta skill quando:

- O usuário pedir para "mudar o texto de...", "alterar o label...", "trocar a mensagem..."
- O usuário quiser renomear um campo, botão, título, placeholder
- A tarefa envolver texto visível em qualquer parte da interface
- O usuário mencionar "texto", "mensagem", "label", "placeholder", "erro", "modal", "confirmação", "botão"

## Estrutura

O projeto **não tem i18n nem constantes de texto** — todo texto é hardcoded inline nos arquivos. Esta skill é um mapa de referência organizado por **tipo de texto**.

| #   | Seção                         | Exemplos                                           |
| --- | ----------------------------- | -------------------------------------------------- |
| 1   | Labels de campo               | Líder, UC, OS, Descrição do Serviço, MEDIDOR       |
| 2   | Opções de SELECT              | Técnicos, municípios, placas, SIM/NAO, situações   |
| 3   | Títulos e seções              | Headings, sidebar, PWA name, subtítulos            |
| 4   | Mensagens de erro/validação   | UC inválida, campo obrigatório, offline            |
| 5   | Modais e confirmações         | Reenvio, exclusão, duplicate, GPS                  |
| 6   | Botões e ações                | Enviar, Editar, Excluir, status (Rascunho)         |
| 7   | Textos de email               | Subject, templates, headers                        |
| 8   | Placeholders e estados vazios | Selecione, Nenhum registro, exemplo de coordenadas |

## Checklist geral

### Antes de mudar qualquer texto

- [ ] Identificar o tipo de texto (label? erro? modal?)
- [ ] Consultar a seção correspondente abaixo para localizar o arquivo exato
- [ ] Verificar se o mesmo texto aparece em múltiplos lugares (ex: header de equipamento no HTML E no email)

### Durante

- [ ] Fazer a mudança no arquivo correto
- [ ] Se o texto contém placeholder `${var}` ou `{campo}`, preservar a interpolação

### Após

- [ ] Rodar `npm test` — testes não devem quebrar por mudança de texto (exceto se o teste faz assert no texto exato)
- [ ] Husky bumpa `CACHE_NAME` automaticamente no commit

---

## 1. Labels de campo

Labels são os nomes visíveis dos campos do formulário. Dependendo da seção, estão em arquivos diferentes.

### Labels da seção Iniciais

**Arquivo:** `scripts/fields.js` — busca por `export const iniciaisFields = [`

```js
{ linha: 1, nome: "lider", label: "Líder", tipo: "select", obrigatorio: true, get opcoes() { return getTecnicos(); } },
{ linha: 1, nome: "parceiro", label: "Parceiro", tipo: "select", obrigatorio: true, get opcoes() { return getTecnicos(); } },
{ nome: "uc", label: "UC", tipo: "number", obrigatorio: true },
{ nome: "os", label: "OS", tipo: "text", obrigatorio: true },
```

**Regras:**

- Editar a propriedade `label` no objeto do campo
- Se mudar `nome` também, verificar referências em `collectors.js` e `state.js`
- O sistema já põe `*` vermelho em campos obrigatórios — não incluir no label
- Líder e Parceiro buscam as opções em `getTecnicos()` (`scripts/tecnicos.js`), que usa `/api/tecnicos` + cache local com fallback em `nomesTecnicos`
- Estes labels **não** são usados como placeholder: `iniciais.js` usa o mapa `FIELD_PLACEHOLDERS` (data, hora, UC, OS) e `' '` nos demais campos; o label aparece flutuante

### Labels da seção Retorno e da Descrição do Serviço

**Arquivo:** `scripts/data/fields-data.js` — busca por `export const FIELD_DESCRICAO = {` e `export const retornoFieldsByTipo = {`

```js
// FIELD_DESCRICAO (usado por 32 tipos) — exibido na seção 5 (Revisão), não em Retorno
export const FIELD_DESCRICAO = {
  nome: 'descricao',
  label: 'Descrição do Serviço',
  tipo: 'textarea',
};

// Campos customizados (exemplo)
{ linha: 1, nome: "situacao_corte", label: "Situação", tipo: "select", opcoes: [...] },
```

**Regras:**

- Labels definidos nos arrays de campos ou constantes compartilhadas
- **Nunca** editar labels em `retornos.js` — ele só renderiza, não define
- Se um label aparece em múltiplos Tipos de Ordem, verificar se é constante compartilhada (editar 1x) ou duplicado inline (editar em cada)
- Mudar label de retorno pode exigir atualizar placeholder no template de email em `retorno-templates.js`
- **A Descrição do Serviço (`descricao`) fica na seção 5 (Revisão)**, no container `#revisao-campos` (`index.html`), acima da pré-visualização do e-mail, em todos os Tipos de Ordem — nunca na seção Retorno; o label continua em `FIELD_DESCRICAO` e o valor em `state.retorno.descricao`

### Labels de equipamentos

**Arquivo:** `scripts/equipment-keys.js` — busca por `export const EQUIPMENT_KEYS = [`

```js
export const EQUIPMENT_KEYS = [
  { nome: 'medidor', label: 'MEDIDOR' },
  { nome: 'conjunto', label: 'CONJUNTO' },
  { nome: 'display', label: 'DISPLAY' },
  // ... TC FASE A/B/C, TP FASE A/B/C
];
```

**Regras:**

- Afeta renderização, coleta (`collectors.js`) e email (`email.js`)
- Labels em MAIÚSCULAS por convenção — manter ou mudar consistente

---

## 2. Opções de SELECT

Valores exibidos nos dropdowns do formulário.

### Listas estáticas

**Arquivo:** `scripts/data/fields-data.js`

| Array              | Busca por                           | Exemplos                                          |
| ------------------ | ----------------------------------- | ------------------------------------------------- |
| `nomesTecnicos`    | `export const nomesTecnicos = [`    | `'ANDRE DE SOUSA CARVALHO'` (só fallback offline) |
| `municipioOptions` | `export const municipioOptions = [` | `'ACARAPE'`, `'FORTALEZA'`                        |
| `placaOptions`     | `export const placaOptions = [`     | `'RIE0D84'`, `'PNZ6C24'`                          |
| `tipoOrdemOptions` | `export const tipoOrdemOptions = [` | `'CORTE POR FALTA DE PAGAMENTO'`                  |

**Regras:**

- Arrays simples de strings — adicionar/remover direto
- A ordem no array define a ordem no dropdown
- **Técnicos (Líder/Parceiro):** a lista exibida vem de `getTecnicos()` (`scripts/tecnicos.js`), atualizada por `/api/tecnicos` (variável `TECNICOS` na Netlify) e cacheada em localStorage; `nomesTecnicos` é só o fallback quando não há cache nem endpoint
- Mudar um nome em `tipoOrdemOptions` **exige** atualizar a chave correspondente em `retornoFieldsByTipo` e `retornoTemplates`

### Opções de campos de retorno

**Arquivo:** `scripts/data/fields-data.js`

```js
// Exemplos de opcoes em campos de retorno
opcoes: ['CORTADO', 'AUTO RELIGADO CORTE EXECUTADO', 'COM MEDICAO'];
opcoes: ['SIM', 'NAO'];
opcoes: ['COM RAMAL', 'SEM RAMAL'];
```

**Regras:**

- Definidas na propriedade `opcoes` do campo
- Se o mesmo array aparece em múltiplos campos, extrair para constante compartilhada
- Se uma opção é usada como `condicao.valor` em templates de email (`retorno-templates.js`), atualizar lá também
- O placeholder "Selecione" é adicionado automaticamente — não incluir no array

### Opções de equipamentos

**Arquivo:** `index.html` — busca por `option value="NAO"` e `option value="SIM"` dentro dos selects de equipamentos

```html
<option value="NAO">NAO</option>
<option value="SIM">SIM</option>
```

**Regras:**

- Hardcoded no HTML — são campos fixos da seção 3
- Valores de `value` são usados na lógica de show/hide dos campos de equipamento

---

## 3. Títulos e seções

### HTML principal

**Arquivo:** `index.html`

| Local             | Busca por                            | Elemento         |
| ----------------- | ------------------------------------ | ---------------- |
| `<title>`         | `<title>Formulário de Envio</title>` | Página           |
| `<h1>`            | `<h1>Retorno de Ordens`              | Título principal |
| Seção 1           | `1 Início`                           | Section heading  |
| Seção 2           | `2 Retorno`                          | Section heading  |
| Seção 3           | `3 Equipamentos`                     | Section heading  |
| Seção 4           | `4 Anexos`                           | Section heading  |
| Seção 5           | `5 Revisão`                          | Section heading  |
| Equip. Instalados | `EQUIPAMENTOS INSTALADOS`            | Subheading       |
| Equip. Retirados  | `EQUIPAMENTOS RETIRADOS`             | Subheading       |
| Sidebar título    | `sidebar-title` ou `Registros`       | `<h2>`           |
| Sidebar filtro    | `BUSCAR UC, OS OU TIPO`              | Filter label     |
| Update modal      | `Sistema atualizado`                 | Título + corpo   |

**Regras:**

- Headings de seção são puramente visuais — sem referência cruzada em JS
- Subtítulos de equipamentos aparecem TAMBÉM como headers no email — busca por `'EQUIPAMENTOS INSTALADOS:'` em `email.js` — **mudar nos dois lugares**
- Update modal: título + corpo no HTML

### Manifest PWA

**Arquivo:** `manifest.json`

```json
{
  "name": "Retorno - Formulário de Envio",
  "short_name": "Retorno",
  "description": "Formulário de retorno para serviços de campo"
}
```

**Regras:**

- `name`: nome completo (tela de instalação)
- `short_name`: nome curto (atalho na home screen)
- `description`: descrição do app

---

## 4. Mensagens de erro e validação

### Validação de formulário

**Arquivo:** `scripts/validation.js`

| Mensagem                                                       | Busca por                                        | Contexto               |
| -------------------------------------------------------------- | ------------------------------------------------ | ---------------------- |
| `Descrição deve ter no mínimo 5 caracteres`                    | `minLength: 5` em `FIELD_VALIDATIONS`            | min descrição          |
| `Descrição deve ter no máximo 2000 caracteres`                 | `maxLength: 2000` em `FIELD_VALIDATIONS`         | max descrição          |
| `Campo obrigatório`                                            | `'Campo obrigatório'` em `validateSection1()`    | campo required vazio   |
| `UC deve conter apenas números`                                | `'UC deve conter apenas números'`                | UC inválida            |
| `UC deve ter entre 5 e 10 dígitos`                             | `'UC deve ter entre 5 e 10'`                     | UC tamanho             |
| `OS deve conter apenas números e a letra A (apenas no início)` | `'OS deve conter apenas números'`                | OS inválida            |
| `OS deve ter entre 5 e 10 caracteres`                          | `'OS deve ter entre 5 e 10'`                     | OS tamanho             |
| `Informe um número inteiro maior que zero.`                    | `'maior que zero'` em `validateEquipmentGroup()` | quantidade equipamento |
| `Quantidade deve ser um número inteiro maior que zero`         | `qtd_medidor_bt` em `FIELD_VALIDATIONS`          | quantidade medidor     |
| `Data não pode ser futura.`                                    | `'Data não pode ser futura'`                     | data futura            |
| `Hora fim deve ser diferente da hora início.`                  | `'Hora fim deve ser diferente'`                  | hora                   |
| `Selecione e preencha pelo menos um equipamento`               | `'Selecione e preencha pelo menos um'`           | equip vazio            |

**Regras:**

- Strings literais — mudar o texto não quebra lógica
- Usadas apenas para exibição via `setFieldError()`
- "Campo obrigatório" aparece em múltiplos contextos — mudar afeta todos

### Envio de email

**Arquivo:** `scripts/send.js`

| Mensagem                                                                                                               | Busca por                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `Este registro já foi enviado anteriormente e sofreu alterações...`                                                    | `'Este registro já foi enviado anteriormente'` em `sendEmail()`                                        |
| `Enviando...` (botão)                                                                                                  | `'Enviando...'` em `sendEmail()`                                                                       |
| `Otimizando PDF...` (botão)                                                                                            | `'Otimizando PDF...'` em `sendEmail()`                                                                 |
| `Sem internet — dados salvos. Conecte-se e clique Enviar novamente.`                                                   | `'Sem internet'` em `sendEmail()`                                                                      |
| `Não foi possível confirmar o envio — o email pode ter sido enviado. Verifique a caixa de entrada antes de reenviar.`  | `UNCERTAIN_SEND_MESSAGE` em `send.js` (envio ambíguo, sem JSON/JSON inválido, timeout ou erro de rede) |
| `Não foi possível salvar o registro antes do envio. Nenhum email foi enviado. Tente novamente.`                        | `SAVE_FAILED_MESSAGE` em `send.js` (save antes do `fetch` falhou ou sem UUID)                          |
| `O registro aberto foi trocado durante o envio — nenhum email foi enviado. Abra o registro novamente e clique Enviar.` | `RECORD_CHANGED_MESSAGE` em `send.js` (registro trocado durante o envio)                               |
| `Os anexos somam X MB após a compressão e excedem o limite total de Y MB...`                                           | `'excedem o limite total'` em `sendEmail()`                                                            |
| `Não foi possível processar os anexos. Tente novamente.`                                                               | `'processar os anexos'` em `sendEmail()`                                                               |
| `Email enviado com sucesso!`                                                                                           | `'Email enviado com sucesso'`                                                                          |
| `data.error \|\| 'Erro ao enviar email.'`                                                                              | `'Erro ao enviar email'`                                                                               |
| `Enviar` (botão pós-envio)                                                                                             | `setSendButtonLabel(btn, 'Enviar')` em `sendEmail()`                                                   |

### Sidebar

**Arquivo:** `scripts/sidebar.js`

| Mensagem                                                 | Busca por                                           |
| -------------------------------------------------------- | --------------------------------------------------- |
| `Erro ao carregar registros.`                            | `'Erro ao carregar registros'` em `renderSidebar()` |
| `Nenhum registro encontrado.`                            | `'Nenhum registro encontrado'` em `renderSidebar()` |
| `` `Nenhum registro encontrado para "${filterTerm}".` `` | `'Nenhum registro encontrado para'`                 |
| `Não foi possível carregar o registro. Tente novamente.` | `'Não foi possível carregar'`                       |
| `Não foi possível excluir o registro. Tente novamente.`  | `'Não foi possível excluir'`                        |

**Regras:**

- Template literals com `${}` — preservar interpolação

### Outros erros

| Arquivo                  | Busca por                                 | Mensagem                                                                                                                                                                                   |
| ------------------------ | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `scripts/attachments.js` | `'arquivo(s) ignorado(s)'`                | `${rejectedCount} arquivo(s) ignorado(s)...`                                                                                                                                               |
| `scripts/limits.js`      | `'Limite de 12 anexos excedido'`          | `getAttachmentExcessMessage`, `getAttachmentHardMaxMessage`, `getAttachmentRawOversizeMessage`, `getAttachmentFileSizeMessage`, `getAttachmentTotalExcessMessage` — avisos inline e modais |
| `scripts/persistence.js` | `'Verifique o espaço livre do navegador'` | `Não foi possível salvar. Verifique o espaço livre do navegador.`                                                                                                                          |
| `scripts/persistence.js` | `'Espaço insuficiente'`                   | `Espaço insuficiente: os anexos novos não foram salvos, mas os anexos anteriores e os dados do formulário foram preservados.`                                                              |
| `scripts/utils.js`       | `'Não foi possível obter a localização'`  | Mensagens específicas de GPS (permissão negada, sinal indisponível, tempo esgotado, sem GPS ou formato inválido `-3.12345678,-38.41567890`)                                                |

### Banner do topo (`#error-msg`)

**Arquivo:** `index.html` — busca por `id="error-msg"`; quem escreve é `showError(msg)` / `hideError()` (`scripts/ui.js`)

**Regras:**

- Único texto que ainda vai para o banner: `${rejectedCount} arquivo(s) ignorado(s) — apenas imagens e PDFs são permitidos.` (`scripts/attachments.js`)
- A validação de campos **não** usa mais o banner: não existe mensagem de quantidade de campos pendentes; no envio com campos inválidos apenas o primeiro campo inválido visível fica destacado, com foco e rolagem (ver `feature-development-guide`)
- `hideError()` é chamado em `resetForm()`, `validateAll()` e `validateSection()`

### Backend (Netlify Function)

**Arquivo:** `netlify/functions/send.cjs`

| Mensagem                                           | Busca por                          |
| -------------------------------------------------- | ---------------------------------- |
| `Payload excede o limite de 10 MB.`                | `'Payload excede'`                 |
| `Campo 'subject' é obrigatório.`                   | `'subject' é obrigatório`          |
| `Campo 'text' é obrigatório.`                      | `'text' é obrigatório`             |
| `Máximo de 12 anexos permitido.`                   | `'Máximo de 12 anexos permitido'`  |
| `` `Anexo '${att.filename}' excede 8 MB.` ``       | `'excede 8 MB'`                    |
| `Erro interno ao enviar o email. Tente novamente.` | `'Erro interno ao enviar o email'` |

**Regras:**

- Mensagens retornadas como JSON `{ error: "..." }`
- Frontend exibe `data.error` como fallback — busca por `data.error || 'Erro ao enviar email'` em `sendEmail()`

---

## 5. Modais e confirmações

### Modal de registro duplicado

**Arquivo:** `scripts/duplicate.js` — busca por `checkDuplicate` e `'Registro já enviado'`

```js
const title = 'Registro já enviado';
const body = `Este registro (OS #${os}) já foi enviado com sucesso em ${sentAt}. Deseja realizar um novo envio mesmo assim?`;
```

Quando existe tentativa de envio não confirmada, o mesmo modal abre com o título `Envio não confirmado` (`DOM.dupModalTitle.textContent = 'Envio não confirmado'`).

### Confirmação de exclusão

**Arquivo:** `scripts/sidebar.js` — busca por `await showConfirm('Excluir este registro?`

```js
const confirmado = await showConfirm('Excluir este registro? Esta ação não pode ser desfeita.');
```

### Confirmação de GPS

**Arquivo:** `scripts/iniciais.js` — busca por `'Deseja atualizar as coordenadas GPS?`

```js
const confirmed = await showConfirm(
  'Deseja atualizar as coordenadas GPS? A localização atual será substituída.'
);
```

### Confirmação de reenvio

**Arquivo:** `scripts/send.js` — busca por `'Este registro já foi enviado anteriormente'` em `sendEmail()`

```js
const doSend = await showConfirm(
  'Este registro já foi enviado anteriormente e sofreu alterações após o envio. Deseja reenviá-lo?'
);
```

### Validação de anexos

**Arquivo:** `scripts/ui.js` — busca por `export function showAnexosModal()`

```js
DOM.anexosModalText.textContent = `O formulário deve conter no mínimo ${ATTACHMENTS_MIN} e no máximo ${ATTACHMENTS_MAX} anexos.`;
```

Abre `#anexos-modal`, destaca o contador (`is-warning`) e rola até o Setor 4. Sem argumento, exibe o texto padrão de mínimo/máximo ("O formulário deve conter no mínimo 2 e no máximo 12 anexos."); para excesso de contagem, arquivo >8 MB ou total >4 MB, `validateSection4()` passa a mensagem específica de `limits.js`. Nenhum desses limites usa banner no topo nem texto de processamento.

### Botões dos modais

**Arquivo:** `index.html` — botões definidos como elementos HTML com IDs: `dup-modal-cancel`, `dup-modal-confirm`, `confirm-modal-cancel`, `confirm-modal-ok`, `anexos-modal-close`, `send-modal-close`

| Texto       | Busca por              | Modal     |
| ----------- | ---------------------- | --------- |
| `Cancelar`  | `dup-modal-cancel`     | Duplicate |
| `Reenviar`  | `dup-modal-confirm`    | Duplicate |
| `Cancelar`  | `confirm-modal-cancel` | Confirm   |
| `Confirmar` | `confirm-modal-ok`     | Confirm   |
| `Fechar`    | `anexos-modal-close`   | Anexos    |
| `Fechar`    | `send-modal-close`     | Send      |

**Regras:**

- `showConfirm(message, confirmLabel, options)` é genérica — editar a mensagem em quem chama, não na função
- `checkDuplicate()` monta os textos do modal de duplicidade em `duplicate.js` (`Registro já enviado` e `Envio não confirmado`)
- Botões são estáticos no HTML — mudar em todos os modais se quiser consistência

---

## 6. Botões e ações

### Botões principais

**Arquivo:** `index.html`

| Texto                                       | Busca por                        | Elemento                     |
| ------------------------------------------- | -------------------------------- | ---------------------------- |
| `Abrir menu de registros`                   | `'Abrir menu de registros'`      | `aria-label` hamburger       |
| `Novo formulário` / `Criar novo formulário` | `btn-novo-form`                  | `title`/`aria-label` botão + |
| `Enviar` (com ícone SVG)                    | `id="btn-enviar"`                | Botão enviar (`.btn-label`)  |
| `Fechar menu de registros`                  | `'Fechar menu de registros'`     | `aria-label` sidebar close   |
| `Fechar visualização ampliada`              | `'Fechar visualização ampliada'` | `aria-label` lightbox        |

### Botões durante envio

**Arquivo:** `scripts/send.js`

| Texto               | Busca por                                            |
| ------------------- | ---------------------------------------------------- |
| `Otimizando PDF...` | `'Otimizando PDF...'` em `sendEmail()`               |
| `Enviando...`       | `'Enviando...'` em `sendEmail()`                     |
| `Enviar`            | `setSendButtonLabel(btn, 'Enviar')` em `sendEmail()` |

### Botões do sidebar

**Arquivo:** `scripts/sidebar.js`

| Texto                     | Busca por                            |
| ------------------------- | ------------------------------------ |
| `Editar` (com ícone SVG)  | `sidebar-btn-edit` em `sidebar.js`   |
| `Excluir` (com ícone SVG) | `sidebar-btn-delete` em `sidebar.js` |

### Labels de status

**Arquivo:** `scripts/sidebar.js` — busca por `const statusConfig = {` em `getRecordSummary()`

```js
'Enviado';
'Alterado';
'Rascunho';
```

### Orientation overlay

**Arquivo:** `index.html` — busca por `'Gire o celular na vertical'`

```html
<p>Gire o celular na vertical</p>
<p>O formulário funciona melhor no modo retrato.</p>
```

**Regras:**

- Ícones dos botões principais, de envio e do sidebar são SVG inline (sem emoji); o texto do botão fica ao lado do SVG
- `aria-label` e `title` frequentemente duplicam — mudar nos dois
- Status labels aparecem no sidebar como badges

---

## 7. Textos de email

### Linha de assunto

**Arquivo:** `scripts/send.js` — busca por `const subject =` em `sendEmail()`

```js
const subject = `RETORNO DE ORDEM UC ${uc} OS ${os} - ${tipoLabel}`;
```

**Regras:** Template literal — manter `${uc}`, `${os}`, `${tipoLabel}`.

### Templates de corpo por Tipo de Ordem

**Arquivo:** `scripts/data/retorno-templates.js` — busca por `export const retornoTemplates = {`

Este arquivo concentra ~90% do texto dos emails. Exemplos:

```js
// Template simples
export const DESCRICAO_TEMPLATE = [{ blocos: [{ texto: '{descricao}' }] }];

// Template com variantes
export const TELEMEDICAO_TEMPLATE = [
  {
    condicao: { campo: 'executado_telemedicao', valor: 'SIM' },
    blocos: [
      { texto: 'EXECUTADO: SIM' },
      { texto: 'ATENDENTE: {atentende_com}' },
      { texto: 'REALIZADO: {realizado_telemedicao}' },
    ],
  },
  // ...
];
```

**Regras:**

- Placeholders `{campo}` resolvem de `data.retorno` primeiro, depois `data.iniciais`; valor vazio ou inexistente vira `(nao preenchido)` (depois normalizado para `(NAO PREENCHIDO)`) — mudar nome do placeholder quebra a resolução
- Texto estático (sem `{}`) pode ser mudado livremente
- Condições (`condicao.valor`) devem bater com as opções do SELECT correspondente em `fields-data.js`
- Templates compartilhados: editar a constante uma vez afeta todos os tipos que a usam

### Headers no email

**Arquivo:** `scripts/email.js` — busca por `'EQUIPAMENTOS INSTALADOS:'` e `'EQUIPAMENTOS RETIRADOS:'` em `composeEmail()`

| Texto                      | Busca por                    |
| -------------------------- | ---------------------------- |
| `EQUIPAMENTOS INSTALADOS:` | `'EQUIPAMENTOS INSTALADOS:'` |
| `EQUIPAMENTOS RETIRADOS:`  | `'EQUIPAMENTOS RETIRADOS:'`  |
| `(nao preenchido)`         | `'nao preenchido'`           |

**Regras:**

- Headers de equipamentos espelham o HTML — manter sincronizado
- `(nao preenchido)` é o valor usado por `resolvePlaceholders()` quando o campo do template está vazio ou não existe (em qualquer template)

---

## 8. Placeholders e estados vazios

### Placeholders de input

| Texto                          | Busca por                                                                        | Contexto                               |
| ------------------------------ | -------------------------------------------------------------------------------- | -------------------------------------- |
| `Selecione`                    | `placeholder.textContent = 'Selecione'` em `createSelectInput()` (`iniciais.js`) | Placeholder de todos os SELECTs        |
| `dd/mm/aaaa`, `hh:mm`, `00000` | `const FIELD_PLACEHOLDERS = {` em `iniciais.js`                                  | Placeholders de data, hora, UC e OS    |
| `' '` (espaço)                 | `input.placeholder = ' '` em `retornos.js`                                       | Campos de retorno usam label flutuante |
| `-3.4516,-38.4576`             | `'-3.4516,-38.4576'` em `iniciais.js`                                            | Exemplo no input de coordenadas        |
| `Buscar por UC, OS ou tipo...` | `placeholder="Buscar por UC, OS ou tipo..."`                                     | Filtro do sidebar (`index.html`)       |

**Regras:**

- "Selecione" em `iniciais.js` — busca por `'Selecione'` em `createSelectInput()` — é **genérico** para TODOS os SELECTs
- Iniciais usa `FIELD_PLACEHOLDERS[field.nome] ?? ' '` para inputs; campos de data também mostram um `.date-placeholder` com `FIELD_PLACEHOLDERS[field.nome] ?? field.label`. Em Retorno, inputs não-select usam `' '` e o label aparece flutuante — o placeholder não é mais `field.label`

### Estados vazios

| Texto                                                                                          | Busca por                                                                          |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `Nenhum registro encontrado.`                                                                  | `'Nenhum registro encontrado'` em `renderSidebar()`                                |
| `` `Nenhum registro encontrado para "${filterTerm}".` ``                                       | `'Nenhum registro encontrado para'`                                                |
| `(rascunho vazio)`                                                                             | `'rascunho vazio'`                                                                 |
| `Selecione o Tipo de Ordem na seção "Início"...`                                               | `'Selecione o Tipo de Ordem'`                                                      |
| `A descrição do serviço está na seção Revisão. Preencha-a somente com informações adicionais.` | `'A descrição do serviço está na seção Revisão'` em `index.html` (`#retorno-info`) |
| `Nenhum anexo adicionado. Use o clipe para adicionar imagens ou PDFs.`                         | `'Nenhum anexo adicionado'` em `index.html` (`#anexos-empty`)                      |
| `—` (em dash)                                                                                  | `DOM.retornoDesc.innerHTML = '—'` em `reset.js`                                    |

**Regras:**

- `(rascunho vazio)`: fallback para registros sem UC+OS no sidebar
- Mensagem de retorno prompt — busca por `'Selecione o Tipo de Ordem'` em `index.html` — aparece quando nenhum Tipo de Ordem está selecionado
- Aviso da descrição na seção Retorno — `#retorno-info` em `index.html` — `renderRetorno()` (`retornos.js`) exibe quando o tipo não tem campos próprios de retorno (só a descrição), que é preenchida na seção 5 (Revisão); tipos com campos próprios continuam exibindo os campos
- A pré-visualização do e-mail (seção 5) não tem texto de estado vazio: a caixa `#email-preview` fica oculta enquanto `#preview-corpo` está vazio (sem `—` nem outro texto); o preview só mostra campos/itens preenchidos — ver `email-composition-guide`

### Setor 4 (Anexos)

Além do estado vazio listado acima, os textos hardcoded do Setor 4 ficam em `index.html` (os números não usam `ATTACHMENTS_MIN`/`ATTACHMENTS_MAX` daqui; se mudar os limites em `scripts/limits.js`, atualize estes textos — o contador é recalculado em JS):

| Texto                                                                                                                                        | Elemento                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `Informações sobre anexos`                                                                                                                   | `aria-label`/`title` do botão `i` e `aria-label` do popover      |
| `Mínimo 2 anexos (imagens ou PDFs)` / `Máximo de 12 arquivos`                                                                                | `#anexos-info-popover`                                           |
| `Adicionar anexos (imagens ou PDFs)` / `Adicionar anexos`                                                                                    | `aria-label`/`title` do botão de clipe                           |
| `Limite de 12 anexos excedido. Remova N anexo(s) para enviar.`                                                                               | `#anexos-limit-warning` (dinâmico, aparece só acima de 12)       |
| `Limite máximo de 24 anexos: N arquivo(s) não adicionado(s).` / `Arquivo(s) acima de 30 MB ignorado(s): nomes.`                              | `#anexos-limit-warning` (avisos transitórios da última seleção)  |
| `Anexo(s) excedem 8 MB: nomes. Remova-os para enviar.` / `Os anexos somam X MB e excedem o limite total de 4 MB. Remova anexos para enviar.` | `#anexos-limit-warning` (só após a fila de compactação terminar) |
| `0/12`                                                                                                                                       | `#file-count` (atualizado por `updateFileCount()`)               |
| `O formulário deve conter no mínimo 2 e no máximo 12 anexos.` (mínimo) ou mensagens específicas de `limits.js` (excesso)                     | modal gerado por `showAnexosModal()` (`ui.js`)                   |

Não existe texto de progresso/compactação: a compactação na escolha é silenciosa; a única informação nova é de limite excedido.

---

## Arquivos de referência rápida

| Arquivo                             | O que contém                                                                  |
| ----------------------------------- | ----------------------------------------------------------------------------- |
| `index.html`                        | Títulos, botões, modais, subtítulos, placeholders HTML, labels de equipamento |
| `scripts/fields.js`                 | Labels dos campos iniciais                                                    |
| `scripts/data/fields-data.js`       | Labels de retorno, opções de SELECT, listas estáticas (técnicos = fallback)   |
| `scripts/tecnicos.js`               | Lista de técnicos em uso (cache/endpoint `/api/tecnicos`)                     |
| `scripts/limits.js`                 | Limites de anexos (mínimo 2, máximo 12) e de tamanho                          |
| `scripts/data/retorno-templates.js` | Templates de email, placeholders, texto de corpo                              |
| `scripts/email.js`                  | Headers de email, fallback "(nao preenchido)"                                 |
| `scripts/validation.js`             | Erros de validação                                                            |
| `scripts/send.js`                   | Assunto do email, mensagens de envio, botão Enviando...                       |
| `scripts/sidebar.js`                | Erros, estados vazios, botões Editar/Excluir, status                          |
| `scripts/iniciais.js`               | "Selecione", coordenadas, confirmação GPS                                     |
| `scripts/duplicate.js`              | Modal de registro duplicado                                                   |
| `scripts/ui.js`                     | Modais de anexos e de envio                                                   |
| `scripts/attachments.js`            | Erros de anexos                                                               |
| `scripts/persistence.js`            | Erro de cota                                                                  |
| `scripts/utils.js`                  | Erro de geolocalização                                                        |
| `scripts/equipment-keys.js`         | Labels de equipamentos                                                        |
| `scripts/reset.js`                  | Em dash de estado vazio                                                       |
| `manifest.json`                     | Nome e descrição do PWA                                                       |
| `netlify/functions/send.cjs`        | Erros do backend                                                              |

## Situações a evitar

- ❌ Mudar label de retorno em `retornos.js` em vez de `fields-data.js` — `retornos.js` só renderiza
- ❌ Mudar nome de opção de SELECT sem atualizar `condicao.valor` no template de email
- ❌ Mudar texto de placeholder sem verificar se é o "Selecione" genérico (afeta todos os SELECTs)
- ❌ Mudar subtítulo de equipamento no HTML e esquecer o mesmo texto no email (`email.js`)
- ❌ Mudar nome em `tipoOrdemOptions` sem atualizar chaves em `retornoFieldsByTipo` e `retornoTemplates`
- ❌ Quebrar template literals removendo `${var}` ou `{campo}`
- ❌ Assumir que o label vira placeholder automaticamente — Iniciais usa `FIELD_PLACEHOLDERS`/espaço e Retorno usa label flutuante; o placeholder não é o label
- ❌ Procurar o campo `descricao` na seção Retorno — ele é exibido na seção 5 (Revisão)
