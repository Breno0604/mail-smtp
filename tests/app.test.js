import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state, setCurrentUUID, createDefaultEquipamentos } from '../scripts/state.js';
import { getAllRecords, deleteRecord, saveDraft } from '../scripts/db.js';
import * as dbModule from '../scripts/db.js';
import { checkInitialPersistence, restoreLastRecord } from '../scripts/app.js';
import { renderIniciais } from '../scripts/iniciais.js';
import { scheduleSendWarmup } from '../scripts/send-warmup.js';

vi.mock('../scripts/send-warmup.js', () => ({
  scheduleSendWarmup: vi.fn(),
}));

describe('checkInitialPersistence', () => {
  beforeEach(() => {
    createTestDOM();

    state.iniciais = { uc: '', os: '' };
    state.iniciaisValido = false;
    state.currentUUID = '';
    state._createdAt = null;

    localStorage.clear();
  });

  afterEach(async () => {
    const all = await getAllRecords();
    for (const r of all) {
      await deleteRecord(r.uuid);
    }
  });

  it('should set iniciaisValido and save when both UC and OS are filled', async () => {
    // checkInitialPersistence checks state.iniciais.uc/os BEFORE calling saveState
    // Then saveState -> collectIniciais reads from DOM, so both must match
    renderIniciais();
    document.getElementById('uc').value = '12345';
    document.getElementById('os').value = '67890';

    state.iniciais.uc = '12345';
    state.iniciais.os = '67890';
    state.iniciaisValido = false;

    await checkInitialPersistence();

    expect(state.iniciaisValido).toBe(true);
    // saveState should have been called — a record should exist
    expect(state.currentUUID).toBeTruthy();
    const records = await getAllRecords();
    expect(records.length).toBeGreaterThanOrEqual(1);
  });

  it('should NOT activate when UC is filled but OS is empty', async () => {
    state.iniciais.uc = '12345';
    state.iniciais.os = '';
    state.iniciaisValido = false;

    await checkInitialPersistence();

    expect(state.iniciaisValido).toBe(false);
    expect(state.currentUUID).toBe('');
  });

  it('should NOT activate when OS is filled but UC is empty', async () => {
    state.iniciais.uc = '';
    state.iniciais.os = '67890';
    state.iniciaisValido = false;

    await checkInitialPersistence();

    expect(state.iniciaisValido).toBe(false);
    expect(state.currentUUID).toBe('');
  });

  it('should NOT activate when iniciaisValido is already true', async () => {
    state.iniciais.uc = '12345';
    state.iniciais.os = '67890';
    state.iniciaisValido = true; // already valid
    state.currentUUID = 'existing-uuid';

    await checkInitialPersistence();

    // Should not change anything
    expect(state.iniciaisValido).toBe(true);
    expect(state.currentUUID).toBe('existing-uuid');
  });

  it('should NOT activate when both UC and OS are empty', async () => {
    state.iniciais.uc = '';
    state.iniciais.os = '';
    state.iniciaisValido = false;

    await checkInitialPersistence();

    expect(state.iniciaisValido).toBe(false);
    expect(state.currentUUID).toBe('');
  });
});

