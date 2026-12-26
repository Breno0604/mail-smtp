// tests/gaps-edge-cases.test.js
// Testes de lacunas e casos de borda (G2–G12; G8 não se aplica)
// Cada bloco cobre um cenário isolado de falha ou borda.

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cacheDOM, DOM } from '../scripts/dom.js';
import { createTestDOM } from './helpers/dom-fixture.js';
import { state, setCurrentUUID, clearCurrentUUID } from '../scripts/state.js';
import { saveState, debouncedSave } from '../scripts/persistence.js';
import { getRecord, deleteRecord, saveAttachments } from '../scripts/db.js';
import { applyRecord } from '../scripts/restore.js';
import { resetForm } from '../scripts/reset.js';
import { renderIniciais } from '../scripts/iniciais.js';
import { renderRetorno, setRetornoData, handleTipoChange } from '../scripts/retornos.js';
import { renderEquipamentos } from '../scripts/equipment.js';
import { generateUUID } from '../scripts/uuid.js';
import { updateLivePreview, composeEmail } from '../scripts/email.js';
import { INPUT_CLASS, SELECT_CLASS } from '../scripts/styles.js';
import { iniciaisFields } from '../scripts/fields.js';
import * as dbModule from '../scripts/db.js';
import * as collectors from '../scripts/collectors.js';
import { createDefaultEquipamentos } from '../scripts/state.js';
import { failNextPutWithQuota } from './helpers/idb-failure.js';

// ─────────────────────────────────────────────────────────────────────────────
// G2: QuotaExceededError em saveState()
// ─────────────────────────────────────────────────────────────────────────────

