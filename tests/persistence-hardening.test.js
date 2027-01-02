// tests/persistence-hardening.test.js
// Correções da auditoria de armazenamento local (P1, P3, P4, P5, P7).

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { state, createDefaultEquipamentos, setCurrentUUID } from '../scripts/state.js';
import {
  saveState,
  debouncedSave,
  flushPendingSave,
  cancelDebouncedSave,
} from '../scripts/persistence.js';
import { DOM } from '../scripts/dom.js';
import { createTestDOM } from './helpers/dom-fixture.js';
import {
  getAllRecords,
  deleteRecord,
  saveDraft,
  getRecord,
  getAttachmentsByUuid,
  saveAttachments,
} from '../scripts/db.js';
import { applyRecord } from '../scripts/restore.js';
import { restoreLastRecord } from '../scripts/app.js';
import { readPendingDraft, savePendingDraft, clearPendingDraft } from '../scripts/pending-draft.js';
import * as dbModule from '../scripts/db.js';
import { failNextPutWithQuota } from './helpers/idb-failure.js';
import { getSourceSignature, isSameSourceSignature } from '../scripts/attachment-identity.js';

function prepareDom() {
  createTestDOM();
  document.body.insertAdjacentHTML(
    'beforeend',
    `
      <input id="coordenadas">
      <input id="uc">
      <input id="os">
      <input id="data" type="date">
      <input id="hora_inicio" type="time">
      <input id="hora_fim" type="time">
    `
  );

  state.iniciais = {};
  state.equipamentos = createDefaultEquipamentos();
  state.attachments = [];
  state.currentUUID = '';
  state.iniciaisValido = false;
  state.retorno = {};
  state.lastTipoOrdem = '';
  state._createdAt = null;
  state._lastSeenUpdatedAt = null;
  localStorage.clear();

  document.getElementById('uc').value = '11111';
  document.getElementById('os').value = '22222';
  state.iniciaisValido = true;
}

async function clearDB() {
  const all = await getAllRecords();
  for (const r of all) await deleteRecord(r.uuid);
}

describe('P1 — falhas de gravação visíveis', () => {
  beforeEach(prepareDom);

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearDB();
  });

  it('mostra toast quando o salvamento falha por erro que não é de quota', async () => {
    vi.spyOn(dbModule, 'saveRecordAtomic').mockRejectedValue(new Error('boom'));

    await saveState();

    expect(DOM.toast.textContent).toContain('Não foi possível salvar');
  });
});

