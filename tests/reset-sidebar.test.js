import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state, createDefaultEquipamentos } from '../scripts/state.js';
import { saveDraft, getAllRecords, deleteRecord } from '../scripts/db.js';
import { renderSidebar } from '../scripts/sidebar.js';
import { cancelDebouncedSave } from '../scripts/persistence.js';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

async function clearDB() {
  for (const record of await getAllRecords()) await deleteRecord(record.uuid);
}

describe('excluir o registro aberto pela sidebar', () => {
  beforeEach(async () => {
    createTestDOM();
    state.currentUUID = '';
    state.iniciais = {};
    state.iniciaisValido = false;
    localStorage.clear();
    await clearDB();
  });

  afterEach(async () => {
    cancelDebouncedSave();
    await clearDB();
  });

  it('limpa o formulário e remove is-filled dos selects de equipamentos', async () => {
    const now = new Date().toISOString();
    await saveDraft({
      uuid: 'registro-aberto',
      status: 'draft',
      createdAt: now,
      updatedAt: now,
      iniciais: { uc: '12345', os: '67890' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
      attachmentCount: 0,
    });
    state.currentUUID = 'registro-aberto';
    state.iniciaisValido = true;
    DOM.instaladoEquip.value = 'SIM';
    DOM.instaladoEquip.classList.add('is-filled');
    DOM.retiradoEquip.value = 'NAO';
    DOM.retiradoEquip.classList.add('is-filled');

    await renderSidebar();
    DOM.sidebarList.querySelector('.sidebar-btn-delete').click();
    await flush();
    DOM.confirmModalOk.click();

    await vi.waitFor(async () => expect(await getAllRecords()).toHaveLength(0));
    await flush();

    expect(DOM.instaladoEquip.value).toBe('');
    expect(DOM.instaladoEquip.classList.contains('is-filled')).toBe(false);
    expect(DOM.retiradoEquip.value).toBe('');
    expect(DOM.retiradoEquip.classList.contains('is-filled')).toBe(false);
    expect(state.currentUUID).toBe('');
  });
});
