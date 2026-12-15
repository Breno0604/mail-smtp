import { DOM } from './dom.js';
import { state } from './state.js';
import { getAllRecords, deleteRecord, getRecord } from './db.js';
import { formatDate } from './utils.js';
import { applyRecord } from './restore.js';
import { resetForm } from './reset.js';
import { showConfirm, showToast } from './ui.js';
import { flushPendingSave } from './persistence.js';

export function closeSidebar() {
  document.body.classList.remove('sidebar-open');
}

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
  list.innerHTML = '';

  let records;
  try {
    records = await getAllRecords();
  } catch (_e) {
    list.innerHTML = '<div class="sidebar-empty">Erro ao carregar registros.</div>';
    return;
  }

  if (!records || records.length === 0) {
    list.innerHTML = '<div class="sidebar-empty">Nenhum registro encontrado.</div>';
    return;
  }

  records.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));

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

    const editBtn = document.createElement('button');
    editBtn.className = 'sidebar-btn sidebar-btn-edit';
    editBtn.textContent = '\u270F\uFE0F Editar';
    editBtn.addEventListener('click', async e => {
      e.stopPropagation();
      try {
        await flushPendingSave();
        const full = await getRecord(record.uuid);
        if (!full) return;
        await loadRecord(full);
      } catch (err) {
        console.error('Erro ao carregar registro para edição:', err);
        showToast('Não foi possível carregar o registro. Tente novamente.', false);
      }
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'sidebar-btn sidebar-btn-delete';
    deleteBtn.textContent = '\uD83D\uDDD1\uFE0F Excluir';
    deleteBtn.addEventListener('click', async e => {
      e.stopPropagation();
      closeSidebar();
      const ok = await showConfirm(
        'Excluir este registro? Esta ação não pode ser desfeita.',
        'Excluir'
      );
      if (!ok) return;
      try {
        await deleteRecord(record.uuid);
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
  DOM.sidebarFilter.addEventListener('input', () => {
    renderSidebar(DOM.sidebarFilter.value);
  });
}
