---
name: skill-auditor
description: 'Use quando houver mudança arquitetural relevante, criação/remoção de skill, skill desatualizada, conflito entre skill e código, padrão recorrente de erro da IA ou pedido de auditoria/sincronização das skills. Sintomas: agente seguiu instrução antiga, mesma correção repetida, contagem divergente. Não use para bug funcional do app — use debugging-guide.'
---

# Auditoria e Sincronização de Skills

## Quando usar

- Depois de mudança arquitetural relevante: módulo criado/removido/renomeado, novo fluxo, novo limite/constante, mudança de schema/IndexedDB, nova rota ou variável de ambiente, mudança no service worker ou no deploy
- Quando um agente erra repetidamente pelo mesmo motivo ou o usuário precisa corrigir a mesma instrução mais de uma vez (padrão recorrente de erro da IA)
- Quando uma skill cita arquivo, função, ID, texto, contagem ou comportamento que mudou
- Ao criar, remover ou renomear skill, ou quando o usuário pedir auditoria/sincronização das skills
- Antes de um release grande, como revisão de consistência da documentação para agentes

**Não use** para bug funcional do app (use `debugging-guide`) nem para implementar feature (use `feature-development-guide`).

## Princípios

1. **O código atual é a fonte de verdade.** Conteúdo de skill, memória do modelo e planilhas históricas não valem contra o código/tests atuais.
2. **Diff mínimo preservando o escopo.** Corrija o trecho errado, mantenha estrutura, tom, tabelas e seções úteis. Não reescreva a skill inteira para corrigir um item; não remova guardrails válidos.
3. **Sem duplicação.** Regra detalhada mora na skill dona do assunto; as outras apontam para ela pelo nome em backticks. Só crie skill nova se o tema não couber nas existentes e for altamente específico do projeto.
4. **Não inventar.** Alegação não confirmada no código vira pendência no relatório, não instrução. Na dúvida, use `grep`/`read` e testes.
5. **Separação de escopo.** A auditoria altera skills, `AGENTS.md` e o log de auditoria. Não altere código de produção, testes, CI ou deploy como parte da auditoria; se achar um bug real no código, registre em "Achados não corrigidos" e trate à parte.
6. **Fluxo do repositório.** Toda alteração entra por branch + PR + CI verde + merge (ver `AGENTS.md` → Dev workflow). Nunca commitar direto em `main` nem usar `--no-verify`.

## Fluxo de auditoria

### 1. Inventariar

- Listar todas as pastas em `.opencode/skills/` e ler os `SKILL.md` existentes (incluindo esta skill)
- Ler `AGENTS.md` (Skills/roteamento, Stack, Dev workflow, Key conventions)
- Ler o histórico em `.opencode/skills/skill-auditor/AUDIT-LOG.md` para saber o que já foi auditado
- Ver mudanças recentes: `git log --oneline -20 -- .opencode/skills scripts tests netlify` e arquivos tocados desde a última entrada do log

### 2. Detectar o que mudou

Use o tipo de gatilho para focar a busca:

| Mudança                                    | O que conferir nas skills                                                                                                     |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Novo/removido módulo ou import             | Grafo de `feature-development-guide`, `sw.js`/`STATIC_ASSETS` (`pwa-offline-release-guide`), skills que citam o arquivo       |
| Novo ID/classe/elemento no HTML            | `ui-text-guide`, `ui-design-system-mobile-guide`, `feature-development-guide`, `tests/helpers/dom-fixture.js`                 |
| Novo limite/constante/regra                | `limits.js`, validação, backend espelhado, skills de anexos/persistência/email                                                |
| Mudança de schema/IndexedDB/quota/snapshot | `persistence-data-integrity-guide`, `AGENTS.md`, `feature-development-guide` (Cenário D)                                      |
| Novo código de erro/telemetria/alerta      | `alerting-observability-guide`, `debugging-guide`, `email-composition-guide` (se envio)                                       |
| Novo tipo de ordem/campo/template          | `order-types-guide`, `retorno-fields-guide`, `email-composition-guide`, contagens do panorama                                 |
| Mudança de cache/manifest/deploy/rota      | `pwa-offline-release-guide`, `feature-development-guide` (Cenário F), `AGENTS.md`                                             |
| Mudança visual/tokens/Tailwind             | `ui-design-system-mobile-guide`, `ui-text-guide` (se texto)                                                                   |
| Mudança de anexos/PDF/compressão           | `attachments-pdf-pipeline-guide`, `feature-development-guide` (Setor 4), `ui-text-guide`                                      |
| Erro recorrente da IA                      | Descobrir qual instrução faltou ou estava errada, corrigir a skill dona e, se for guardrail, reforçar em "Situações a evitar" |
| Testes adicionados/removidos               | Contagem em `AGENTS.md`, skills que citam arquivos de teste                                                                   |

### 3. Verificar cada skill contra o código

