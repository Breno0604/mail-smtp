import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('../scripts/send-warmup.js', () => ({ scheduleSendWarmup: vi.fn() }));

import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state } from '../scripts/state.js';
import { saveDraft, getAllRecords, deleteRecord } from '../scripts/db.js';
import * as dbModule from '../scripts/db.js';
import { cancelDebouncedSave } from '../scripts/persistence.js';
import '../scripts/app.js';

const DAY = 24 * 60 * 60 * 1000;

function expiredRecord(uuid) {
  const past = new Date(Date.now() - 200 * DAY).toISOString();
  return {
    uuid,
    status: 'sent',
    createdAt: past,
    updatedAt: past,
    sentData: { sentAt: past },
    iniciais: { uc: '1', os: '2' },
    retorno: {},
  };
}

async function clearDB() {
  for (const record of await getAllRecords()) await deleteRecord(record.uuid);
}

describe('limpeza de 90 dias após login', () => {
  beforeEach(async () => {
    createTestDOM();
    localStorage.clear();
    state.currentUUID = '';
    state.iniciais = {};
    state.retorno = {};
    state.iniciaisValido = false;
    await clearDB();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, options = {}) => {
        if (url === '/api/auth' && options.method === 'POST') {
          return { ok: true, status: 200, json: async () => ({ tecnico: 'Ana Souza' }) };
        }
        if (url === '/api/tecnicos') {
          return { ok: true, json: async () => ({ tecnicos: ['Ana Souza'] }) };
        }
        return { ok: true, json: async () => ({}) };
      })
    );
  });

  afterEach(async () => {
    cancelDebouncedSave();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await clearDB();
  });

  it('não oferece na tela de login e oferece uma única vez após o login', async () => {
    await saveDraft(expiredRecord('antigo-login-sucesso'));
    const expiredSpy = vi.spyOn(dbModule, 'getExpiredSentRecords');

    document.dispatchEvent(new Event('DOMContentLoaded'));
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(DOM.loginScreen.hidden).toBe(false);
    expect(DOM.confirmModal.classList.contains('hidden')).toBe(true);
    expect(expiredSpy).not.toHaveBeenCalled();

    DOM.loginMatricula.value = '123456';
    DOM.loginSubmit.click();

    await vi.waitFor(() => expect(DOM.confirmModal.classList.contains('hidden')).toBe(false));
    expect(DOM.confirmModalText.textContent).toContain('1 envio(s) com mais de 90 dias');
    expect(expiredSpy).toHaveBeenCalledTimes(1);

    // Recusou a limpeza: o modal fecha e a oferta não volta sozinha.
    DOM.confirmModalCancel.click();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(DOM.confirmModal.classList.contains('hidden')).toBe(true);
    expect(expiredSpy).toHaveBeenCalledTimes(1);
  });
});
