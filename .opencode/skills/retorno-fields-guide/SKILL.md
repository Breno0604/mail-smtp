---
name: retorno-fields-guide
description: 'Use quando adicionar, modificar ou criar campos de retorno de um Tipo de Ordem EXISTENTE (campos de retorno, novos campos, planilha dados_projeto/tipos_ordem_template.xlsx). Para NOVO tipo de ordem use order-types-guide.'
---

# Guia de Campos de Retorno

## Quando usar

Use esta skill quando:

- O usuário solicitar adição de novos campos de retorno a um Tipo de Ordem
- O usuário mencionar a planilha `dados_projeto/tipos_ordem_template.xlsx` (aba `campos_retorno`)
- A tarefa envolver modificar o arquivo `scripts/data/fields-data.js` para adicionar campos
- O usuário falar sobre "campos de retorno", "novos campos", "Tipo de Ordem"

## Fonte de verdade

**O código é a fonte de verdade:** `scripts/data/fields-data.js` (`retornoFieldsByTipo`) e `scripts/data/retorno-templates.js` (`retornoTemplates`).

A planilha `dados_projeto/tipos_ordem_template.xlsx` (aba `campos_retorno`) é um **recorte histórico e parcial**: tem apenas 8 linhas, cobre basicamente TELEMEDIÇÃO e CORTE DE UC POR DEF TECNICO e ainda lista campos que já foram removidos do código. Use-a como referência de negócio, mas **confira sempre o código**; se a planilha divergir, sinalize ao usuário antes de implementar.

**Colunas da planilha**:

- `ordem`: ordem de exibição (1, 2, 3...)
- `linha_campo`: agrupamento visual (mesmo valor = lado a lado)
- `tipo_ordem`: nome exato do Tipo de Ordem (múltiplos separados por vírgula = compartilhado)
- `campo_nome`: ID do campo (snake_case recomendado, kebab-case para legados)
- `campo_label`: texto visível do label
- `tipo`: `SELECT`, `TEXT`, `NUMBER`, `TEXTAREA` (converter para minúsculo no código)
- `opcoes`: opções do SELECT, separadas por vírgula
- `gatilho_campo`: campo pai (`NÃO TEM` = sem condicional)
- `gatilho_valor`: valor(es) que ativam o campo (separados por vírgula)

## Regras essenciais

### 1. Match exato do Tipo de Ordem

O `tipo_ordem` da planilha deve corresponder **exatamente** ao nome no dropdown `tipo-ordem` em `iniciaisFields`. Se divergir, **sinalizar ao usuário antes de implementar**.

### 2. Estrutura do campo

```js
{ linha: <linha_campo>, nome: "<campo_nome>", label: "<campo_label>", tipo: "<tipo_minúsculo>" }
```

- Para SELECT: adicionar `opcoes: ["OPCAO_1", "OPCAO_2", ...]`
- Não incluir manualmente o placeholder "Selecione" (sistema adiciona automaticamente)

### 3. Condicionais

- **Sem condicional** (`gatilho_campo = "NÃO TEM"`): não adicionar propriedade `condicional`
- **Condicional simples** (um valor): `condicional: { campoRef: "<campo>", valor: "<valor>" }`
- **Multi-valor** (vírgula): `condicional: { campoRef: "<campo>", valor: ["VALOR_1", "VALOR_2"] }`
- **Negado** (todos exceto um): `condicional: { campoRef: "<campo>", valor: "<valor_excluido>", negado: true }`

### 4. Campos compartilhados

Quando `tipo_ordem` contém múltiplos nomes (ex: `"TIPO_A,TIPO_B"`):

- Criar constante compartilhada: `const TIPO_AB_FIELDS = [...]`
- Declarar **antes** do `retornoFieldsByTipo`
- Ambos os tipos apontam para a mesma referência

### 5. Remoção do FIELD_DESCRICAO

Quando um Tipo de Ordem recebe campos específicos pela primeira vez:

