# Histórico de Auditorias das Skills

Registro das auditorias e sincronizações feitas pela skill `skill-auditor`.
Ordem cronológica (entradas novas no fim). Cada entrada é curta: o que mudou e por quê.

## Registros

### 2026-12-26 — Criação da skill de manutenção

- **Gatilho:** pedido para padronizar a auditoria e sincronização das skills do projeto.
- **Referência:** criação da skill `skill-auditor`.
- **Skills alteradas:** `skill-auditor` (criada); `AGENTS.md` (incluída na lista de skills condicionais).
- **Achados não corrigidos:** nenhum.

### 2026-12-26 — Configuração final de acionamento das skills

- **Gatilho:** auditoria da configuração/acionamento das skills e aplicação da estratégia híbrida recomendada.
- **Referência:** ajuste de configuração das skills (AGENTS.md, descrições, permissões e pipeline).
- **Skills alteradas:** as 15 tiveram descrições alinhadas ao padrão com exclusão; `pipeline-orquestrador` e `pipeline-subagente` ficaram com `opencode/autoinvoke: false` (carregamento explícito por ID); `skill-auditor` passou a validar UTF-8 sem BOM, descrição com exclusão e índice mínimo no `AGENTS.md`.
- **Achados não corrigidos:** consolidação dos arquivos globais `opencode.json`/`opencode.jsonc` e revisão do plugin Superpowers ficaram para decisão do usuário; apenas a entrada duplicada `instructions: ["AGENTS.md"]` foi removida da configuração global.

### 2027-01-01 — Descrição do Serviço movida para a seção Revisão

- **Gatilho:** mudança de layout do formulário — o campo `descricao` saiu da seção Retorno e passou para a seção 5 (Revisão), acima da pré-visualização do e-mail, em todos os Tipos de Ordem; nos tipos sem campos próprios de retorno a seção Retorno mostra um aviso apontando para a Revisão.
- **Referência:** alteração do campo Descrição do Serviço (e-mail, histórico e registros salvos não mudam).
- **Skills alteradas:** `ui-text-guide` (label da Descrição do Serviço, container `#revisao-campos`, aviso `#retorno-info`); `retorno-fields-guide` (`REVISAO_FIELD_NAMES`, `getRetornoFieldGroups()`, panorama dos tipos); `order-types-guide` (Cenários A e B — a descrição vai para a Revisão e precisa existir no array do tipo); `docs/historico-google-sheets.md` (coluna Retorno = texto da pré-visualização do e-mail).
- **Achados não corrigidos:** nenhum; `email-composition-guide` e `AGENTS.md` não tinham trecho incorreto.
