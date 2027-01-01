// tests/persistence.test.js
// Unit tests for persistence.js — save/load state management
//
// NOTE: Full integration tests covering real-world persistence scenarios
// (progressive save, restore, multi-record, conditional fields, etc.)
// are in persistence-flow.test.js (10 scenarios, ~700 lines).
//
// This file focuses on the exported API contract and edge cases
// not covered by the integration tests.

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { state } from '../scripts/state.js';
import {
  saveState,
  debouncedSave,
  enqueuePersistence,
  comparableJson,
} from '../scripts/persistence.js';
import { DOM } from '../scripts/dom.js';
import { createTestDOM } from './helpers/dom-fixture.js';
import {
  getAllRecords,
  deleteRecord,
  saveDraft,
  getRecord,
  markSendAttempt,
  updateRecordStatus,
} from '../scripts/db.js';

describe('persistence — early return guards', () => {
  beforeEach(() => {
    createTestDOM();
    // collectIniciais iterates iniciaisFields looking for these IDs
    const extraFields = `
      <input id="coordenadas">
      <select id="lider"></select>
      <select id="parceiro"></select>
      <select id="municipio"></select>
      <input id="uc">
      <input id="os">
      <select id="notificado"></select>
      <select id="placa"></select>
      <input id="data" type="date">
      <input id="hora_inicio" type="time">
      <input id="hora_fim" type="time">
    `;
    document.body.insertAdjacentHTML('beforeend', extraFields);

    state.iniciais = {};
    state.equipamentos = [];
    state.attachments = [];
    state.currentUUID = '';
    state.iniciaisValido = false;
    state.retorno = {};
    state._createdAt = null;
    localStorage.clear();
  });

  afterEach(async () => {
    const all = await getAllRecords();
    for (const r of all) {
      await deleteRecord(r.uuid);
    }
  });

  it('should NOT save when there is no data at all', async () => {
    state.iniciaisValido = true; // valid but empty
    state.iniciais = {};
    state.equipamentos = [];
    state.attachments = [];

    await saveState();

    expect(state.currentUUID).toBe('');
    const records = await getAllRecords();
    expect(records).toHaveLength(0);
  });

  it('should preserve createdAt across saves', async () => {
    state.iniciaisValido = true;
    document.getElementById('uc').value = '11111';
    document.getElementById('os').value = '22222';

    await saveState();
    const uuid = state.currentUUID;

    const firstRecords = await getAllRecords();
    const createdAt = firstRecords[0].createdAt;

    // Update a field
    document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
    await saveState();

    const secondRecords = await getAllRecords();
    expect(secondRecords[0].createdAt).toBe(createdAt);
  });

  it('should update tipoOrdem in saved record', async () => {
    state.iniciaisValido = true;
    document.getElementById('uc').value = '11111';
    document.getElementById('os').value = '22222';
    DOM.tipoOrdem.value = 'ADEQUACAO SMF';

    await saveState();
    const uuid = state.currentUUID;

    const records = await getAllRecords();
    expect(records[0].tipoOrdem).toBe('ADEQUACAO SMF');
  });
});

describe('persistence — debouncedSave', () => {
  beforeEach(() => {
    createTestDOM();
    const extraFields = `
      <input id="coordenadas">
      <select id="lider"></select>
      <select id="parceiro"></select>
      <select id="municipio"></select>
      <input id="uc">
      <input id="os">
      <select id="notificado"></select>
      <select id="placa"></select>
      <input id="data" type="date">
      <input id="hora_inicio" type="time">
      <input id="hora_fim" type="time">
    `;
    document.body.insertAdjacentHTML('beforeend', extraFields);
    state.iniciais = {};
    state.equipamentos = [];
    state.attachments = [];
    state.currentUUID = '';
    state.iniciaisValido = false;
    state.retorno = {};
    state._createdAt = null;
    localStorage.clear();
  });

  it('should debounce: save once after 1s even with rapid calls', async () => {
    document.getElementById('uc').value = '11111';
    document.getElementById('os').value = '22222';
    state.iniciaisValido = true;

    vi.useFakeTimers();
    try {
      debouncedSave();
      debouncedSave();
      debouncedSave();

      await vi.advanceTimersByTimeAsync(999);
      expect(state.currentUUID).toBe('');

      await vi.advanceTimersByTimeAsync(1);
    } finally {
      vi.useRealTimers();
    }

    await vi.waitFor(async () => {
      expect(state.currentUUID).toBeTruthy();
      expect(await getAllRecords()).toHaveLength(1);
    });
  });
});