describe('P6 — reabrir o último registro', () => {
  beforeEach(() => {
    createTestDOM();
    state.iniciais = {};
    state.retorno = {};
    state.equipamentos = createDefaultEquipamentos();
    state.attachments = [];
    state.iniciaisValido = false;
    state.currentUUID = '';
    localStorage.clear();
  });

  afterEach(async () => {
    const all = await getAllRecords();
    for (const r of all) {
      await deleteRecord(r.uuid);
    }
  });

  it('restaura o registro correspondente ao UUID salvo', async () => {
    await saveDraft({
      uuid: 'retomar-1',
      status: 'draft',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      iniciais: { uc: '99999', os: '88888', coordenadas: '-3.1000, -38.4000' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
      attachmentCount: 0,
    });
    setCurrentUUID('retomar-1');

    await restoreLastRecord();

    expect(state.iniciais.uc).toBe('99999');
    expect(document.getElementById('uc').value).toBe('99999');
    expect(document.getElementById('coordenadas').value).toBe('-3.1000, -38.4000');
  });

  it('limpa o UUID quando o registro não existe mais', async () => {
    setCurrentUUID('registro-apagado');

    await restoreLastRecord();

    expect(state.currentUUID).toBe('');
    expect(localStorage.getItem('currentUUID')).toBeFalsy();
  });

  it('erro transitório ao ler o registro mantém o UUID no localStorage', async () => {
    setCurrentUUID('manter-vinculo');
    const spy = vi.spyOn(dbModule, 'getRecord').mockRejectedValue(new Error('falha transitória'));

    await restoreLastRecord();

    expect(state.currentUUID).toBe('');
    expect(localStorage.getItem('currentUUID')).toBe('manter-vinculo');
    spy.mockRestore();
  });

  it('falha ao aplicar o registro mantém o UUID no localStorage', async () => {
    await saveDraft({
      uuid: 'aplicar-falha',
      status: 'draft',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      iniciais: { uc: '99999', os: '88888' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
      attachmentCount: 1,
    });
    setCurrentUUID('aplicar-falha');
    const spy = vi.spyOn(dbModule, 'getAttachmentsByUuid').mockRejectedValue(new Error('DB error'));

    await restoreLastRecord();

    expect(state.currentUUID).toBe('');
    expect(localStorage.getItem('currentUUID')).toBe('aplicar-falha');
    spy.mockRestore();
  });
});

describe('coordenadas — sem captura automática ao iniciar', () => {
  it('não solicita a localização ao carregar a aplicação', async () => {
    createTestDOM();
    state.currentUUID = '';
    state.iniciais = {};
    state.retorno = {};
    state.equipamentos = createDefaultEquipamentos();
    state.attachments = [];
    state.iniciaisValido = false;
    localStorage.clear();
    for (const r of await getAllRecords()) await deleteRecord(r.uuid);

    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition },
    });

    try {
      document.dispatchEvent(new Event('DOMContentLoaded'));
      await vi.waitFor(() => expect(scheduleSendWarmup).toHaveBeenCalled());
      expect(getCurrentPosition).not.toHaveBeenCalled();
    } finally {
      delete navigator.geolocation;
    }
  });

  it('inicializa mesmo se navigator.storage.persist() rejeitar', async () => {
    createTestDOM();
    state.currentUUID = '';
    state.iniciais = {};
    state.retorno = {};
    state.equipamentos = createDefaultEquipamentos();
    state.attachments = [];
    state.iniciaisValido = false;
    localStorage.clear();
    for (const r of await getAllRecords()) await deleteRecord(r.uuid);

    const storageDescriptor = Object.getOwnPropertyDescriptor(navigator, 'storage');
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { persist: () => Promise.reject(new Error('denied')) },
    });

    try {
      document.dispatchEvent(new Event('DOMContentLoaded'));
      await vi.waitFor(() => expect(document.getElementById('tipo-ordem')).toBeTruthy());

      // O formulário foi renderizado/inicializado apesar da rejeição.
      expect(document.getElementById('uc')).toBeTruthy();
    } finally {
      if (storageDescriptor) {
        Object.defineProperty(navigator, 'storage', storageDescriptor);
      } else {
        delete navigator.storage;
      }
    }
  });

  it('solicita trava da orientação em retrato ao iniciar', async () => {
    createTestDOM();
    state.currentUUID = '';
    state.iniciais = {};
    state.retorno = {};
    state.equipamentos = createDefaultEquipamentos();
    state.attachments = [];
    state.iniciaisValido = false;
    localStorage.clear();
    for (const r of await getAllRecords()) await deleteRecord(r.uuid);

    const lock = vi.fn(() => Promise.resolve());
    const orientationDescriptor = Object.getOwnPropertyDescriptor(window.screen, 'orientation');
    Object.defineProperty(window.screen, 'orientation', {
      configurable: true,
      value: { lock },
    });

    try {
      document.dispatchEvent(new Event('DOMContentLoaded'));
      await vi.waitFor(() => expect(lock).toHaveBeenCalledWith('portrait'));
    } finally {
      if (orientationDescriptor) {
        Object.defineProperty(window.screen, 'orientation', orientationDescriptor);
      } else {
        delete window.screen.orientation;
      }
    }
  });
});

describe('#2 — falha ao salvar no botão "+" mantém o formulário', () => {
  it('não reseta nem mostra toast de sucesso quando o save falha', async () => {
    createTestDOM();
    state.currentUUID = '';
    state.iniciais = {};
    state.retorno = {};
    state.equipamentos = createDefaultEquipamentos();
    state.attachments = [];
    state.iniciaisValido = false;
    localStorage.clear();
    for (const r of await getAllRecords()) await deleteRecord(r.uuid);

    document.dispatchEvent(new Event('DOMContentLoaded'));
    await vi.waitFor(() => expect(document.getElementById('uc')).toBeTruthy());

    document.getElementById('uc').value = '12345';
    document.getElementById('os').value = '67890';
    state.iniciais = { uc: '12345', os: '67890' };
    state.iniciaisValido = true;
    DOM.toast.textContent = '';
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const saveSpy = vi.spyOn(dbModule, 'saveRecordAtomic').mockRejectedValue(new Error('boom'));

    DOM.btnNovoForm.click();
    await vi.waitFor(() => expect(DOM.toast.textContent).toContain('Não foi possível salvar'));

    expect(saveSpy).toHaveBeenCalled();
    expect(document.getElementById('uc').value).toBe('12345');
    expect(document.getElementById('os').value).toBe('67890');
    expect(state.iniciaisValido).toBe(true);
    expect(DOM.toast.textContent).not.toContain('Registro anterior salvo');
    errorSpy.mockRestore();
    saveSpy.mockRestore();
    for (const r of await getAllRecords()) await deleteRecord(r.uuid);
  });
});