- **Remover** o `FIELD_DESCRICAO` (placeholder do `default`)
- O novo array **não** deve incluir `FIELD_DESCRICAO` a menos que a planilha o liste
- A descrição continua obrigatória em todo tipo (é exibida na seção Revisão): o campo `descricao` deve existir no array do tipo — via `FIELD_DESCRICAO` ou inline, como em `UC_CORTADA_FIELDS`. Sem ele o formulário fica sem o campo e `{descricao}` vira `(NAO PREENCHIDO)` no email

### 6. Ordenação

- Campos ordenados pela coluna `ordem` da planilha
- **Campo pai antes do filho** no array (cascata: se B depende de A, A deve vir antes)

## Comportamento automático (não implementar)

O sistema já cuida automaticamente de:

- Validação de campos visíveis (todos obrigatórios)
- Exclusão de campos ocultos de validação, email e persistência
- Limpeza automática de campos ocultos
- Persistência via `debouncedSave`
- Atualização do preview do email (normalização MAIÚSCULAS sem acentos)
- Reatividade de condicionais (listeners de `change`)
- Troca de Tipo de Ordem: `handleTipoChange()` compara o conteúdo do schema (`sameSchema` por JSON dos campos) e preserva `state.retorno` quando a forma é igual; schema diferente limpa o retorno anterior

**Não implementar lógica customizada** para esses comportamentos.

## Checklist de implementação

### Antes

- [ ] Conferir se `tipo_ordem` da planilha existe exatamente em `iniciaisFields`
- [ ] Identificar tipos compartilhados → definir constante
- [ ] Verificar se tipos usam `default` (FIELD_DESCRICAO) → planejar remoção
- [ ] Identificar condicionais negados (todos exceto um) → usar `negado: true`

### Durante

- [ ] Campos ordenados pela coluna `ordem`
- [ ] Campo pai antes do filho (cascata)
- [ ] Tipos em minúsculo (`SELECT` → `select`)
- [ ] `linha` conforme `linha_campo`
- [ ] `opcoes` como array de strings
- [ ] `condicional` com `campoRef`, `valor` e `negado` quando aplicável
- [ ] Constantes compartilhadas antes do `retornoFieldsByTipo`
- [ ] `FIELD_DESCRICAO` removido dos tipos que receberam campos

### Após

- [ ] Rodar `npm test` — todos os testes devem passar
- [ ] Confirmar que o Husky bumpou `CACHE_NAME` no `sw.js` (automático no pre-commit)
- [ ] Adicionar testes em `tests/fields.test.js` (estrutura, contagem, propriedades)
- [ ] Adicionar testes em `tests/retornos.test.js` (renderização, condicionais)
- [ ] Adicionar testes em `tests/email.test.js` se impacta composição do email
- [ ] Verificar match exato entre planilha e código
- [ ] Confirmar que nenhum campo compartilha referência indevidamente

## Situações a evitar

- ❌ Adicionar campos sem remover `FIELD_DESCRICAO`
- ❌ Nomes de campo duplicados no mesmo array
- ❌ Campo condicional antes do campo pai
- ❌ Compartilhar constante entre tipos com campos diferentes
- ❌ Incluir "Selecione" manualmente nas opções
- ❌ Implementar validação/persistência/reactividade customizada
- ❌ Alterar `retornos.js`, `validation.js`, `email.js` ou `persistence.js` — exceto `retorno-templates.js` quando necessário para templates de email

## Arquitetura do Sistema de Retorno

O fluxo completo de renderização e coleta dos campos de retorno é:

```
scripts/fields.js  →  scripts/retornos.js  →  scripts/collectors.js  →  state → email.js
(definição)          (renderização DOM)      (coleta dados)           (composição)
```

