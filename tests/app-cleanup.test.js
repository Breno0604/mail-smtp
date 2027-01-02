// tests/app-cleanup.test.js
// P10 — limpeza de enviados antigos só com confirmação do usuário.

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDOM } from './helpers/dom-fixture.js';
import { state, setCurrentUUID } from '../scripts/state.js';
import { saveDraft, getAllRecords, deleteRecord } from '../scripts/db.js';
import * as dbModule from '../scripts/db.js';
import { offerCleanupOldRecords } from '../scripts/app.js';
import { showConfirm } from '../scripts/ui.js';
import { DOM } from '../scripts/dom.js';
import { AUTH_TECNICO_KEY } from '../scripts/auth.js';
import { cancelDebouncedSave } from '../scripts/persistence.js';

vi.mock('../scripts/ui.js', async () => {
  const actual = await vi.importActual('../scripts/ui.js');
  return { ...actual, showConfirm: vi.fn() };
});

vi.mock('../scripts/send-warmup.js', () => ({ scheduleSendWarmup: vi.fn() }));

const DAY = 24 * 60 * 60 * 1000;

function expiredRecord(uuid) {
  return {
    uuid,
    status: 'sent',
    createdAt: new Date(Date.now() - 200 * DAY).toISOString(),
    updatedAt: new Date(Date.now() - 200 * DAY).toISOString(),
    sentData: { sentAt: new Date(Date.now() - 200 * DAY).toISOString() },
    iniciais: { uc: '1', os: '2' },
    retorno: {},
  };
}

async function clearDB() {
  for (const r of await getAllRecords()) await deleteRecord(r.uuid);
}

// Sessão em cache + app aberto: condição para qualquer ação destrutiva.
function authenticate() {
  localStorage.setItem(AUTH_TECNICO_KEY, 'Ana');
  DOM.appContainer.hidden = false;
  DOM.loginScreen.hidden = true;
}

describe('offerCleanupOldRecords', () => {
  beforeEach(async () => {
    createTestDOM();
    state.currentUUID = '';
    localStorage.clear();
    authenticate();
    await clearDB();
    showConfirm.mockReset();
  });

  afterEach(clearDB);

  it('remove os enviados antigos após confirmação, preservando o registro aberto', async () => {
    await saveDraft(expiredRecord('antigo-1'));
    await saveDraft(expiredRecord('antigo-2'));
    await saveDraft(expiredRecord('aberto'));
    setCurrentUUID('aberto');
    showConfirm.mockResolvedValue(true);

    await offerCleanupOldRecords();

    expect(showConfirm).toHaveBeenCalledWith(
      'Existem 2 envio(s) com mais de 90 dias. Remover para liberar espaço?',
      'Remover',
      { title: 'Remover envios antigos', destructive: true }
    );
    const remaining = (await getAllRecords()).map(r => r.uuid);
    expect(remaining).toContain('aberto');
    expect(remaining).not.toContain('antigo-1');
    expect(remaining).not.toContain('antigo-2');
  });

  it('não remove nada quando o usuário recusa', async () => {
    await saveDraft(expiredRecord('antigo-1'));
    showConfirm.mockResolvedValue(false);

    await offerCleanupOldRecords();

    expect((await getAllRecords()).map(r => r.uuid)).toEqual(['antigo-1']);
  });

  it('nem pergunta quando não há registros expirados', async () => {
    await offerCleanupOldRecords();

    expect(showConfirm).not.toHaveBeenCalled();
  });

  it('nem pergunta sem sessão em cache', async () => {
    await saveDraft(expiredRecord('antigo-1'));
    localStorage.removeItem(AUTH_TECNICO_KEY);

    await offerCleanupOldRecords();

    expect(showConfirm).not.toHaveBeenCalled();
    expect((await getAllRecords()).map(r => r.uuid)).toEqual(['antigo-1']);
  });
});

describe('corrida com a expiração da sessão', () => {
  beforeEach(async () => {
    createTestDOM();
    state.currentUUID = '';
    localStorage.clear();
    authenticate();
    await clearDB();
    showConfirm.mockReset();
  });

  afterEach(clearDB);

  it('não abre o modal se a sessão expirar durante a leitura dos registros', async () => {
    await saveDraft(expiredRecord('antigo-corrida'));
    let resolveExpired;
    const spy = vi.spyOn(dbModule, 'getExpiredSentRecords').mockReturnValueOnce(
      new Promise(resolve => {
        resolveExpired = resolve;
      })
    );

    const pending = offerCleanupOldRecords();
    // Sessão cai enquanto o IndexedDB responde (tela de login no lugar do app).
    localStorage.removeItem(AUTH_TECNICO_KEY);
    DOM.appContainer.hidden = true;
    DOM.loginScreen.hidden = false;
    resolveExpired([expiredRecord('antigo-corrida')]);
    await pending;

    expect(showConfirm).not.toHaveBeenCalled();
    expect((await getAllRecords()).map(r => r.uuid)).toEqual(['antigo-corrida']);
    spy.mockRestore();
  });

  it('não apaga registros se a sessão expirar antes da confirmação ser aceita', async () => {
    await saveDraft(expiredRecord('antigo-confirmado'));
    showConfirm.mockImplementation(async () => {
      // A sessão cai enquanto o modal de confirmação está aberto.
      localStorage.removeItem(AUTH_TECNICO_KEY);
      DOM.appContainer.hidden = true;
      DOM.loginScreen.hidden = false;
      return true;
    });

    await offerCleanupOldRecords();

    expect(showConfirm).toHaveBeenCalledTimes(1);
    expect((await getAllRecords()).map(r => r.uuid)).toEqual(['antigo-confirmado']);
  });
});

describe('limpeza de 90 dias só depois de autenticado', () => {
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));

  beforeEach(async () => {
    createTestDOM();
    state.currentUUID = '';
    state.iniciaisValido = false;
    localStorage.clear();
    showConfirm.mockReset();
    await clearDB();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({ tecnicos: ['Ana'] }) }))
    );
  });

  afterEach(async () => {
    cancelDebouncedSave();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await clearDB();
  });

  it('na tela de login não pergunta nem abre o modal destrutivo', async () => {
    await saveDraft(expiredRecord('antigo-login'));
    const expiredSpy = vi.spyOn(dbModule, 'getExpiredSentRecords');

    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flush();
    await flush();

    expect(DOM.loginScreen.hidden).toBe(false);
    expect(expiredSpy).not.toHaveBeenCalled();
    expect(showConfirm).not.toHaveBeenCalled();
    expect(DOM.confirmModal.classList.contains('hidden')).toBe(true);
  });

  it('com técnico em cache no startup oferece a limpeza', async () => {
    localStorage.setItem(AUTH_TECNICO_KEY, 'Ana');
    await saveDraft(expiredRecord('antigo-cache'));
    showConfirm.mockResolvedValue(false);

    document.dispatchEvent(new Event('DOMContentLoaded'));

    await vi.waitFor(() => expect(showConfirm).toHaveBeenCalledTimes(1));
    expect(showConfirm.mock.calls[0][0]).toContain('1 envio(s) com mais de 90 dias');
  });
});