- **Caminhos:** todo `scripts/...`, `tests/...`, `netlify/...` citado existe?
- **Símbolos/IDs/textos:** funções, constantes, IDs DOM e mensagens citadas existem com o nome exato?
- **Contagens:** números (tipos de ordem, campos, templates, testes, limites) batem com o código?
- **Frontmatter:** `name` igual ao nome da pasta, `description` presente com gatilhos/sintomas/exclusão (`Não use para ... — use ...`) e arquivo em UTF-8 sem BOM
- **Registro no `AGENTS.md`:** toda pasta em `.opencode/skills/` aparece no índice mínimo de IDs/roteamento do `AGENTS.md`? Skill removida saiu do índice? O catálogo detalhado fica nas descrições, não duplicado no AGENTS
- **Conflitos e redundâncias:** duas skills mandam coisas diferentes para o mesmo ponto? Regra repetida em vez de referenciada?
- **Lacunas de guardrail:** falta aviso de perda de dados, segurança, limite de sistema, pré-requisito de deploy ou erro silencioso em área crítica?
- **Escopo:** a skill continua dona só do que promete, sem virar manual genérico?

### 4. Classificar achados

- **Obsoleto:** instrução/texto/caminho que não corresponde mais ao código — corrigir ou remover
- **Inconsistente:** formato quebrado, nome/descrição divergente, conflito entre skills — padronizar no menor diff
- **Lacuna:** guardrail ausente que permitiu ou permitiria erro recorrente — adicionar à skill dona
- **Pendente:** achado grande, ambíguo ou que exige decisão do usuário — não editar, registrar

### 5. Aplicar os diffs

- Um assunto por skill dona; nas demais, apenas referência curta
- Use os nomes/strings exatos do código; não use "etc." para esconder arquivos que precisam mudar
- Preserve seções e regras existentes que continuam válidas; não reformate o arquivo inteiro sem necessidade
- Ao adicionar skill: criar `.opencode/skills/<nome>/SKILL.md`, adicionar ao índice mínimo de IDs/roteamento do `AGENTS.md` e registrar no `AUDIT-LOG.md`
- Ao remover/renomear skill: atualizar `AGENTS.md`, referências em outras skills e remover/ajustar a pasta
- Se um erro recorrente da IA vier de falta de contexto, torne a instrução objetiva (gatilho + regra + onde verificar) em vez de texto genérico

### 6. Validar

- `npx prettier --check ".opencode/skills/*/SKILL.md" AGENTS.md` (ou `prettier --write` nos alterados)
- Conferir que cada `SKILL.md` alterado é UTF-8 sem BOM (o arquivo começa em `---`, sem bytes `EF BB BF`)
- Refazer a busca de referências antigas/removidas e confirmar que não sobrou nenhuma
- Conferir `git diff --stat`: o diff deve ser proporcional ao problema
- Se a contagem de testes em `AGENTS.md` ficou desatualizada, atualizar (a suíte roda no pre-push)
- Nenhuma mudança de comportamento do app deve resultar daqui — só documentação

### 7. Registrar e entregar

Adicionar entrada em `.opencode/skills/skill-auditor/AUDIT-LOG.md` (formato abaixo) e seguir o fluxo de branch/commit/push/PR/CI/merge do `AGENTS.md`.

## Convenções das skills do projeto

- Caminho: `.opencode/skills/<nome>/SKILL.md` (arquivos de apoio dentro da mesma pasta só se indispensáveis)
- Frontmatter:

```markdown
---
name: nome-da-pasta
description: 'Use quando ... Sintomas: ...'
---
```

- `description` em português, com gatilhos e sintomas práticos
- Corpo em PT-BR, código/identificadores/arquivos nos nomes reais; headings em Markdown
- Incluir, quando fizer sentido: quando usar, fontes da verdade, checklist, testes de referência e "Situações a evitar"
- Referenciar outras skills pelo nome em backticks em vez de copiar regras

## Formato do registro de auditoria

Arquivo: `.opencode/skills/skill-auditor/AUDIT-LOG.md` (ordem cronológica, entradas novas no fim).

```markdown
### AAAA-MM-DD — [motivo curto]

- **Gatilho:** [mudança arquitetural / padrão de erro da IA / auditoria pedida]
- **Referência:** [PR, commit ou descrição]
- **Skills alteradas:** [skill — o que mudou e por quê]
- **Achados não corrigidos:** [pendências com motivo; ou "nenhum"]
```

Mantenha o resumo curto (poucas linhas por skills alteradas); o detalhe fica no diff.

## Situações a evitar

- ❌ Reescrever uma skill inteira quando algumas linhas resolvem
- ❌ Criar skill genérica ou duplicar regra que já vive em outra skill
- ❌ Copiar caminho/função/contagem de memória sem conferir no código
- ❌ Deletar avisos históricos importantes (planilha parcial, campos/tipos legados, certificado self-signed intencional)
- ❌ Remover guardrail sem confirmar que o risco deixou de existir
- ❌ Corrigir código de produção dentro da auditoria de skills sem pedido explícito
- ❌ Esquecer de atualizar `AGENTS.md` ao criar/remover skill ou de registrar no `AUDIT-LOG.md`
- ❌ Commitar direto em `main`, pular CI ou usar `--no-verify`