1. **`scripts/fields.js`** — Define `iniciaisFields` (com `tipo-ordem` dropdown), reexporta `retornoFieldsByTipo` e oferece `getRetornoFields(tipo)`; o mapeamento tipo → array de campos fica em `scripts/data/fields-data.js`
2. **`scripts/retornos.js`** — `renderRetorno()` usa `getRetornoFields(tipo)` + `agruparPorLinha()` para renderizar campos, separando os de `REVISAO_FIELD_NAMES` em `#revisao-campos` (seção Revisão) dos demais em `#retorno-campos`; `updateConditionalFields()` gerencia visibilidade condicional
3. **`scripts/collectors.js`** — `collectRetorno()` percorre apenas campos visíveis (`display !== 'none'`) e coleta para o state, usando `getRetornoFieldGroups()` (grupos de `DOM.retornoCampos` + `DOM.revisaoCampos`)
4. **`scripts/email.js`** — `composeEmail()` primeiro tenta `applyRetornoTemplate(tipo, data)`; se não houver template, faz fallback iterando `getRetornoFields(tipo)` campo a campo
5. **`scripts/validation.js`** — Valida apenas campos visíveis (pula grupos com `display: none`), também via `getRetornoFieldGroups()`

### Renderização de layout (agruparPorLinha)

Campos com mesmo valor de `linha` são renderizados lado a lado em um container `flex`. O agrupamento é feito pela função `agruparPorLinha()` em `retornos.js`:

```js
// Exemplo: linha 3 → ramal e medicao lado a lado
{ linha: 3, nome: "ramal", label: "Ramal", ... },
{ linha: 3, nome: "medicao", label: "Medição", ... },
```

Campos que omitem `linha` recebem fallback para sua posição no array (cada um em linha própria).

A **Descrição do Serviço** (`descricao`) é a exceção: `renderRetorno()` mantém no container `#revisao-campos` (seção 5 — Revisão, acima da pré-visualização do e-mail) os campos listados em `REVISAO_FIELD_NAMES` (hoje só `descricao`), em todos os Tipos de Ordem. A seção Retorno renderiza os demais campos do tipo e, quando não sobra nenhum, mostra o aviso `#retorno-info` (`A descrição do serviço está na seção Revisão. Preencha-a somente com informações adicionais.`). `collectRetorno()` e `validateSection3()` usam `getRetornoFieldGroups()` (`collectors.js`), que lê os grupos dos dois containers. O valor continua em `state.retorno.descricao` (obrigatório, 5 a 2000 caracteres); e-mail, histórico e registros salvos não mudam.

### Sistema de condicionais (updateConditionalFields)

A função `updateConditionalFields()` em `retornos.js`:

1. Para cada campo com `condicional`, localiza o elemento de controle (`campoRef`)
2. Se o controle não tem valor selecionado (placeholder "Selecione"), o campo permanece oculto
3. Compara o valor do controle com `condicional.valor` (array ou string)
4. Se `condicional.negado === true`, inverte a lógica (mostra quando NÃO corresponde)
5. Campos ocultos têm seu valor limpo automaticamente

### Sistema de templates de email (retorno-templates.js)

`retorno-templates.js` mapeia cada Tipo de Ordem para um template declarativo que controla o corpo do email:

```
retornoFieldsByTipo (fields-data.js)  →  retornoTemplates (retorno-templates.js)  →  composeEmail (email.js)
(definição dos campos)                   (template do email)                          (composição final)
```

- `applyRetornoTemplate(tipo, data)` resolve placeholders de `{campo}` usando `data.retorno` e, quando necessário, `data.iniciais`; valor vazio ou ausente vira `(nao preenchido)` (depois normalizado para `(NAO PREENCHIDO)`)
- Se há template customizado para o tipo, ele é usado (substitui o fallback campo-a-campo)
- Se não há template, `composeEmail()` itera `getRetornoFields(tipo)` e inclui cada campo no email
- Para campos novos que devem aparecer no email, criar ou atualizar o template em `retorno-templates.js`
- `DESCRICAO_TEMPLATE` é o template padrão para tipos que só têm `FIELD_DESCRICAO`

## Panorama completo dos Tipos de Ordem

Estado atual (conferir com o código antes de usar):

