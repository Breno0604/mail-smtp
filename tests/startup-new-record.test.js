import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('../scripts/send-warmup.js', () => ({ scheduleSendWarmup: vi.fn() }));

import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state, setCurrentUUID, createDefaultEquipamentos } from '../scripts/state.js';
import { getAllRecords, deleteRecord, saveDraft, getRecord } from '../scripts/db.js';
import { renderSidebar } from '../scripts/sidebar.js';
import { saveState, cancelDebouncedSave } from '../scripts/persistence.js';
import { readPendingDraft, savePendingDraft } from '../scripts/pending-draft.js';
import '../scripts/app.js';

async function clearDB() {
  for (const record of await getAllRecords()) await deleteRecord(record.uuid);
}

describe('abertura em novo registro', () => {
  beforeEach(async () => {
    createTestDOM();
    state.iniciais = {};
    state.retorno = {};
    state.equipamentos = createDefaultEquipamentos();
    state.attachments = [];
    state.iniciaisValido = false;
    state.currentUUID = '';
    state._createdAt = null;
    localStorage.clear();
    await clearDB();
  });

  afterEach(async () => {
    cancelDebouncedSave();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await clearDB();
  });

  it('inicia vazio, limpa o vínculo antigo e mantém o histórico acessível', async () => {
    await saveDraft({
      uuid: 'registro-antigo',
      status: 'draft',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      iniciais: { uc: '99999', os: '88888', lider: 'ANDRE DE SOUSA CARVALHO' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
      attachmentCount: 0,
    });
    setCurrentUUID('registro-antigo');

    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ tecnicos: ['NOVO TECNICO'] }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    document.dispatchEvent(new Event('DOMContentLoaded'));

    expect(state.currentUUID).toBe('');
    expect(localStorage.getItem('currentUUID')).toBeNull();
    expect(document.getElementById('uc').value).toBe('');
    expect(document.getElementById('os').value).toBe('');
    expect(document.getElementById('lider').value).toBe('');

    // O popover do Setor 4 fica ligado aos eventos e começa fechado.
    expect(document.getElementById('anexos-info-popover').classList.contains('hidden')).toBe(true);
    document.getElementById('anexos-info-btn').click();
    expect(document.getElementById('anexos-info-popover').classList.contains('hidden')).toBe(false);
    document.getElementById('anexos-info-btn').click();

    await vi.waitFor(async () => {
      const records = await getAllRecords();
      expect(records.some(record => record.uuid === 'registro-antigo')).toBe(true);
    });
    await renderSidebar();
    expect(DOM.sidebarList.textContent).toContain('99999');

    await vi.waitFor(() =>
      expect(
        Array.from(document.getElementById('lider').options).some(o => o.value === 'NOVO TECNICO')
      ).toBe(true)
    );

    // Um novo preenchimento cria outro registro, sem sobrescrever o antigo.
    document.getElementById('uc').value = '11111';
    document.getElementById('os').value = '22222';
    state.iniciais.uc = '11111';
    state.iniciais.os = '22222';
    state.iniciaisValido = true;
    await saveState();
    expect(state.currentUUID).toBeTruthy();
    expect(state.currentUUID).not.toBe('registro-antigo');
    const oldRecord = await getRecord('registro-antigo');
    expect(oldRecord.iniciais.uc).toBe('99999');
  });

  it('recupera o registro do rascunho pendente ao iniciar e limpa o rascunho', async () => {
    const updatedAt = '2026-01-01T10:00:00.000Z';
    await saveDraft({
      uuid: 'rec-1',
      status: 'draft',
      createdAt: updatedAt,
      updatedAt,
      iniciais: { uc: '11111', os: '22222', lider: 'ANDRE DE SOUSA CARVALHO', 'tipo-ordem': '' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
      attachmentCount: 0,
    });
    savePendingDraft({
      uuid: 'rec-1',
      savedAt: Date.parse(updatedAt) + 60000,
      iniciais: { uc: '33333' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ tecnicos: ['NOVO TECNICO'] }),
      }))
    );

    document.dispatchEvent(new Event('DOMContentLoaded'));

    await vi.waitFor(() => {
      expect(document.getElementById('uc').value).toBe('33333');
    });
    expect(state.currentUUID).toBe('rec-1');
    await vi.waitFor(async () => {
      const saved = await getRecord('rec-1');
      expect(saved.iniciais.uc).toBe('33333');
    });
    await vi.waitFor(() => expect(readPendingDraft()).toBeNull());
  });
});
