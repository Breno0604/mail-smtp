// Seletor de data em modal: o campo continua type="date" (contrato ISO),
// mas a edição acontece somente aqui, sem abrir o seletor nativo.

import { registerOverlayCloser } from './ui.js';

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const WEEKDAY_LABELS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

const SCROLL_LOCK_CLASS = 'date-picker-open';

let overlay = null;
let titleEl = null;
let monthEl = null;
let gridEl = null;
let saveBtn = null;

let activePromise = null;
let resolveActive = null;
let viewYear = 0;
let viewMonth = 0;
let selectedIso = null;
let previouslyFocused = null;
let unregisterCloser = null;

function formatIsoDate(year, month, day) {
  const mm = String(month + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${String(year).padStart(4, '0')}-${mm}-${dd}`;
}

// Constrói em horário local (nunca `new Date('YYYY-MM-DD')`, que é UTC).
function parseIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setFullYear(year);
  const valid =
    date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  return valid ? date : null;
}

function restoreFocus() {
  const target = previouslyFocused;
  previouslyFocused = null;
  if (target && target.isConnected && typeof target.focus === 'function') target.focus();
}

function unregisterOverlay() {
  if (!unregisterCloser) return;
  const unregister = unregisterCloser;
  unregisterCloser = null;
  unregister();
}

// Idempotente: fechamento normal e closeAllOverlays() (sessão expirada)
// passam por aqui; o segundo acionamento só garante o scroll-lock removido.
function settle(result) {
  document.documentElement?.classList.remove(SCROLL_LOCK_CLASS);
  document.body?.classList.remove(SCROLL_LOCK_CLASS);
  if (!resolveActive) return;
  const resolve = resolveActive;
  resolveActive = null;
  activePromise = null;
  unregisterOverlay();
  document.removeEventListener('keydown', onKeyDown);
  if (overlay) overlay.classList.add('hidden');
  restoreFocus();
  resolve(result);
}

function focusableInModal() {
  if (!overlay) return [];
  return Array.from(overlay.querySelectorAll('button')).filter(
    el => !el.disabled && el.tabIndex !== -1
  );
}

function onKeyDown(event) {
  if (event.key === 'Escape') {
    settle(null);
    return;
  }
  if (event.key !== 'Tab' || !overlay || overlay.classList.contains('hidden')) return;

  const focusables = focusableInModal();
  if (focusables.length === 0) {
    event.preventDefault();
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const current = document.activeElement;

  if (event.shiftKey) {
    if (current === first || !overlay.contains(current)) {
      event.preventDefault();
      last.focus();
    }
  } else if (current === last || !overlay.contains(current)) {
    event.preventDefault();
    first.focus();
  }
}

function updateSelection() {
  gridEl.querySelectorAll('[data-date]').forEach(btn => {
    const selected = btn.dataset.date === selectedIso;
    btn.classList.toggle('selected', selected);
    btn.setAttribute('aria-pressed', String(selected));
    btn.setAttribute('aria-selected', String(selected));
  });
}

function renderCalendar() {
  monthEl.textContent = `${MONTH_NAMES[viewMonth]} de ${viewYear}`;
  gridEl.innerHTML = '';

  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  for (let i = 0; i < firstWeekday; i++) {
    const empty = document.createElement('span');
    empty.className = 'date-picker-day is-empty';
    empty.setAttribute('aria-hidden', 'true');
    gridEl.appendChild(empty);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const iso = formatIsoDate(viewYear, viewMonth, day);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'date-picker-day';
    btn.dataset.date = iso;
    btn.textContent = day;
    const labelDay = String(day).padStart(2, '0');
    const labelMonth = String(viewMonth + 1).padStart(2, '0');
    btn.setAttribute('aria-label', `${labelDay}/${labelMonth}/${viewYear}`);
    btn.setAttribute('aria-pressed', 'false');
    btn.setAttribute('aria-selected', 'false');
    gridEl.appendChild(btn);
  }

  updateSelection();
}

function navigate(delta) {
  const target = new Date(viewYear, viewMonth + delta, 1);
  viewYear = target.getFullYear();
  viewMonth = target.getMonth();

  if (selectedIso) {
    const selected = parseIsoDate(selectedIso);
    if (!selected || selected.getFullYear() !== viewYear || selected.getMonth() !== viewMonth) {
      selectedIso = null;
    }
  }
  renderCalendar();
}

function onOverlayClick(event) {
  if (!activePromise) return;
  if (event.target === overlay) {
    settle(null);
    return;
  }

  const actionBtn = event.target.closest?.('[data-action]');
  if (actionBtn) {
    const action = actionBtn.dataset.action;
    if (action === 'prev') navigate(-1);
    else if (action === 'next') navigate(1);
    else if (action === 'cancel') settle(null);
    else if (action === 'save') settle(selectedIso);
    return;
  }

  const dayBtn = event.target.closest?.('[data-date]');
  if (dayBtn && !dayBtn.disabled) {
    selectedIso = dayBtn.dataset.date;
    updateSelection();
  }
}

function ensureUI() {
  if (overlay && overlay.isConnected) return;
  // Overlay anterior saiu do DOM (ex.: troca de tela/teste): a chamada
  // pendente dele não pode mais ser concluída pelos botões antigos.
  settle(null);

  overlay = document.createElement('div');
  overlay.id = 'date-picker';
  overlay.className = 'modal-overlay hidden';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'date-picker-title');
  overlay.innerHTML = `
    <div class="modal">
      <h2 id="date-picker-title" class="modal-title"></h2>
      <div class="date-picker-nav">
        <button type="button" class="date-picker-nav-btn" data-action="prev" aria-label="Mês anterior"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg></button>
        <span class="date-picker-month" aria-live="polite"></span>
        <button type="button" class="date-picker-nav-btn" data-action="next" aria-label="Próximo mês"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg></button>
      </div>
      <div class="date-picker-weekdays" aria-hidden="true">${WEEKDAY_LABELS.map(d => `<span>${d}</span>`).join('')}</div>
      <div class="date-picker-grid"></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-action="cancel">Cancelar</button>
        <button type="button" class="btn btn-primary" data-action="save">Salvar</button>
      </div>
    </div>`;

  titleEl = overlay.querySelector('#date-picker-title');
  monthEl = overlay.querySelector('.date-picker-month');
  gridEl = overlay.querySelector('.date-picker-grid');
  saveBtn = overlay.querySelector('[data-action="save"]');
  overlay.addEventListener('click', onOverlayClick);
  document.body.appendChild(overlay);
}

export function openDatePicker({ title = 'Data', value = '', now = new Date() } = {}) {
  if (activePromise) return activePromise;

  ensureUI();
  titleEl.textContent = title;

  const parsed = parseIsoDate(value);
  const fallback = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const initial = parsed || fallback;
  viewYear = initial.getFullYear();
  viewMonth = initial.getMonth();
  selectedIso = formatIsoDate(initial.getFullYear(), initial.getMonth(), initial.getDate());

  renderCalendar();
  overlay.classList.remove('hidden');
  document.documentElement.classList.add(SCROLL_LOCK_CLASS);
  document.body.classList.add(SCROLL_LOCK_CLASS);
  previouslyFocused = document.activeElement;
  activePromise = new Promise(resolve => {
    resolveActive = resolve;
  });
  unregisterCloser = registerOverlayCloser('date-picker', () => settle(null));
  document.addEventListener('keydown', onKeyDown);
  saveBtn.focus();
  return activePromise;
}
