import { DOM } from './dom.js';
import { state } from './state.js';
import { getAllRecords, deleteRecord, getRecord } from './db.js';
import { formatDate } from './utils.js';
import { applyRecord } from './restore.js';
import { resetForm } from './reset.js';
import { showConfirm, showToast } from './ui.js';
import { flushPendingSave, enqueuePersistence, cancelDebouncedSave } from './persistence.js';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function isVisible(el) {
  if (el.hidden) return false;
  const style = window.getComputedStyle(el);
  return style.display !== 'none' && style.visibility !== 'hidden';
}

function getSidebar() {
  return DOM.sidebar || document.getElementById('sidebar');
}

function getHamburger() {
  return DOM.hamburger || document.getElementById('hamburger');
}

export function closeSidebar() {
  document.body.classList.remove('sidebar-open');
  const sidebar = getSidebar();
  const hamburger = getHamburger();
  if (sidebar) {
    const focusInside = sidebar.contains(document.activeElement);
    sidebar.setAttribute('aria-hidden', 'true');
    sidebar.setAttribute('inert', '');
    if (focusInside && hamburger) hamburger.focus();
  }
  if (hamburger) hamburger.setAttribute('aria-expanded', 'false');
}

export async function openSidebar() {
  await renderSidebar(DOM.sidebarFilter?.value || '');
  const sidebar = getSidebar();
  const hamburger = getHamburger();
  document.body.classList.add('sidebar-open');
  if (sidebar) {
    sidebar.removeAttribute('aria-hidden');
    sidebar.removeAttribute('inert');
  }
  if (hamburger) hamburger.setAttribute('aria-expanded', 'true');
  const closeBtn = (sidebar && sidebar.querySelector('.sidebar-close')) || DOM.sidebarClose;
  if (closeBtn && typeof closeBtn.focus === 'function') closeBtn.focus();
}

document.addEventListener('keydown', e => {
  if (!document.body.classList.contains('sidebar-open')) return;

  if (e.key === 'Escape') {
    e.preventDefault();
    closeSidebar();
    return;
  }

  if (e.key !== 'Tab') return;
  const sidebar = getSidebar();
  if (!sidebar) return;
  const focusables = Array.from(sidebar.querySelectorAll(FOCUSABLE_SELECTOR)).filter(isVisible);
  if (focusables.length === 0) return;

  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement;
  if (e.shiftKey) {
    if (active === first || !sidebar.contains(active)) {
      e.preventDefault();
      last.focus();
    }
  } else if (active === last || !sidebar.contains(active)) {
    e.preventDefault();
    first.focus();
  }
});

function getRecordSummary(record) {
  const uc = record.iniciais?.uc || '';
  const os = record.iniciais?.os || '';
  const tipoOrdem = record.tipoOrdem || '';
  if (uc && os && tipoOrdem) return `${uc}-${os}-${tipoOrdem}`;
  if (uc && os) return `${uc}-${os}`;
  if (os) return `OS #${os}`;
  if (uc) return `UC ${uc}`;
  return '(rascunho vazio)';
}