- **40 tipos** no dropdown `tipo-ordem` (`tipoOrdemOptions` em `fields-data.js`)
- **44 chaves** em `retornoFieldsByTipo`: as 40 + 3 **históricas** (`DESLOCAMENTO DE SUBESTAÇÃO`, `LIGAÇÃO NOVA ISOLADA`, `LIGAÇÃO NOVA SIMULTÂNEA`), mantidas para abrir registros antigos, + `default`
- **11 tipos** com campos próprios; **29** usam apenas `FIELD_DESCRICAO` (nesses 29 a seção Retorno mostra só o aviso da descrição, que fica na seção Revisão)
- **43 templates** em `retornoTemplates` (32 são o template mínimo de descrição)
- **Nenhum** campo usa `condicional.negado` hoje

### Tipos com campos de retorno próprios (11)

| #   | Tipo de Ordem                        | Constante                | Campos | Condicionais |
| --- | ------------------------------------ | ------------------------ | ------ | ------------ |
| 1   | INSPECAO UC CORTADA I15              | `UC_CORTADA_FIELDS`      | 9      | sim          |
| 2   | INSPECAO UC CORTADA I30              | `UC_CORTADA_FIELDS`      | 9      | sim          |
| 3   | INSPECAO UC CORTADA I90              | `UC_CORTADA_FIELDS`      | 9      | sim          |
| 4   | INSPECAO UC CORTADA I180             | `UC_CORTADA_FIELDS`      | 9      | sim          |
| 5   | CORTE POR FALTA DE PAGAMENTO         | inline                   | 2      | não          |
| 6   | DESLIG.PROG.MANUTENÇÃO               | inline                   | 2      | não          |
| 7   | LIGACAO NOVA MEDIA TENSAO            | `LIGACAO_NOVA_MT_FIELDS` | 12     | sim          |
| 8   | LIGACAO NOVA MT - CLIENTE LIVRE      | `LIGACAO_NOVA_MT_FIELDS` | 12     | sim          |
| 9   | TELEMEDIÇÃO MANUTENÇÃO               | `TELEMEDICAO_FIELDS`     | 6      | sim          |
| 10  | TELEMEDIÇÃO MANUTENÇÃO CLIENTE LIVRE | `TELEMEDICAO_FIELDS`     | 6      | sim          |
| 11  | TELEMEDIÇÃO MANUTENÇÃO LOTE          | `TELEMEDICAO_FIELDS`     | 6      | sim          |

### Tipos usando `FIELD_DESCRICAO` (32)

| #   | Tipo de Ordem                      |
| --- | ---------------------------------- |
| 1   | ADEQUACAO SMF                      |
| 2   | AFERIÇÃO DE MEDIDOR                |
| 3   | AFERIÇÃO MEDIDOR CLIENTE LIVRE     |
| 4   | COLHER LEITURA                     |
| 5   | CORTE DE UC POR DEF TECNICO        |
| 6   | CORTE DEFINITIVO A PEDIDO          |
| 7   | DISPON. SAIDA SERIAL MEDIDOR       |
| 8   | EXECUÇÃO DE MUDANÇA DE TARIFA      |
| 9   | EXECUCAO DO ACRESCIMO DE POTENCIA  |
| 10  | EXECUCAO DO DECRESCIMO DE POTENCIA |
| 11  | GRANDES CLIENTES SEM MEDIÇÃO       |
| 12  | GRANDES CLIENTES SELO ROMPIDO      |
| 13  | INSTALACAO DO DISPLAY              |
| 14  | LIBERAÇÃO DE PULSO                 |
| 15  | RELIGACAO NORMAL RURAL             |
| 16  | RELIGAÇÃO NORMAL URBANA            |
| 17  | RESELAR MEDICAO                    |
| 18  | RESSERVICO                         |
| 19  | RETIRAR EQUIPAMENTOS               |
| 20  | RETIRAR RAMAL                      |
| 21  | SERVIÇO ESPECIAL OPERAÇÃO GRUPO A  |
| 22  | SUBST. DE EQUIPAMENTO DE MEDICAO   |
| 23  | SUBST. MEDIDOR A PEDIDO            |
| 24  | SUBST. MEDIDOR INICIATIVA COELCE   |
| 25  | SUBSTITUIÇÃO DA BATERIA DO MEDIDOR |
| 26  | SUBSTITUIÇÃO DE DISPLAY            |
| 27  | VISITA TECNICA GRUPO A             |
| 28  | VISTORIA DA UC                     |
| 29  | VISTORIA GERAÇÃO DISTRIBUIDA       |
| 30  | DESLOCAMENTO DE SUBESTAÇÃO         |
| 31  | LIGAÇÃO NOVA ISOLADA               |
| 32  | LIGAÇÃO NOVA SIMULTÂNEA            |