describe('persistence — status transitions', () => {
  beforeEach(async () => {
    createTestDOM();
    const extraFields = `
      <input id="coordenadas">
      <select id="lider"></select>
      <select id="parceiro"></select>
      <select id="municipio"></select>
      <input id="uc">
      <input id="os">
      <select id="notificado"></select>
      <select id="placa"></select>
      <input id="data" type="date">
      <input id="hora_inicio" type="time">
      <input id="hora_fim" type="time">
    `;
    document.body.insertAdjacentHTML('beforeend', extraFields);
    state.iniciais = {};
    state.equipamentos = [];
    state.attachments = [];
    state.currentUUID = '';
    state.iniciaisValido = false;
    state.retorno = {};
    state._createdAt = null;
    state._lastSeenUpdatedAt = null;
    localStorage.clear();
  });

  afterEach(async () => {
    const all = await getAllRecords();
    for (const r of all) {
      await deleteRecord(r.uuid);
    }
  });

  it('should set status to draft when record has no sentData', async () => {
    state.iniciaisValido = true;
    state.currentUUID = 'draft-status-test';
    document.getElementById('uc').value = '11111';
    document.getElementById('os').value = '22222';

    await saveState();
    const record = await getRecord('draft-status-test');
    expect(record.status).toBe('draft');
  });

  it('should keep status sent when record has sentData and no changes', async () => {
    // Pre-save a record with sentData - include all iniciaisFields to match collectIniciais()
    const baseIniciais = {
      coordenadas: '',
      lider: '',
      parceiro: '',
      municipio: '',
      uc: '12345',
      os: '67890',
      notificado: '',
      placa: '',
      data: '',
      hora_inicio: '',
      hora_fim: '',
      'tipo-ordem': '',
    };
    await saveDraft({
      uuid: 'sent-no-change',
      status: 'sent',
      iniciais: baseIniciais,
      retorno: {},
      equipamentos: [],
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      sentData: { to: ['test@test.com'], subject: 'test', sentAt: new Date().toISOString() },
    });

    // Load and re-save without changes
    state.iniciaisValido = true;
    state.currentUUID = 'sent-no-change';
    state._createdAt = new Date().toISOString();
    document.getElementById('uc').value = '12345';
    document.getElementById('os').value = '67890';

    await saveState();
    const record = await getRecord('sent-no-change');
    expect(record.status).toBe('sent');
    // sentData should be preserved
    expect(record.sentData).toBeTruthy();
  });

  it('should set status to changed when record has sentData and data changes', async () => {
    // Pre-save a record with sentData - include all iniciaisFields to match collectIniciais()
    const baseIniciais = {
      coordenadas: '',
      lider: '',
      parceiro: '',
      municipio: '',
      uc: '12345',
      os: '67890',
      notificado: '',
      placa: '',
      data: '',
      hora_inicio: '',
      hora_fim: '',
      'tipo-ordem': '',
    };
    await saveDraft({
      uuid: 'sent-with-change',
      status: 'sent',
      iniciais: baseIniciais,
      retorno: {},
      equipamentos: [],
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      sentData: { to: ['test@test.com'], subject: 'test', sentAt: new Date().toISOString() },
    });

    // Load and modify a field (coordenadas is an input, not a select)
    state.iniciaisValido = true;
    state.currentUUID = 'sent-with-change';
    state._createdAt = new Date().toISOString();
    document.getElementById('uc').value = '12345';
    document.getElementById('os').value = '67890';
    // Change a field
    document.getElementById('coordenadas').value = 'NEW COORDINATES';

    await saveState();
    const record = await getRecord('sent-with-change');
    expect(record.status).toBe('changed');
    // sentData should still be preserved
    expect(record.sentData).toBeTruthy();
  });

  // Snapshot do envio: o status compara o estado atual com exatamente o que
  // foi enviado (sentData.snapshot), não com os campos gravados no registro.
  const baseIniciaisForSnapshot = () => ({
    coordenadas: '',
    lider: '',
    parceiro: '',
    municipio: '',
    uc: '12345',
    os: '67890',
    notificado: '',
    placa: '',
    data: '',
    hora_inicio: '',
    hora_fim: '',
    'tipo-ordem': '',
  });

  it('snapshot igual ao estado atual mantém sent mesmo se os campos gravados divergem', async () => {
    const snapshot = {
      iniciais: baseIniciaisForSnapshot(),
      retorno: {},
      equipamentos: [],
    };
    await saveDraft({
      uuid: 'snapshot-equal',
      status: 'changed',
      // Campos gravados divergem do estado atual (edição durante o envio já
      // foi persistida) — pela comparação legada daria 'changed'.
      iniciais: { ...baseIniciaisForSnapshot(), uc: '99999' },
      retorno: {},
      equipamentos: [],
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      sentData: { subject: 'test', sentAt: new Date().toISOString(), snapshot },
    });

    state.iniciaisValido = true;
    state.currentUUID = 'snapshot-equal';
    state._createdAt = new Date().toISOString();
    document.getElementById('uc').value = '12345';
    document.getElementById('os').value = '67890';

    await saveState();
    const record = await getRecord('snapshot-equal');
    expect(record.status).toBe('sent');
  });

  it('snapshot diferente do estado atual marca changed mesmo se os campos gravados coincidem', async () => {
    const snapshot = {
      iniciais: baseIniciaisForSnapshot(),
      retorno: {},
      equipamentos: [],
    };
    await saveDraft({
      uuid: 'snapshot-different',
      status: 'sent',
      // Campos gravados já são os novos (coordenadas editadas) — pela
      // comparação legada daria 'sent', escondendo a edição pós-envio.
      iniciais: { ...baseIniciaisForSnapshot(), coordenadas: 'NEW COORDINATES' },
      retorno: {},
      equipamentos: [],
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      sentData: { subject: 'test', sentAt: new Date().toISOString(), snapshot },
    });

    state.iniciaisValido = true;
    state.currentUUID = 'snapshot-different';
    state._createdAt = new Date().toISOString();
    document.getElementById('uc').value = '12345';
    document.getElementById('os').value = '67890';
    document.getElementById('coordenadas').value = 'NEW COORDINATES';

    await saveState();
    const record = await getRecord('snapshot-different');
    expect(record.status).toBe('changed');
  });

  it('snapshot com as mesmas chaves em ordem diferente mantém sent', async () => {
    const reorderedIniciais = Object.fromEntries(
      Object.entries(baseIniciaisForSnapshot()).reverse()
    );
    const snapshot = { iniciais: reorderedIniciais, retorno: {}, equipamentos: [] };
    await saveDraft({
      uuid: 'snapshot-reordered',
      status: 'changed',
      iniciais: baseIniciaisForSnapshot(),
      retorno: {},
      equipamentos: [],
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      sentData: { subject: 'test', sentAt: new Date().toISOString(), snapshot },
    });

    state.iniciaisValido = true;
    state.currentUUID = 'snapshot-reordered';
    state._createdAt = new Date().toISOString();
    document.getElementById('uc').value = '12345';
    document.getElementById('os').value = '67890';

    await saveState();
    const record = await getRecord('snapshot-reordered');
    expect(record.status).toBe('sent');
  });

  it('preserva lastAttemptAt existente em saves concorrentes', async () => {
    await saveDraft({
      uuid: 'attempt-preserved',
      status: 'draft',
      iniciais: baseIniciaisForSnapshot(),
      retorno: {},
      equipamentos: [],
      lastAttemptAt: '2026-01-01T10:00:00.000Z',
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      sentData: null,
    });

    state.iniciaisValido = true;
    state.currentUUID = 'attempt-preserved';
    state._createdAt = new Date().toISOString();
    document.getElementById('uc').value = '12345';
    document.getElementById('os').value = '67890';

    await saveState();
    const record = await getRecord('attempt-preserved');
    expect(record.lastAttemptAt).toBe('2026-01-01T10:00:00.000Z');
  });

  it('enqueuePersistence durante um saveState roda depois dele e um save posterior preserva lastAttemptAt', async () => {
    state.iniciaisValido = true;
    state.currentUUID = 'enqueue-during-save';
    state._createdAt = new Date().toISOString();
    document.getElementById('uc').value = '12345';
    document.getElementById('os').value = '67890';

    // Task enfileirada enquanto o save ainda está em andamento: na fila, ela
    // só executa depois que o save grava o registro (onde markSendAttempt
    // encontra o registro e carimba lastAttemptAt).
    const savePromise = saveState();
    const taskPromise = enqueuePersistence(() => markSendAttempt('enqueue-during-save'));
    await savePromise;
    await taskPromise;

    let record = await getRecord('enqueue-during-save');
    expect(record.lastAttemptAt).toBeTruthy();

    // E um save posterior não apaga o carimbo da task.
    await saveState();
    record = await getRecord('enqueue-during-save');
    expect(record.lastAttemptAt).toBeTruthy();
  });

  it('saveState chamado depois de enqueuePersistence roda depois da task (FIFO)', async () => {
    await saveDraft({
      uuid: 'enqueue-fifo',
      status: 'draft',
      iniciais: baseIniciaisForSnapshot(),
      retorno: {},
      equipamentos: [],
      lastAttemptAt: null,
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      sentData: null,
    });

    state.iniciaisValido = true;
    state.currentUUID = 'enqueue-fifo';
    state._createdAt = new Date().toISOString();
    document.getElementById('uc').value = '12345';
    document.getElementById('os').value = '67890';

    let releaseGate;
    const gate = new Promise(resolve => {
      releaseGate = resolve;
    });
    const order = [];
    const taskPromise = enqueuePersistence(async () => {
      await gate;
      await markSendAttempt('enqueue-fifo');
      order.push('task');
    });
    const savePromise = saveState();
    savePromise.then(() => order.push('save'));

    releaseGate();
    await taskPromise;
    await savePromise;

    expect(order).toEqual(['task', 'save']);
    const record = await getRecord('enqueue-fifo');
    // O save rodou depois da task e preservou o lastAttemptAt carimbado por ela.
    expect(record.lastAttemptAt).toBeTruthy();
  });

  it('saveState após updateRecordStatus enfileirado preserva status e sentData.snapshot', async () => {
    const snapshot = {
      iniciais: baseIniciaisForSnapshot(),
      retorno: {},
      equipamentos: [],
    };
    await saveDraft({
      uuid: 'enqueue-update',
      status: 'draft',
      iniciais: baseIniciaisForSnapshot(),
      retorno: {},
      equipamentos: [],
      lastAttemptAt: '2026-01-01T10:00:00.000Z',
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      sentData: null,
    });

    state.iniciaisValido = true;
    state.currentUUID = 'enqueue-update';
    state._createdAt = new Date().toISOString();
    document.getElementById('uc').value = '12345';
    document.getElementById('os').value = '67890';

    const taskPromise = enqueuePersistence(() =>
      updateRecordStatus(
        'enqueue-update',
        { subject: 'S', sentAt: new Date().toISOString(), snapshot },
        'sent'
      )
    );
    const savePromise = saveState();

    const updated = await taskPromise;
    await savePromise;

    expect(updated.status).toBe('sent');
    const record = await getRecord('enqueue-update');
    expect(record.status).toBe('sent');
    expect(record.sentData.snapshot).toEqual(snapshot);
    expect(record.lastAttemptAt).toBeNull();
  });
});

describe('persistence — comparableJson', () => {
  it('trata como iguais objetos com as mesmas chaves em ordem diferente', () => {
    const a = {
      iniciais: { uc: '12345', os: '67890' },
      retorno: { b: '2', a: '1' },
      equipamentos: { instalados: { medidor: '1', display: '2' } },
    };
    const b = {
      equipamentos: { instalados: { display: '2', medidor: '1' } },
      retorno: { a: '1', b: '2' },
      iniciais: { os: '67890', uc: '12345' },
    };

    expect(comparableJson(a)).toBe(comparableJson(b));
  });

  it('distingue valores diferentes e preserva a ordem dos arrays', () => {
    expect(comparableJson({ a: '1' })).not.toBe(comparableJson({ a: '2' }));
    expect(comparableJson({ lista: ['a', 'b'] })).not.toBe(comparableJson({ lista: ['b', 'a'] }));
  });
});