describe('G2: saveState QuotaExceededError', () => {
  beforeEach(() => {
    createTestDOM();

    state.iniciais = {};
    state.equipamentos = createDefaultEquipamentos();
    state.attachments = [];
    state.lastTipoOrdem = '';
    state.iniciaisValido = false;
    state.currentUUID = '';
    state.retorno = {};
    state._createdAt = null;
    localStorage.clear();

    // Adicionar campos iniciais
    renderIniciais();
    const uc = document.getElementById('uc');
    if (uc) uc.value = '11111';
    const os = document.getElementById('os');
    if (os) os.value = '22222';
    state.iniciaisValido = true;

    // Preencher campos necessários
    iniciaisFields.forEach(f => {
      const el = document.getElementById(f.nome);
      if (el && !el.value) el.value = 'teste';
    });
  });

  it('should save the form without attachments when the real transaction exceeds quota', async () => {
    state.attachments = [new File(['x'], 'a.jpg', { type: 'image/jpeg' })];
    failNextPutWithQuota();

    await expect(saveState()).resolves.toBeUndefined();

    expect(state.currentUUID).toBeTruthy();
    const record = await getRecord(state.currentUUID);
    expect(record).toBeTruthy();
    expect(record.attachmentCount).toBe(0);
    expect(DOM.toast.textContent).toContain('Espaço insuficiente');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// G3: handleTipoChange guard clause
// ─────────────────────────────────────────────────────────────────────────────

describe('G3: handleTipoChange guard clause', () => {
  beforeEach(() => {
    createTestDOM();
    state.iniciais = {};
    state.retorno = {};
    state.lastTipoOrdem = '';
    localStorage.clear();
  });

  it('should return early when tipo equals lastTipoOrdem (no-op)', () => {
    // Configurar como se já estivesse no mesmo tipo
    DOM.tipoOrdem.value = 'ADEQUACAO SMF';
    state.lastTipoOrdem = 'ADEQUACAO SMF';
    state.retorno = { descricao: 'dado existente' };

    // Espiar saveState
    const saveSpy = vi.spyOn(dbModule, 'saveDraft');

    handleTipoChange();

    // saveDraft não deve ser chamado (saveState retorna cedo)
    expect(saveSpy).not.toHaveBeenCalled();
    saveSpy.mockRestore();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// G4: applyRecord migration fallback (v3 fallback)
// ─────────────────────────────────────────────────────────────────────────────

describe('G4: applyRecord attachment migration fallback', () => {
  beforeEach(() => {
    createTestDOM();
    localStorage.clear();
    state.iniciais = {};
    state.equipamentos = createDefaultEquipamentos();
    state.attachments = [];
    state.retorno = {};
    state.lastTipoOrdem = '';
    state._createdAt = null;
  });

  it('rejeita quando getAttachmentsByUuid falha, sem mutar o estado atual', async () => {
    const spy = vi.spyOn(dbModule, 'getAttachmentsByUuid').mockRejectedValue(new Error('DB error'));
    const keepFile = new File(['x'], 'keep.jpg', { type: 'image/jpeg' });
    state.attachments = [keepFile];
    state.iniciais = { uc: 'KEEP' };
    state.currentUUID = 'keep-uuid';

    const record = {
      uuid: 'test-uuid-fallback',
      tipoOrdem: 'CORTE POR FALTA DE PAGAMENTO',
      iniciais: { uc: '11111', os: '22222', 'tipo-ordem': 'CORTE POR FALTA DE PAGAMENTO' },
      retorno: { situacao_corte: 'CLIENTE CORTADO' },
      equipamentos: [],
      attachmentCount: 2, // gatilho para buscar no store v3
      createdAt: new Date().toISOString(),
    };

    await expect(applyRecord(record)).rejects.toThrow('DB error');

    // Nada foi aplicado: o formulário atual permanece como estava.
    expect(state.attachments).toEqual([keepFile]);
    expect(state.currentUUID).toBe('keep-uuid');
    expect(state.iniciais).toEqual({ uc: 'KEEP' });

    spy.mockRestore();
  });

  it('rejeita quando a conversão de anexo legado inline falha, sem mutar estado', async () => {
    const keepFile = new File(['x'], 'keep.jpg', { type: 'image/jpeg' });
    state.attachments = [keepFile];
    state.currentUUID = 'keep-uuid';

    await expect(
      applyRecord({
        uuid: 'bad-legacy',
        iniciais: { uc: '11111', os: '22222' },
        retorno: {},
        equipamentos: {},
        attachments: [{ name: 'x.jpg', type: 'image/jpeg', data: '%%%' }],
        createdAt: new Date().toISOString(),
      })
    ).rejects.toThrow();

    expect(state.attachments).toEqual([keepFile]);
    expect(state.currentUUID).toBe('keep-uuid');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// G5: generateUUID fallback (crypto.randomUUID ausente)
// ─────────────────────────────────────────────────────────────────────────────

describe('G5: generateUUID fallback path', () => {
  it('should generate valid UUID when crypto.randomUUID is available', () => {
    const uuid = generateUUID();
    expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  });

  it('should generate valid UUID using fallback when crypto.randomUUID is undefined', () => {
    const originalRandomUUID = crypto.randomUUID;
    crypto.randomUUID = undefined;
    try {
      const uuid = generateUUID();
      expect(uuid).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      );
      expect(uuid.length).toBe(36);
    } finally {
      crypto.randomUUID = originalRandomUUID;
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// G6: resolveCreatedAt failure path
// ─────────────────────────────────────────────────────────────────────────────

describe('G6: resolveCreatedAt failure fallback', () => {
  beforeEach(() => {
    createTestDOM();
    state.iniciais = {};
    state.equipamentos = createDefaultEquipamentos();
    state.attachments = [];
    state.lastTipoOrdem = '';
    state.iniciaisValido = false;
    state.currentUUID = '';
    state.retorno = {};
    state._createdAt = null;
    localStorage.clear();
  });

  it('não grava nada quando getRecord falha (sem degradar metadados)', async () => {
    renderIniciais();
    const uc = document.getElementById('uc');
    if (uc) uc.value = '11111';
    const os = document.getElementById('os');
    if (os) os.value = '22222';
    state.iniciaisValido = true;
    iniciaisFields.forEach(f => {
      const el = document.getElementById(f.nome);
      if (el && !el.value) el.value = 'teste';
    });

    const getSpy = vi.spyOn(dbModule, 'getRecord').mockRejectedValue(new Error('DB error'));
    const saveSpy = vi.spyOn(dbModule, 'saveRecordAtomic');
    DOM.toast.textContent = '';

    await expect(saveState()).resolves.toBeUndefined();

    expect(saveSpy).not.toHaveBeenCalled();
    expect(state._createdAt).toBeNull();
    expect(DOM.toast.textContent).toContain('Não foi possível salvar');

    getSpy.mockRestore();
    saveSpy.mockRestore();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// G7: serializeAndSaveAttachments with empty files
// ─────────────────────────────────────────────────────────────────────────────

describe('G7: empty attachments save', () => {
  beforeEach(() => {
    createTestDOM();
    state.iniciais = {};
    state.equipamentos = createDefaultEquipamentos();
    state.attachments = [];
    state.lastTipoOrdem = '';
    state.iniciaisValido = false;
    state.currentUUID = '';
    state.retorno = {};
    state._createdAt = null;
    localStorage.clear();
  });

  it('should save empty attachments list correctly', async () => {
    renderIniciais();
    const uc = document.getElementById('uc');
    if (uc) uc.value = '11111';
    const os = document.getElementById('os');
    if (os) os.value = '22222';
    state.iniciaisValido = true;
    state.attachments = [];
    iniciaisFields.forEach(f => {
      const el = document.getElementById(f.nome);
      if (el && !el.value) el.value = 'teste';
    });

    const saveAttSpy = vi.spyOn(dbModule, 'saveRecordAtomic');

    await saveState();

    // saveRecordAtomic deve ser chamado com array vazio de anexos
    expect(saveAttSpy).toHaveBeenCalled();
    expect(saveAttSpy.mock.calls[0][2]).toEqual([]);

    saveAttSpy.mockRestore();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// G9: updateLivePreview atualiza o DOM corretamente
// ─────────────────────────────────────────────────────────────────────────────

describe('G9: updateLivePreview DOM update', () => {
  beforeEach(() => {
    createTestDOM();
    state.iniciais = {};
    state.equipamentos = createDefaultEquipamentos();
    state.retorno = {};
    state.attachments = [];
    localStorage.clear();
    renderIniciais();
  });

  it('should update previewCorpo textContent with composeEmail output', () => {
    // Preencher state
    state.iniciais = {
      uc: '99999',
      os: '88888',
      'tipo-ordem': 'ADEQUACAO SMF',
      coordenadas: '',
      lider: '',
      parceiro: '',
      municipio: '',
      notificado: '',
      placa: '',
      data: '',
      hora_inicio: '',
      hora_fim: '',
    };
    DOM.tipoOrdem.value = 'ADEQUACAO SMF';

    updateLivePreview();

    // Preview deve conter os dados do state
    expect(DOM.previewCorpo.textContent).not.toBe('—');
    expect(DOM.previewCorpo.textContent).toContain('UC:');
    expect(DOM.previewCorpo.textContent).toContain('99999');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// G10: styles.js constantes
// ─────────────────────────────────────────────────────────────────────────────

describe('G10: styles.js constants', () => {
  it('INPUT_CLASS should be a non-empty string', () => {
    expect(typeof INPUT_CLASS).toBe('string');
    expect(INPUT_CLASS.length).toBeGreaterThan(0);
    expect(INPUT_CLASS).toContain('w-full');
  });

  it('SELECT_CLASS should include INPUT_CLASS', () => {
    expect(SELECT_CLASS).toContain(INPUT_CLASS);
    expect(SELECT_CLASS).toContain('py-3');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// G11: resetForm preview consistency
// ─────────────────────────────────────────────────────────────────────────────

describe('G11: resetForm preview state', () => {
  beforeEach(() => {
    createTestDOM();
    state.iniciais = {};
    state.equipamentos = createDefaultEquipamentos();
    state.attachments = [];
    state.retorno = {};
    state.lastTipoOrdem = '';
    state.iniciaisValido = false;
    state.currentUUID = '';
    state._createdAt = null;
    localStorage.clear();
    renderIniciais();
  });

  it('should generate full template with placeholder values after reset', () => {
    // Primeiro preencher e atualizar preview
    state.iniciais = { uc: '11111', os: '22222', 'tipo-ordem': '' };
    updateLivePreview();
    expect(DOM.previewCorpo.textContent).toContain('11111');

    // Reset
    resetForm();

    // resetForm() chama updateLivePreview() ao final (linha 52 do reset.js),
    // que gera o template completo com placeholders "—" para campos vazios.
    // O preview NUNCA é literalmente "—" — mostra o corpo formatado.
    expect(DOM.previewCorpo.textContent).not.toBe('—');
    expect(DOM.previewCorpo.textContent).toContain('COORDENADAS:');
    expect(DOM.previewCorpo.textContent).toContain('TECNICOS:');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// G12: cacheDOM com elementos faltando
// ─────────────────────────────────────────────────────────────────────────────

describe('G12: cacheDOM resilience', () => {
  it('should not throw when DOM elements are missing', () => {
    document.body.innerHTML = '<div id="iniciais-campos"></div>';
    expect(() => cacheDOM()).not.toThrow();
    // Elementos ausentes: document.getElementById retorna null, não undefined
    expect(DOM.btnEnviar).toBeNull();
  });
});