Os itens 30–32 são **históricos** (fora do dropdown): existem para abrir registros antigos e não devem ser removidos.

## Pontos de Atenção

### Atenção 1: Match exato de nomes

Os nomes em `retornoFieldsByTipo` devem corresponder **exatamente** aos valores do dropdown `tipo-ordem` em `iniciaisFields`. Diferenças sutis de acentuação quebram o match:

- `"INSPECAO UC CORTADA I15"` (sem acento) ≠ `"EXECUÇÃO DE MUDANÇA DE TARIFA"` (com acento)
- `"LIGACAO NOVA MEDIA TENSAO"` (sem acento) ≠ `"LIGAÇÃO NOVA SIMULTÂNEA"` (com acento)
- `"AFERIÇÃO DE MEDIDOR"` (com acento) ≠ `"EXECUCAO DO ACRESCIMO DE POTENCIA"` (sem acento)

### Atenção 2: Ordem de campos condicionais em cascata

O campo pai deve vir **antes** do filho no array. Exemplo de cascata em `TELEMEDICAO_FIELDS`:

```
executado_telemedicao → motivo_cancelamento_telemedicao → descreva_problema_telemedicao
```

### Atenção 3: Negado vs. Multi-valor

- Use `negado: true` quando o campo deve aparecer para **todos exceto** um valor específico
- Use `valor: ["VAL1", "VAL2"]` (array) para múltiplos valores que ativam o campo
- O suporte a `negado` continua em `retornos.js`, mas **nenhum campo atual usa**: o antigo exemplo (`acesso_desligamento` em `DESLIG.PROG.MANUTENÇÃO`) foi removido. Só introduza `negado` se a regra de negócio pedir.

### Atenção 4: Consistência de nomenclatura de field names

O codebase atualmente mistura:

- `kebab-case`: `situacao-cliente`, `aplicado-toi`, `tipo-servico`
- `snake_case`: `situacao_corte`, `medidor_afericao`, `retorno_ligacao`
- Manter o padrão existente para cada grupo de campos, evitando misturar no mesmo array

### Atenção 5: Registro de `linha`

- Campos que ficam sozinhos na linha podem omitir `linha` (fallback para posição no array)
- Mas é mais seguro incluir `linha` explicitamente seguindo a coluna `linha_campo` da planilha
- Todos os campos na mesma `linha` devem ter o mesmo valor numérico

### Atenção 6: Registro de `obrigatorio`

- Campos de retorno **não** usam a propriedade `obrigatorio` — todos são obrigatórios por padrão
- A validação em `validation.js` trata todos os campos visíveis como obrigatórios
- Não incluir `obrigatorio: true` nos campos de retorno

### Atenção 7: Atualização do CACHE_NAME

Após adicionar campos estáticos, o `CACHE_NAME` no `sw.js` é atualizado automaticamente pelo hook do Husky quando arquivos JS/CSS/HTML são modificados.

### Atenção 8: Tipos que compartilham constantes

Ao implementar um tipo que pode compartilhar campos com outro existente, verificar:

- Se os campos são **exatamente iguais** → usar a mesma constante (ex: `UC_CORTADA_FIELDS`)
- Se os campos são **diferentes** → criar array separado (ex: `SUBST. MEDIDOR A PEDIDO` e `SUBST. MEDIDOR INICIATIVA COELCE` podem ser diferentes)
