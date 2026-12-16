// scripts/pending-draft.js
// Rascunho síncrono em localStorage: cobre a janela entre a última edição
// e o save debounced (1s) se a aba fechar nesse intervalo.

const PENDING_DRAFT_KEY = 'pendingDraft';

export function savePendingDraft(draft) {
  try {
    localStorage.setItem(PENDING_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // localStorage indisponível/cheio não pode quebrar a edição.
  }
}

export function readPendingDraft() {
  try {
    const raw = localStorage.getItem(PENDING_DRAFT_KEY);
    if (!raw) return null;
    const draft = JSON.parse(raw);
    if (!draft || typeof draft !== 'object' || typeof draft.uuid !== 'string') return null;
    return draft;
  } catch {
    return null;
  }
}

export function clearPendingDraft(uuid, upTo) {
  try {
    const draft = readPendingDraft();
    if (!draft) return;
    if (uuid != null && draft.uuid !== uuid) return;
    if (typeof upTo === 'number' && !(Number(draft.savedAt) <= upTo)) return;
    localStorage.removeItem(PENDING_DRAFT_KEY);
  } catch {
    // Limpeza é best-effort.
  }
}