describe('P3 — salvamentos concorrentes serializados', () => {
  beforeEach(prepareDom);

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearDB();
  });

  it('não inicia o segundo save antes de o primeiro terminar', async () => {
    // Registro já persistido: o mock de saveRecordAtomic não escreve no banco,
    // então semear evita que o 2º save interprete a ausência como exclusão.
    await saveDraft({
      uuid: 'p3-uuid',
      status: 'draft',
      createdAt: '2026-01-01T10:00:00.000Z',
      updatedAt: '2026-01-01T10:00:00.000Z',
      iniciais: { uc: '11111', os: '22222' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
    });
    state.currentUUID = 'p3-uuid';
    state._lastSeenUpdatedAt = '2026-01-01T10:00:00.000Z';

    let resolveFirst;
    const first = new Promise(resolve => {
      resolveFirst = resolve;
    });
    const spy = vi
      .spyOn(dbModule, 'saveRecordAtomic')
      .mockImplementationOnce(() => first)
      .mockResolvedValue(undefined);

    const p1 = saveState();
    const p2 = saveState();

    await new Promise(r => setTimeout(r, 20));
    expect(spy).toHaveBeenCalledTimes(1);

    resolveFirst();
    await Promise.all([p1, p2]);
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe('P4 — compatibilidade de campos antigos', () => {
  beforeEach(prepareDom);

  afterEach(async () => {
    await clearDB();
  });

  async function seed(overrides = {}) {
    await saveDraft({
      uuid: 'legacy-1',
      status: 'draft',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      iniciais: { uc: '11111', os: '22222' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
      ...overrides,
    });
    state.currentUUID = 'legacy-1';
  }

  it('preserva campos de iniciais removidos do schema atual', async () => {
    await seed({ iniciais: { uc: '11111', os: '22222', campo_removido: 'VALOR' } });

    await saveState();

    const record = await getRecord('legacy-1');
    expect(record.iniciais.campo_removido).toBe('VALOR');
  });

  it('preserva retorno legado mas descarta campo conhecido oculto', async () => {
    await seed({ retorno: { descricao: 'texto antigo', campo_removido: 'X' } });

    await saveState();

    const record = await getRecord('legacy-1');
    expect(record.retorno.campo_removido).toBe('X');
    expect(record.retorno.descricao).toBeUndefined();
  });

  it('restaura valor de select cuja opção foi removida', async () => {
    await applyRecord({
      uuid: 'legacy-2',
      createdAt: new Date().toISOString(),
      iniciais: { uc: '11111', os: '22222', lider: 'NOME ANTIGO REMOVIDO' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
    });

    expect(document.getElementById('lider').value).toBe('NOME ANTIGO REMOVIDO');
  });

  it('restaura registro cujo Tipo de Ordem foi removido do dropdown', async () => {
    await applyRecord({
      uuid: 'legacy-3',
      createdAt: new Date().toISOString(),
      tipoOrdem: 'DESLOCAMENTO DE SUBESTAÇÃO',
      iniciais: { uc: '11111', os: '22222', 'tipo-ordem': 'DESLOCAMENTO DE SUBESTAÇÃO' },
      retorno: { descricao: 'Deslocamento realizado' },
      equipamentos: createDefaultEquipamentos(),
    });

    expect(document.getElementById('tipo-ordem').value).toBe('DESLOCAMENTO DE SUBESTAÇÃO');
    expect(document.getElementById('descricao').value).toBe('Deslocamento realizado');
  });

  it('grava schemaVersion no registro', async () => {
    await saveState();

    const record = await getRecord(state.currentUUID);
    expect(record.schemaVersion).toBe(1);
  });
});

describe('P5 — flush do save pendente', () => {
  beforeEach(prepareDom);

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearDB();
  });

  it('executa imediatamente o salvamento pendente do debounce', async () => {
    const spy = vi.spyOn(dbModule, 'saveRecordAtomic').mockResolvedValue(undefined);

    debouncedSave();
    await flushPendingSave();

    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('P2 — anexos comprimidos e quota', () => {
  beforeEach(prepareDom);

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearDB();
  });

  it('grava anexo grande já comprimido', async () => {
    state.attachments = [
      new File([new ArrayBuffer(800 * 1024)], 'foto.jpg', { type: 'image/jpeg' }),
    ];
    const spy = vi.spyOn(dbModule, 'saveRecordAtomic').mockResolvedValue(undefined);

    await saveState();

    expect(spy).toHaveBeenCalledTimes(1);
    const storedAttachments = spy.mock.calls[0][2];
    expect(storedAttachments[0].name).toBe('foto_red.jpg');
    expect(storedAttachments[0].type).toBe('image/jpeg');
  });

  it('mantém o arquivo original quando a compressão falha', async () => {
    state.attachments = [
      new File([new ArrayBuffer(800 * 1024)], 'foto.jpg', { type: 'image/jpeg' }),
    ];
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(null));
    const spy = vi.spyOn(dbModule, 'saveRecordAtomic').mockResolvedValue(undefined);

    await saveState();

    expect(spy.mock.calls[0][2][0].name).toBe('foto.jpg');
  });

  it('reutiliza a compressão no envio após salvar', async () => {
    const file = new File([new ArrayBuffer(800 * 1024)], 'foto.jpg', { type: 'image/jpeg' });
    state.attachments = [file];
    vi.spyOn(dbModule, 'saveRecordAtomic').mockResolvedValue(undefined);
    const toBlobSpy = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob');

    await saveState();
    const callsAfterSave = toBlobSpy.mock.calls.length;
    const { compressAttachments } = await import('../scripts/compress.js');
    await compressAttachments([file]);

    expect(toBlobSpy.mock.calls.length).toBe(callsAfterSave);
  });

  it('ao estourar a quota real do IndexedDB, salva o formulário sem anexos', async () => {
    state.attachments = [new File(['x'], 'a.jpg', { type: 'image/jpeg' })];
    failNextPutWithQuota();

    await saveState();

    const record = await getRecord(state.currentUUID);
    expect(record).toBeTruthy();
    expect(record.attachmentCount).toBe(0);
    expect(await getAttachmentsByUuid(state.currentUUID)).toHaveLength(0);
    expect(DOM.toast.textContent).toContain('Espaço insuficiente');
  });
});

describe('P7 — alteração concorrente entre abas', () => {
  beforeEach(prepareDom);

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearDB();
  });

  it('avisa quando o registro foi alterado por outra aba', async () => {
    await saveState();
    const uuid = state.currentUUID;
    const saved = await getRecord(uuid);

    // Simula outra aba gravando o mesmo registro.
    await saveDraft({
      ...saved,
      updatedAt: new Date(Date.now() + 1000).toISOString(),
    });

    DOM.toast.textContent = '';
    await saveState();

    expect(DOM.toast.textContent).toContain('outra aba');
  });

  it('não avisa ao salvar um registro recém-aberto nesta aba', async () => {
    await saveState();
    const saved = await getRecord(state.currentUUID);

    await applyRecord(saved);
    DOM.toast.textContent = '';
    await saveState();

    expect(DOM.toast.textContent).not.toContain('outra aba');
  });
});

describe('Anexos — falha de serialização e quota preservam os salvos', () => {
  beforeEach(prepareDom);

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearDB();
  });

  it('falha ao serializar anexos grava só o registro e preserva os anexos salvos', async () => {
    state.attachments = [new File(['foto1'], 'a.jpg', { type: 'image/jpeg' })];
    await saveState();
    const uuid = state.currentUUID;
    const before = await getRecord(uuid);
    expect(before.attachmentCount).toBe(1);
    expect(await getAttachmentsByUuid(uuid)).toHaveLength(1);

    // Arquivo novo (cache miss) cuja conversão base64 falha.
    state.attachments = [new File(['foto2'], 'b.jpg', { type: 'image/jpeg' })];
    const readerSpy = vi
      .spyOn(FileReader.prototype, 'readAsDataURL')
      .mockImplementation(function () {
        this.onerror?.(new Error('reader failed'));
      });
    document.getElementById('uc').value = '77777';
    DOM.toast.textContent = '';
    await saveState();
    readerSpy.mockRestore();

    const after = await getRecord(uuid);
    expect(after.iniciais.uc).toBe('77777');
    expect(after.attachmentCount).toBe(1);
    expect(after.attachmentsFingerprint).toBe(before.attachmentsFingerprint);
    const attachments = await getAttachmentsByUuid(uuid);
    expect(attachments).toHaveLength(1);
    expect(attachments[0].name).toBe('a.jpg');
    expect(DOM.toast.textContent).toContain('Não foi possível salvar os anexos');
  });

  it('quota real ao salvar anexos novos preserva os anexos já salvos no banco', async () => {
    const fileA = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    state.attachments = [fileA];
    await saveState();
    const uuid = state.currentUUID;

    state.attachments = [fileA, new File(['y'], 'b.jpg', { type: 'image/jpeg' })];
    failNextPutWithQuota();
    DOM.toast.textContent = '';
    await saveState();

    const record = await getRecord(uuid);
    expect(record.attachmentCount).toBe(1);
    expect((await getAttachmentsByUuid(uuid)).map(a => a.name)).toEqual(['a.jpg']);
    expect(DOM.toast.textContent).toContain('Espaço insuficiente');
  });
});

