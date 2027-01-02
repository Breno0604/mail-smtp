import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { closeSidebar, openSidebar, renderSidebar, initSidebarFilter } from '../scripts/sidebar.js';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state } from '../scripts/state.js';
import { saveDraft, getAllRecords, deleteRecord, getRecord } from '../scripts/db.js';
import * as dbModule from '../scripts/db.js';
import { saveState, debouncedSave, cancelDebouncedSave } from '../scripts/persistence.js';
import { applyRecord } from '../scripts/restore.js';

// Mock restore to prevent heavy side effects
vi.mock('../scripts/restore.js', () => ({
  applyRecord: vi.fn(),
}));

// Mock reset to track calls
const mockResetForm = vi.fn();
vi.mock('../scripts/reset.js', () => ({
  resetForm: (...args) => mockResetForm(...args),
}));

// Helper para aguardar microtasks assíncronas (promises pendentes)
const flushPromises = () => new Promise(r => setTimeout(r, 0));

describe('sidebar', () => {
  async function clearDB() {
    const records = await getAllRecords();
    for (const r of records) {
      await deleteRecord(r.uuid);
    }
  }

  beforeEach(async () => {
    createTestDOM();
    state.currentUUID = '';
    state.iniciaisValido = false;
    mockResetForm.mockClear();
    await clearDB();
  });

  describe('closeSidebar', () => {
    const markOpen = () => {
      document.body.classList.add('sidebar-open');
      document.getElementById('hamburger').setAttribute('aria-expanded', 'true');
      const sidebar = document.getElementById('sidebar');
      sidebar.setAttribute('aria-hidden', 'false');
      sidebar.removeAttribute('inert');
    };

    const expectClosed = () => {
      expect(document.body.classList.contains('sidebar-open')).toBe(false);
      expect(document.getElementById('hamburger').getAttribute('aria-expanded')).toBe('false');
      const sidebar = document.getElementById('sidebar');
      expect(sidebar.getAttribute('aria-hidden')).toBe('true');
      expect(sidebar.hasAttribute('inert') || sidebar.inert === true).toBe(true);
    };

    it('closes sidebar and reflects accessible state', () => {
      markOpen();
      closeSidebar();
      expectClosed();
    });

    it('closes open sidebar on Escape', () => {
      markOpen();
      document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expectClosed();
    });
  });

  describe('openSidebar', () => {
    it('reabre mantendo o filtro digitado aplicado à lista', async () => {
      const now = new Date().toISOString();
      await saveDraft({
        uuid: 'filtro-a',
        status: 'draft',
        iniciais: { uc: '11111', os: '22222' },
        updatedAt: now,
        createdAt: now,
        equipamentos: [],
        attachments: [],
      });
      await saveDraft({
        uuid: 'filtro-b',
        status: 'draft',
        iniciais: { uc: '99999', os: '88888' },
        updatedAt: now,
        createdAt: now,
        equipamentos: [],
        attachments: [],
      });

      DOM.sidebarFilter.value = '11111';
      await openSidebar();

      expect(document.body.classList.contains('sidebar-open')).toBe(true);
      expect(DOM.sidebarList.textContent).toContain('11111');
      expect(DOM.sidebarList.textContent).not.toContain('99999');
    });
  });

  describe('renderSidebar', () => {
    it('should show empty message when no records', async () => {
      await renderSidebar();
      const list = DOM.sidebarList;
      expect(list.innerHTML).toContain('Nenhum registro encontrado');
    });

    it('should render records when they exist', async () => {
      await saveDraft({
        uuid: 'test-1',
        status: 'draft',
        iniciais: { uc: '12345', os: '67890' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      await renderSidebar();
      const list = DOM.sidebarList;
      expect(list.innerHTML).toContain('12345');
      expect(list.innerHTML).toContain('67890');
    });

    it('should show sent status for sent records', async () => {
      await saveDraft({
        uuid: 'test-sent',
        status: 'sent',
        iniciais: { uc: '111', os: '222' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
        sentData: { to: ['a@b.com'], subject: 'test', sentAt: new Date().toISOString() },
      });

      await renderSidebar();
      const list = DOM.sidebarList;
      expect(list.innerHTML).toContain('Enviado');
    });

    it('should show draft status for draft records', async () => {
      await saveDraft({
        uuid: 'test-draft',
        status: 'draft',
        iniciais: { uc: '333', os: '444' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      await renderSidebar();
      const list = DOM.sidebarList;
      expect(list.innerHTML).toContain('Rascunho');
    });

    it('should show changed status for changed records', async () => {
      await saveDraft({
        uuid: 'test-changed',
        status: 'changed',
        iniciais: { uc: '555', os: '666' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      await renderSidebar();
      const list = DOM.sidebarList;
      expect(list.innerHTML).toContain('Alterado');
    });

    it('should filter by UC term', async () => {
      await saveDraft({
        uuid: 'uc-match',
        status: 'draft',
        iniciais: { uc: '99999', os: '111' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });
      await saveDraft({
        uuid: 'uc-nomatch',
        status: 'draft',
        iniciais: { uc: '00000', os: '222' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      await renderSidebar('99999');
      const list = DOM.sidebarList;
      expect(list.innerHTML).toContain('99999');
      expect(list.innerHTML).not.toContain('00000');
    });

    it('should filter by OS term', async () => {
      await saveDraft({
        uuid: 'os-match',
        status: 'draft',
        iniciais: { uc: '111', os: '55555' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });
      await saveDraft({
        uuid: 'os-nomatch',
        status: 'draft',
        iniciais: { uc: '222', os: '66666' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      await renderSidebar('55555');
      const list = DOM.sidebarList;
      expect(list.innerHTML).toContain('55555');
      expect(list.innerHTML).not.toContain('66666');
    });

    it('should show "Nenhum registro encontrado" when filter matches nothing', async () => {
      await saveDraft({
        uuid: 'test',
        status: 'draft',
        iniciais: { uc: '123', os: '456' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      await renderSidebar('NONEXISTENT');
      const list = DOM.sidebarList;
      expect(list.innerHTML).toContain('Nenhum registro encontrado');
    });

    it('should render the filter term as literal text, not HTML (no XSS)', async () => {
      await saveDraft({
        uuid: 'xss-filter',
        status: 'draft',
        iniciais: { uc: '123', os: '456' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      const payload = '<img src=x onerror=alert(1)>';
      await renderSidebar(payload);
      const list = DOM.sidebarList;
      const empty = list.querySelector('.sidebar-empty');
      expect(empty).toBeTruthy();
      expect(empty.textContent).toContain(payload);
      expect(list.querySelector('img')).toBeNull();
    });

    it('ordena registros com updatedAt ausente ou inválido como mais antigos', async () => {
      const base = { status: 'draft', equipamentos: [], attachments: [] };
      await saveDraft({
        ...base,
        uuid: 'a-sem-data',
        iniciais: { uc: '44444', os: '1' },
        createdAt: '2020-01-01T00:00:00.000Z',
      });
      await saveDraft({
        ...base,
        uuid: 'b-data-invalida',
        iniciais: { uc: '33333', os: '1' },
        updatedAt: 'não-é-uma-data',
        createdAt: '2020-01-01T00:00:00.000Z',
      });
      await saveDraft({
        ...base,
        uuid: 'c-antigo',
        iniciais: { uc: '22222', os: '1' },
        updatedAt: '2020-01-01T00:00:00.000Z',
        createdAt: '2020-01-01T00:00:00.000Z',
      });
      await saveDraft({
        ...base,
        uuid: 'd-recente',
        iniciais: { uc: '11111', os: '1' },
        updatedAt: '2026-01-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
      });

      await renderSidebar();

      const titles = Array.from(DOM.sidebarList.querySelectorAll('.sidebar-item-title')).map(
        el => el.textContent
      );
      expect(titles).toEqual(['11111-1', '22222-1', '44444-1', '33333-1']);
    });

    it('should show edit and delete buttons for each record', async () => {
      await saveDraft({
        uuid: 'test-btns',
        status: 'draft',
        iniciais: { uc: '123', os: '456' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      await renderSidebar();
      const list = DOM.sidebarList;
      expect(list.innerHTML).toContain('Editar');
      expect(list.innerHTML).toContain('Excluir');
    });
  });

  describe('initSidebarFilter', () => {
    it('filters records when typing in the sidebar filter', async () => {
      await saveDraft({
        uuid: 'filter-record',
        status: 'draft',
        iniciais: { uc: '12345', os: '67890' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });
      initSidebarFilter();

      DOM.sidebarFilter.value = '99999';
      DOM.sidebarFilter.dispatchEvent(new Event('input'));

      await vi.waitFor(() => {
        expect(DOM.sidebarList.textContent).toContain('Nenhum registro encontrado');
      });
    });
  });

  describe('delete record', () => {
    it('should call resetForm when deleting the currently active record', async () => {
      await saveDraft({
        uuid: 'delete-me',
        status: 'draft',
        iniciais: { uc: '12345', os: '67890' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      // Set this as the current record
      state.currentUUID = 'delete-me';
      state.iniciaisValido = true;

      await renderSidebar();

      // Find and click the delete button
      const deleteBtns = DOM.sidebarList.querySelectorAll('.sidebar-btn-delete');
      expect(deleteBtns.length).toBe(1);

      // Click delete — this triggers showConfirm which shows the modal
      // We need to click OK on the confirm modal to proceed
      const clickPromise = Promise.resolve(deleteBtns[0].click());

      // showConfirm sets onclick handlers — simulate clicking OK
      // Flush microtasks to let the click handler execute first
      await flushPromises();
      expect(DOM.confirmModalOk.textContent).toBe('Excluir');
      DOM.confirmModalOk.onclick();

      await clickPromise;
      // Flush microtasks for async operations (deleteRecord, renderSidebar)
      await flushPromises();

      // Record should be deleted from DB
      const records = await getAllRecords();
      expect(records.length).toBe(0);

      // resetForm should have been called (not just clearCurrentUUID)
      expect(mockResetForm).toHaveBeenCalled();
    });

    it('exclusão do registro aberto espera a gravação lenta e não deixa fantasma', async () => {
      await saveDraft({
        uuid: 'slow-delete',
        status: 'draft',
        iniciais: { uc: '12345', os: '67890' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });
      state.currentUUID = 'slow-delete';
      state.iniciaisValido = true;
      state.iniciais = { uc: '12345', os: '67890' };
      state.attachments = [];

      let resolveSave;
      const pendingSave = new Promise(resolve => {
        resolveSave = resolve;
      });
      const spy = vi.spyOn(dbModule, 'saveRecordAtomic').mockImplementationOnce(() => pendingSave);
      const savePromise = saveState();
      await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1));

      await renderSidebar();
      const deleteBtn = DOM.sidebarList.querySelector('.sidebar-btn-delete');
      expect(deleteBtn).toBeTruthy();
      deleteBtn.click();
      await flushPromises();
      DOM.confirmModalOk.onclick();
      await flushPromises();

      // A exclusão está na fila atrás do save lento: o registro ainda existe.
      expect((await getAllRecords()).length).toBe(1);

      resolveSave(undefined);
      await savePromise;

      await vi.waitFor(async () => {
        expect((await getAllRecords()).length).toBe(0);
      });
      expect(mockResetForm).toHaveBeenCalled();
      expect(await getRecord('slow-delete')).toBeNull();
      expect(await getRecord('')).toBeNull();
      spy.mockRestore();
    });

    it('should NOT call resetForm when deleting a different record', async () => {
      await saveDraft({
        uuid: 'keep-me',
        status: 'draft',
        iniciais: { uc: '111', os: '222' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });
      await saveDraft({
        uuid: 'delete-other',
        status: 'draft',
        iniciais: { uc: '333', os: '444' },
        updatedAt: new Date(Date.now() - 10000).toISOString(), // older
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      // Set current to 'keep-me'
      state.currentUUID = 'keep-me';
      state.iniciaisValido = true;

      await renderSidebar();

      // Find the delete button for 'delete-other' by looking at sidebar items
      const items = DOM.sidebarList.querySelectorAll('.sidebar-item');
      let deleteBtnForOther = null;
      items.forEach(item => {
        const title = item.querySelector('.sidebar-item-title');
        if (title && title.textContent.includes('333')) {
          deleteBtnForOther = item.querySelector('.sidebar-btn-delete');
        }
      });
      expect(deleteBtnForOther).toBeTruthy();

      // Click delete on the other record
      deleteBtnForOther.click();
      await flushPromises();
      DOM.confirmModalOk.onclick();
      await flushPromises();

      // resetForm should NOT have been called since we deleted a different record
      expect(mockResetForm).not.toHaveBeenCalled();

      // Current record should still be active
      expect(state.currentUUID).toBe('keep-me');
    });
  });

  describe('P9 — abrir registro com falha de restauração', () => {
    it('mostra toast em vez de rejeição não tratada', async () => {
      await saveDraft({
        uuid: 'falha-ao-abrir',
        status: 'draft',
        iniciais: { uc: '777', os: '888' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });
      applyRecord.mockRejectedValueOnce(new Error('boom'));

      await renderSidebar();
      DOM.sidebarList.querySelector('.sidebar-btn-edit').click();

      await vi.waitFor(() => {
        expect(DOM.toast.textContent).toContain('Não foi possível carregar o registro');
      });
    });
  });

  describe('#2 — save pendente falhando aborta ações da sidebar', () => {
    beforeEach(() => {
      applyRecord.mockClear();
    });

    afterEach(() => {
      cancelDebouncedSave();
      localStorage.clear();
      vi.restoreAllMocks();
    });

    it('aborta a troca de registro (editar) quando o save pendente falha', async () => {
      await saveDraft({
        uuid: 'alvo-edit',
        status: 'draft',
        iniciais: { uc: '22222', os: '33333' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });
      state.currentUUID = 'registro-aberto';
      state._lastSeenUpdatedAt = null;
      state._createdAt = null;
      state.iniciaisValido = true;
      state.iniciais = { uc: '11111', os: '22222' };
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(dbModule, 'saveRecordAtomic').mockRejectedValue(new Error('boom'));

      debouncedSave();
      expect(localStorage.getItem('pendingDraft')).toBeTruthy();

      await renderSidebar();
      DOM.sidebarList.querySelector('.sidebar-btn-edit').click();
      await vi.waitFor(() => expect(DOM.toast.textContent).toContain('Não foi possível salvar'));

      expect(applyRecord).not.toHaveBeenCalled();
      expect(state.currentUUID).toBe('registro-aberto');
      expect(DOM.toast.textContent).not.toContain('Não foi possível carregar o registro');
      expect(localStorage.getItem('pendingDraft')).toBeTruthy();
      errorSpy.mockRestore();
    });

    it('aborta a exclusão do registro aberto quando o save pendente falha', async () => {
      const updatedAt = new Date().toISOString();
      await saveDraft({
        uuid: 'delete-open',
        status: 'draft',
        createdAt: updatedAt,
        updatedAt,
        iniciais: { uc: '12345', os: '67890' },
        retorno: {},
        equipamentos: [],
        attachments: [],
      });
      state.currentUUID = 'delete-open';
      state._lastSeenUpdatedAt = updatedAt;
      state._createdAt = updatedAt;
      state.iniciaisValido = true;
      state.iniciais = { uc: '12345', os: '67890' };
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(dbModule, 'saveRecordAtomic').mockRejectedValue(new Error('boom'));

      debouncedSave();
      expect(localStorage.getItem('pendingDraft')).toBeTruthy();

      await renderSidebar();
      DOM.sidebarList.querySelector('.sidebar-btn-delete').click();
      await flushPromises();
      DOM.confirmModalOk.onclick();
      await vi.waitFor(() => expect(DOM.toast.textContent).toContain('Não foi possível salvar'));
      await flushPromises();

      expect(await getRecord('delete-open')).toBeTruthy();
      expect(mockResetForm).not.toHaveBeenCalled();
      expect(state.currentUUID).toBe('delete-open');
      expect(localStorage.getItem('pendingDraft')).toBeTruthy();
      errorSpy.mockRestore();
    });
  });
});
