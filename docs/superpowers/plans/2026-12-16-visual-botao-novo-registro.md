# Visual do botão "novo registro" — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deixar o botão `+` do topo direito harmônico com o cabeçalho, mantendo o ícone `+` sozinho.

**Architecture:** Mudança exclusivamente em CSS (`style.css`), na regra `.btn-new-form`. Sem mudança de HTML, comportamento ou testes existentes.

**Tech Stack:** CSS estático, Vitest (suíte existente), Husky (bump automático do `CACHE_NAME`).

**Spec:** `docs/superpowers/specs/2026-12-16-visual-botao-novo-registro-design.md`

## Global Constraints

- Tamanho 44×44 e raio 10px mantidos.
- Fundo azul sólido `#2563eb`; hover `#1d4ed8`, sem aumento de tamanho.
- Sombra `0 1px 3px rgba(37, 99, 235, 0.3)`.
- `+` via pseudo-elementos: duas barras 18px × 2.5px, pontas arredondadas, centralizadas.
- `:focus-visible` com contorno visível.
- Sem dependências novas, sem mudança de backend.

## Review Focus

- Texto `+` do HTML não pode aparecer duplicado com as barras CSS (fonte zerada no botão).
- Em telas de toque, o botão continua com área de 44×44 e clique intacto.
- O botão não pode deslocar o cabeçalho (mesmas dimensões de antes).

---

### Task 1: Redesenhar `.btn-new-form`

**Files:**

- Modify: `style.css` (regra `.btn-new-form`)

**Interfaces:**

- Consumes: classe `.btn-new-form` existente no `index.html`.
- Produces: nada consumido por outras tarefas.

- [ ] **Step 1: Atualizar `.btn-new-form` no `style.css`**

Substituir o bloco `.btn-new-form` / `.btn-new-form:hover` por:

```css
.btn-new-form {
  position: relative;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  border: none;
  background: #2563eb;
  color: #fff;
  font-size: 0;
  box-shadow: 0 1px 3px rgba(37, 99, 235, 0.3);
  cursor: pointer;
  transition:
    background-color var(--transition-fast),
    box-shadow var(--transition-fast);
}
.btn-new-form::before,
.btn-new-form::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  width: 18px;
  height: 2.5px;
  border-radius: 999px;
  background: currentColor;
  transform: translate(-50%, -50%);
}
.btn-new-form::after {
  transform: translate(-50%, -50%) rotate(90deg);
}
.btn-new-form:hover {
  background: #1d4ed8;
  box-shadow: 0 3px 8px rgba(37, 99, 235, 0.35);
}
.btn-new-form:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 2px;
}
```

- [ ] **Step 2: Rodar lint e suíte completa**

Run: `npm run lint; if ($?) { npm test }`
Expected: lint sem erros e toda a suíte passando.

- [ ] **Step 3: Atualizar o grafo**

Run: `$env:PATH = "$env:USERPROFILE\.local\bin;$env:PATH"; graphify update .`
Expected: atualização AST concluída.

- [ ] **Step 4: Commit e push**

```powershell
git add -A; if ($?) { git commit -m "feat: harmoniza visual do botão de novo registro" }
git push -u origin feat/visual-botao-novo-registro
```