describe('Guarda de UUID durante o save', () => {
  beforeEach(prepareDom);

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearDB();
  });

  it('não grava nada se o currentUUID muda durante a leitura do save', async () => {
    await saveDraft({
      uuid: 'guard-1',
      status: 'draft',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      iniciais: { uc: '11111', os: '22222' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
    });
    state.currentUUID = 'guard-1';

    const saveSpy = vi.spyOn(dbModule, 'saveRecordAtomic');
    const originalGet = dbModule.getRecord;
    vi.spyOn(dbModule, 'getRecord').mockImplementationOnce(async () => {
      state.currentUUID = '';
      return originalGet('guard-1');
    });

    await expect(saveState()).resolves.toBe(false);

    expect(saveSpy).not.toHaveBeenCalled();
    const all = await getAllRecords();
    expect(all).toHaveLength(1);
    expect(all[0].uuid).toBe('guard-1');
    expect(all.some(r => r.uuid === '')).toBe(false);
  });
});

describe('Conflito entre abas — leitura obsoleta e exclusão em outra aba', () => {
  beforeEach(prepareDom);

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearDB();
  });

  it('relê o registro atualizado, preserva metadados e avisa sobre outra aba', async () => {
    await saveState();
    const uuid = state.currentUUID;
    const saved1 = await getRecord(uuid);
    const otherUpdatedAt = new Date(Date.now() + 60000).toISOString();
    // Outra aba grava por cima (metadado lastAttemptAt + updatedAt novo).
    await saveDraft({
      ...saved1,
      updatedAt: otherUpdatedAt,
      lastAttemptAt: '2026-01-01T10:00:00.000Z',
      iniciais: { ...saved1.iniciais, uc: '99999' },
    });

    document.getElementById('uc').value = '77777';
    const originalGet = dbModule.getRecord;
    let calls = 0;
    vi.spyOn(dbModule, 'getRecord').mockImplementation(async id => {
      calls++;
      if (calls === 1) return saved1; // 1ª leitura desta aba: versão obsoleta
      return originalGet(id);
    });
    DOM.toast.textContent = '';

    await saveState();

    const final = await getRecord(uuid);
    expect(final.iniciais.uc).toBe('77777');
    expect(final.lastAttemptAt).toBe('2026-01-01T10:00:00.000Z');
    expect(final.createdAt).toBe(saved1.createdAt);
    expect(final.updatedAt).not.toBe(otherUpdatedAt);
    expect(DOM.toast.textContent).toContain('outra aba');
  });

  it('registro excluído em outra aba entre leitura e escrita não é recriado', async () => {
    await saveState();
    const uuid = state.currentUUID;
    const saved1 = await getRecord(uuid);

    document.getElementById('uc').value = '77777';
    const originalGet = dbModule.getRecord;
    let calls = 0;
    vi.spyOn(dbModule, 'getRecord').mockImplementation(async id => {
      calls++;
      if (calls === 1) {
        await deleteRecord(uuid);
        return saved1;
      }
      return originalGet(id);
    });
    DOM.toast.textContent = '';

    await saveState();

    expect(DOM.toast.textContent).toContain('excluído em outra aba');
    expect(state.currentUUID).toBe('');
    expect(await getRecord(uuid)).toBeNull();
    expect(await getAllRecords()).toHaveLength(0);
  });

  it('registro excluído em outra aba antes da leitura não é recriado', async () => {
    await saveState();
    const uuid = state.currentUUID;
    expect(state._lastSeenUpdatedAt).toBeTruthy();

    await deleteRecord(uuid);
    document.getElementById('uc').value = '77777';
    DOM.toast.textContent = '';

    await saveState();

    expect(await getRecord(uuid)).toBeNull();
    expect(DOM.toast.textContent).toContain('excluído em outra aba');
    expect(state.currentUUID).toBe('');
    expect(localStorage.getItem('pendingDraft')).toBeNull();
    expect(state._lastSeenUpdatedAt).toBeNull();

    // A próxima edição inicia um registro novo, com uuid diferente.
    await saveState();
    expect(state.currentUUID).toBeTruthy();
    expect(state.currentUUID).not.toBe(uuid);
    expect(await getRecord(state.currentUUID)).toBeTruthy();
    expect(await getRecord(uuid)).toBeNull();
  });
});

