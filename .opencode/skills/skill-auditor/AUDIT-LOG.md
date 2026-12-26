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
