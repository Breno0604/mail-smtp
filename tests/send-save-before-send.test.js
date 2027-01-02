// tests/send-save-before-send.test.js
// Envio só acontece com o registro persistido (gate de save sem eventos de input).
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state, createDefaultEquipamentos } from '../scripts/state.js';
import { getAllRecords, deleteRecord, getRecord } from '../scripts/db.js';
import * as dbModule from '../scripts/db.js';
import * as persistenceModule from '../scripts/persistence.js';
import { renderIniciais } from '../scripts/iniciais.js';
import { renderRetorno } from '../scripts/retornos.js';
import { cancelDebouncedSave } from '../scripts/persistence.js';
import { sendEmail } from '../scripts/send.js';

function fillValidForm() {
  renderIniciais();

  for (const id of ['lider', 'parceiro', 'municipio', 'placa']) {
    const el = document.getElementById(id);
    const option = Array.from(el.options).find(opt => opt.value);
    el.value = option.value;
  }
  document.getElementById('coordenadas').value = '-3.12345678,-38.41567890';
  document.getElementById('uc').value = '12345';
  document.getElementById('os').value = '67890';
  document.getElementById('notificado').value = 'SIM';
  document.getElementById('data').value = '2024-03-15';
  document.getElementById('hora_inicio').value = '08:00';
  document.getElementById('hora_fim').value = '17:00';
  DOM.tipoOrdem.value = 'ADEQUACAO SMF';

  renderRetorno();
  document.getElementById('descricao').value = 'Serviço executado conforme solicitado';

  DOM.instaladoEquip.value = 'NAO';
  DOM.retiradoEquip.value = 'NAO';

  state.attachments = [
    new File(['abc'], 'a.jpg', { type: 'image/jpeg' }),
    new File(['def'], 'b.jpg', { type: 'image/jpeg' }),
  ];
}

async function clearDB() {
  for (const record of await getAllRecords()) await deleteRecord(record.uuid);
}

describe('envio grava o registro antes do fetch', () => {
  beforeEach(async () => {
    createTestDOM();
    state.iniciais = {};
    state.retorno = {};
    state.equipamentos = createDefaultEquipamentos();
    state.attachments = [];
    state.lastTipoOrdem = '';
    state.iniciaisValido = false;
    state.currentUUID = '';
    state._createdAt = null;
    state._lastSeenUpdatedAt = null;
    state.status = 'draft';
    localStorage.clear();
    await clearDB();
  });

  afterEach(async () => {
    cancelDebouncedSave();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await clearDB();
  });

  it('cria o registro no IndexedDB antes do fetch com campos preenchidos sem eventos', async () => {
    fillValidForm();
    expect(state.iniciaisValido).toBe(false);

    let recordsAtFetch = null;
    const fetchMock = vi.fn(async () => {
      recordsAtFetch = await getAllRecords();
      return {
        ok: true,
        headers: { get: () => 'application/json' },
        json: async () => ({ success: true }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await sendEmail();

    expect(result).toBe(true);
    expect(state.iniciaisValido).toBe(true);
    expect(state.currentUUID).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Já existia registro persistido quando o fetch foi chamado.
    expect(recordsAtFetch).toHaveLength(1);
    expect(recordsAtFetch[0].uuid).toBe(state.currentUUID);
    expect(recordsAtFetch[0].iniciais.uc).toBe('12345');

    // E depois do sucesso o registro fica marcado como enviado.
    const saved = await getRecord(state.currentUUID);
    expect(saved.status).toBe('sent');
    expect(saved.sentData.subject).toContain('UC 12345 OS 67890');
  });

  it('aborta com modal e sem fetch quando o save do registro falha', async () => {
    fillValidForm();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(dbModule, 'saveRecordAtomic').mockRejectedValue(new Error('boom'));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(errorSpy).toHaveBeenCalled();
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/send')).toBe(false);
    expect(DOM.sendModalText.textContent).toContain(
      'Não foi possível salvar o registro antes do envio'
    );
    expect(DOM.sendModal.dataset.state).not.toBe('success');
  });

  it('aborta com modal e sem fetch quando o save não deixa UUID de registro', async () => {
    fillValidForm();
    state.currentUUID = '';
    vi.spyOn(persistenceModule, 'saveState').mockResolvedValueOnce(true);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/send')).toBe(false);
    expect(DOM.sendModalText.textContent).toContain(
      'Não foi possível salvar o registro antes do envio'
    );
  });
});