describe('Rascunho pendente (localStorage) — última edição < 1s', () => {
  beforeEach(prepareDom);

  afterEach(async () => {
    cancelDebouncedSave();
    vi.restoreAllMocks();
    await clearDB();
  });

  it('debouncedSave grava o rascunho de forma síncrona', () => {
    state.currentUUID = 'draft-uuid';
    state.iniciais = { uc: '11111', os: '22222' };
    state.retorno = { descricao: 'texto' };

    debouncedSave();

    const draft = readPendingDraft();
    expect(draft).toBeTruthy();
    expect(draft.uuid).toBe('draft-uuid');
    expect(draft.iniciais.uc).toBe('11111');
    expect(draft.retorno.descricao).toBe('texto');
    expect(typeof draft.savedAt).toBe('number');
  });

  it('saveState bem-sucedido limpa o rascunho compatível', async () => {
    state.currentUUID = 'draft-save';

    debouncedSave();
    expect(readPendingDraft()).toBeTruthy();

    await flushPendingSave();

    expect(readPendingDraft()).toBeNull();
    expect(await getRecord('draft-save')).toBeTruthy();
  });

  it('cancelDebouncedSave descarta o rascunho pendente', () => {
    state.currentUUID = 'draft-cancel';
    state.iniciais = { uc: '11111' };

    debouncedSave();
    expect(readPendingDraft()).toBeTruthy();

    cancelDebouncedSave();
    expect(readPendingDraft()).toBeNull();
  });

  it('restoreLastRecord recupera rascunho mais novo que o registro', async () => {
    const updatedAt = '2026-01-01T10:00:00.000Z';
    await saveDraft({
      uuid: 'draft-restore',
      status: 'draft',
      createdAt: updatedAt,
      updatedAt,
      iniciais: { uc: '11111', os: '22222', 'tipo-ordem': '' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
      attachmentCount: 0,
    });
    setCurrentUUID('draft-restore');
    savePendingDraft({
      uuid: 'draft-restore',
      savedAt: Date.parse(updatedAt) + 60000,
      iniciais: { uc: '33333', lider: 'FULANO DE TAL', 'tipo-ordem': 'ADEQUACAO SMF' },
      retorno: { descricao: 'rascunho recuperado' },
      equipamentos: { ...createDefaultEquipamentos(), instaladoEquip: 'SIM' },
    });

    await restoreLastRecord();

    expect(state.iniciais.uc).toBe('33333');
    expect(document.getElementById('uc').value).toBe('33333');
    expect(state.equipamentos.instaladoEquip).toBe('SIM');
    const saved = await getRecord('draft-restore');
    expect(saved.iniciais.uc).toBe('33333');
    expect(saved.retorno.descricao).toBe('rascunho recuperado');
    expect(readPendingDraft()).toBeNull();
  });

  it('rascunho mais antigo que o registro não sobrescreve o registro salvo', async () => {
    const updatedAt = '2026-01-01T10:00:00.000Z';
    await saveDraft({
      uuid: 'draft-old',
      status: 'draft',
      createdAt: updatedAt,
      updatedAt,
      iniciais: { uc: '11111', os: '22222', 'tipo-ordem': '' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
      attachmentCount: 0,
    });
    setCurrentUUID('draft-old');
    savePendingDraft({
      uuid: 'draft-old',
      savedAt: Date.parse(updatedAt) - 1000,
      iniciais: { uc: '33333' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
    });

    await restoreLastRecord();

    expect(state.iniciais.uc).toBe('11111');
    expect((await getRecord('draft-old')).iniciais.uc).toBe('11111');
    // Rascunho obsoleto é descartado para não reprocessar o registro a cada carga.
    expect(readPendingDraft()).toBeNull();
  });

  it('localStorage com JSON inválido não quebra a abertura', async () => {
    localStorage.setItem('pendingDraft', '{{{invalid');
    expect(readPendingDraft()).toBeNull();

    await saveDraft({
      uuid: 'draft-invalid',
      status: 'draft',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      iniciais: { uc: '11111', os: '22222' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
      attachmentCount: 0,
    });
    setCurrentUUID('draft-invalid');

    await restoreLastRecord();

    expect(state.iniciais.uc).toBe('11111');
  });

  it('recupera rascunho em registro legado sem updatedAt', async () => {
    await saveDraft({
      uuid: 'draft-legacy-no-updated',
      status: 'draft',
      createdAt: '2026-01-01T10:00:00.000Z',
      iniciais: { uc: '11111', os: '22222', 'tipo-ordem': '' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
      attachmentCount: 0,
    });
    setCurrentUUID('draft-legacy-no-updated');
    savePendingDraft({
      uuid: 'draft-legacy-no-updated',
      savedAt: Date.now(),
      iniciais: { uc: '44444' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
    });

    await restoreLastRecord();

    expect(state.iniciais.uc).toBe('44444');
    expect((await getRecord('draft-legacy-no-updated')).iniciais.uc).toBe('44444');
  });

  it('registro inexistente descarta o rascunho órfão e retorna false', async () => {
    setCurrentUUID('nao-existe');
    savePendingDraft({
      uuid: 'nao-existe',
      savedAt: Date.now(),
      iniciais: { uc: '33333' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
    });

    await expect(restoreLastRecord()).resolves.toBe(false);

    expect(readPendingDraft()).toBeNull();
    expect(state.currentUUID).toBe('');
  });

  it('clearPendingDraft respeita uuid e o limite savedAt <= upTo', () => {
    savePendingDraft({ uuid: 'u1', savedAt: 2000, iniciais: {}, retorno: {}, equipamentos: {} });

    clearPendingDraft('outro-uuid', 9999);
    expect(readPendingDraft()).toBeTruthy();

    clearPendingDraft('u1', 1000);
    expect(readPendingDraft()).toBeTruthy();

    clearPendingDraft('u1', 2000);
    expect(readPendingDraft()).toBeNull();
  });
});

describe('Cache de anexos — não reconverter nem reescrever inalterados', () => {
  beforeEach(prepareDom);

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearDB();
  });

  it('dois saves com a mesma foto não chamam a conversão de novo', async () => {
    const file = new File(['abc'], 'a.jpg', { type: 'image/jpeg' });
    state.attachments = [file];
    const spy = vi.spyOn(FileReader.prototype, 'readAsDataURL');

    await saveState();
    const callsAfterFirst = spy.mock.calls.length;
    expect(callsAfterFirst).toBe(1);

    await saveState();
    expect(spy.mock.calls.length).toBe(callsAfterFirst);
  });

  it('mudança só de texto grava com replaceAttachments:false e mantém anexos', async () => {
    state.attachments = [new File(['abc'], 'a.jpg', { type: 'image/jpeg' })];
    await saveState();
    const uuid = state.currentUUID;

    const spy = vi.spyOn(dbModule, 'saveRecordAtomic');
    document.getElementById('uc').value = '77777';
    await saveState();

    expect(spy).toHaveBeenCalled();
    expect(spy.mock.calls[0][3].replaceAttachments).toBe(false);
    expect(await getAttachmentsByUuid(uuid)).toHaveLength(1);
  });

  it('adicionar/remover foto grava com replaceAttachments:true', async () => {
    const fileA = new File(['aaa'], 'a.jpg', { type: 'image/jpeg' });
    const fileB = new File(['bbb'], 'b.jpg', { type: 'image/jpeg' });
    state.attachments = [fileA];
    await saveState();
    const uuid = state.currentUUID;

    const spy = vi.spyOn(dbModule, 'saveRecordAtomic');
    state.attachments = [fileA, fileB];
    await saveState();
    expect(spy.mock.calls.at(-1)[3].replaceAttachments).toBe(true);
    expect((await getAttachmentsByUuid(uuid)).map(a => a.name)).toEqual(['a.jpg', 'b.jpg']);

    state.attachments = [fileB];
    await saveState();
    expect(spy.mock.calls.at(-1)[3].replaceAttachments).toBe(true);
    expect((await getAttachmentsByUuid(uuid)).map(a => a.name)).toEqual(['b.jpg']);
  });

  it('registro legado sem attachmentsFingerprint força substituição e cria o campo', async () => {
    await saveDraft({
      uuid: 'legacy-fp',
      status: 'draft',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      iniciais: { uc: '11111', os: '22222' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
      attachmentCount: 1,
    });
    await saveAttachments('legacy-fp', [{ name: 'a.jpg', type: 'image/jpeg', data: btoa('ABC') }]);
    state.currentUUID = 'legacy-fp';
    state.attachments = [new File(['ABC'], 'a.jpg', { type: 'image/jpeg' })];

    const spy = vi.spyOn(dbModule, 'saveRecordAtomic');
    await saveState();

    expect(spy.mock.calls[0][3].replaceAttachments).toBe(true);
    const record = await getRecord('legacy-fp');
    expect(typeof record.attachmentsFingerprint).toBe('string');
    expect(record.attachmentsFingerprint.length).toBeGreaterThan(0);
    expect(await getAttachmentsByUuid('legacy-fp')).toHaveLength(1);
  });
});

describe('saveState retorna boolean', () => {
  beforeEach(prepareDom);

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearDB();
  });

  it('retorna true quando não há nada a salvar', async () => {
    state.iniciaisValido = false;

    await expect(saveState()).resolves.toBe(true);

    state.iniciaisValido = true;
    state.iniciais = {};
    document.getElementById('uc').value = '';
    document.getElementById('os').value = '';
    await expect(saveState()).resolves.toBe(true);
  });

  it('retorna true ao salvar com sucesso', async () => {
    await expect(saveState()).resolves.toBe(true);
    expect(state.currentUUID).toBeTruthy();
    expect(await getRecord(state.currentUUID)).toBeTruthy();
  });

  it('retorna false quando a leitura falha', async () => {
    vi.spyOn(dbModule, 'getRecord').mockRejectedValue(new Error('DB error'));

    await expect(saveState()).resolves.toBe(false);
  });

  it('retorna false quando saveRecordAtomic rejeita', async () => {
    vi.spyOn(dbModule, 'saveRecordAtomic').mockRejectedValue(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(saveState()).resolves.toBe(false);
    expect(DOM.toast.textContent).toContain('Não foi possível salvar');
  });

  it('flushPendingSave sem timer propaga a falha de um save em voo (sem timer agendado)', async () => {
    vi.spyOn(dbModule, 'saveRecordAtomic').mockRejectedValue(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    // Save direto (ex.: anexos/tipo de ordem) não agenda timer: o flush
    // chamado com o save ainda em voo não pode responder sucesso.
    const saving = saveState();
    const flushed = flushPendingSave();

    await expect(saving).resolves.toBe(false);
    await expect(flushed).resolves.toBe(false);
  });

  it('retorna false quando a quota grava só os dados sem anexos', async () => {
    state.attachments = [new File(['x'], 'a.jpg', { type: 'image/jpeg' })];
    failNextPutWithQuota();

    await expect(saveState()).resolves.toBe(false);
    expect(DOM.toast.textContent).toContain('Espaço insuficiente');
  });

  it('retorna false quando os anexos não são serializados', async () => {
    state.attachments = [new File(['x'], 'a.jpg', { type: 'image/jpeg' })];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(function () {
      this.onerror?.(new Error('reader failed'));
    });

    await expect(saveState()).resolves.toBe(false);
    expect(DOM.toast.textContent).toContain('Não foi possível salvar os anexos');
  });

  it('retorna false após conflito persistente nas 3 tentativas', async () => {
    const updatedAt = '2026-01-01T10:00:00.000Z';
    await saveDraft({
      uuid: 'conflict-1',
      status: 'draft',
      createdAt: updatedAt,
      updatedAt,
      iniciais: { uc: '11111', os: '22222' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
    });
    state.currentUUID = 'conflict-1';
    state._lastSeenUpdatedAt = updatedAt;
    vi.spyOn(dbModule, 'saveRecordAtomic').mockResolvedValue({
      conflict: true,
      current: { updatedAt: '2026-01-01T11:00:00.000Z' },
    });

    await expect(saveState()).resolves.toBe(false);
    expect(DOM.toast.textContent).toContain('outra aba');
  });

  it('retorna false quando o registro foi excluído em outra aba', async () => {
    await saveState();
    const uuid = state.currentUUID;
    await deleteRecord(uuid);

    await expect(saveState()).resolves.toBe(false);
    expect(DOM.toast.textContent).toContain('excluído em outra aba');
  });
});

describe('m2 — status com fingerprint desconhecido (falha de serialização)', () => {
  beforeEach(prepareDom);

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearDB();
  });

  it('mantém sent quando só os anexos não puderam ser comparados', async () => {
    await saveState();
    const uuid = state.currentUUID;
    const saved = await getRecord(uuid);

    // Registro legado: snapshot com attachments, mas sem attachmentsFingerprint.
    const legacy = {
      ...saved,
      status: 'sent',
      attachmentsFingerprint: undefined,
      sentData: {
        subject: 'x',
        sentAt: '2026-01-01T10:00:00.000Z',
        snapshot: {
          iniciais: saved.iniciais,
          retorno: saved.retorno,
          equipamentos: saved.equipamentos,
          attachments: 'fingerprint-antigo',
        },
      },
    };
    await saveDraft(legacy);
    state._lastSeenUpdatedAt = legacy.updatedAt;

    state.attachments = [new File(['novo'], 'novo.jpg', { type: 'image/jpeg' })];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(function () {
      this.onerror?.(new Error('reader failed'));
    });

    await expect(saveState()).resolves.toBe(false);

    const after = await getRecord(uuid);
    expect(after.status).toBe('sent');
  });
});

describe('#9 — identidade de anexos sobrevive ao ciclo salvar/restaurar', () => {
  beforeEach(prepareDom);

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearDB();
  });

  it('grava lastModified/source, restaura e reconhece o arquivo original como duplicado', async () => {
    const lastModified = 1700000000000;
    const original = new File(['abc'], 'a.jpg', { type: 'image/jpeg', lastModified });
    state.attachments = [original];
    await saveState();
    const uuid = state.currentUUID;
    const record = await getRecord(uuid);
    const [stored] = await getAttachmentsByUuid(uuid);

    expect(stored.lastModified).toBe(lastModified);
    expect(stored.source).toEqual({
      name: 'a.jpg',
      size: 3,
      type: 'image/jpeg',
      lastModified,
    });

    state.attachments = [];
    state.iniciais = {};
    state.currentUUID = '';
    await applyRecord(record);

    expect(state.attachments).toHaveLength(1);
    const restored = state.attachments[0];
    expect(restored.lastModified).toBe(lastModified);
    const reselected = new File(['abc'], 'a.jpg', { type: 'image/jpeg', lastModified });
    expect(isSameSourceSignature(reselected, getSourceSignature(restored))).toBe(true);
  });
});