export async function renderSidebar(filterTerm = '') {
  const list = DOM.sidebarList;
  list.innerHTML = '<div class="sidebar-empty">Carregando registros...</div>';

  let records;
  try {
    records = await getAllRecords();
  } catch (_e) {
    list.innerHTML = '<div class="sidebar-empty">Erro ao carregar registros.</div>';
    return;
  }

  list.innerHTML = '';

  if (!records || records.length === 0) {
    list.innerHTML = '<div class="sidebar-empty">Nenhum registro encontrado.</div>';
    return;
  }

  records.sort(
    (a, b) => (Date.parse(b.updatedAt || '') || 0) - (Date.parse(a.updatedAt || '') || 0)
  );

  if (filterTerm) {
    const term = filterTerm.toString().toLowerCase();
    records = records.filter(r => {
      const uc = (r.iniciais?.uc ?? '').toString().toLowerCase();
      const os = (r.iniciais?.os ?? '').toLowerCase();
      const tipoOrdem = (r.tipoOrdem ?? '').toLowerCase();
      return uc.includes(term) || os.includes(term) || tipoOrdem.includes(term);
    });
    if (records.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'sidebar-empty';
      empty.textContent = `Nenhum registro encontrado para "${filterTerm}".`;
      list.replaceChildren(empty);
      return;
    }
  }

  const statusConfig = {
    sent: { class: 'status-sent', text: 'Enviado' },
    changed: { class: 'status-changed', text: 'Alterado' },
    draft: { class: 'status-draft', text: 'Rascunho' },
  };

  records.forEach(record => {
    const item = document.createElement('div');
    item.className = 'sidebar-item';

    const header = document.createElement('div');
    header.className = 'sidebar-item-header';

    const title = document.createElement('span');
    title.className = 'sidebar-item-title';
    title.textContent = getRecordSummary(record);

    const status = document.createElement('span');
    const cfg = statusConfig[record.status] || statusConfig.draft;
    status.className = `sidebar-status ${cfg.class}`;
    status.textContent = cfg.text;

    header.appendChild(title);

    const metaRow = document.createElement('div');
    metaRow.className = 'sidebar-item-meta-row';

    const meta = document.createElement('span');
    meta.className = 'sidebar-item-meta';
    meta.textContent = formatDate(record.updatedAt);

    metaRow.appendChild(meta);
    metaRow.appendChild(status);

    const actions = document.createElement('div');
    actions.className = 'sidebar-item-actions';

    const summary = getRecordSummary(record);
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'sidebar-btn sidebar-btn-edit';
    editBtn.setAttribute('aria-label', `Editar ${summary}`);
    editBtn.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>Editar';
    editBtn.addEventListener('click', async e => {
      e.stopPropagation();
      try {
        const saved = await flushPendingSave();
        // Save pendente falhou: o erro já foi avisado; não trocar de registro.
        if (!saved) return;
        const full = await getRecord(record.uuid);
        if (!full) return;
        await loadRecord(full);
      } catch (err) {
        console.error('Erro ao carregar registro para edição:', err);
        showToast('Não foi possível carregar o registro. Tente novamente.', false);
      }
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'sidebar-btn sidebar-btn-delete';
    deleteBtn.setAttribute('aria-label', `Excluir ${summary}`);
    deleteBtn.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>Excluir';
    deleteBtn.addEventListener('click', async e => {
      e.stopPropagation();
      closeSidebar();
      const isOpenRecord = state.currentUUID === record.uuid;
      const ok = await showConfirm(
        'Excluir este registro? Esta ação não pode ser desfeita.',
        'Excluir',
        { title: 'Excluir registro', destructive: true }
      );
      if (!ok) return;
      try {
        if (isOpenRecord) {
          // Persiste edições pendentes antes de cancelar o debounce/excluir;
          // se falhar, aborta para não perder alterações do registro aberto.
          const saved = await flushPendingSave();
          if (!saved) return;
          cancelDebouncedSave();
        }
        // Exclusão na mesma fila dos saves: nunca concorre com uma gravação
        // em andamento (que poderia ressuscitar o registro excluído).
        await enqueuePersistence(async () => deleteRecord(record.uuid));
        if (state.currentUUID === record.uuid) {
          resetForm();
        }
        renderSidebar(DOM.sidebarFilter.value);
      } catch (err) {
        console.error('Erro ao excluir registro:', err);
        showToast('Não foi possível excluir o registro. Tente novamente.', false);
      }
    });

    actions.appendChild(editBtn);
    actions.appendChild(deleteBtn);

    item.appendChild(header);
    item.appendChild(metaRow);
    item.appendChild(actions);
    list.appendChild(item);
  });
}

async function loadRecord(record) {
  await applyRecord(record);
  closeSidebar();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export function initSidebarFilter() {
  let filterTimer = null;
  DOM.sidebarFilter.addEventListener('input', () => {
    clearTimeout(filterTimer);
    filterTimer = setTimeout(() => {
      filterTimer = null;
      renderSidebar(DOM.sidebarFilter.value);
    }, 150);
  });
}
