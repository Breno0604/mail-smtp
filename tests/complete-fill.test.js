import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DOM } from '../scripts/dom.js';
import { createTestDOM } from './helpers/dom-fixture.js';
import { state, createDefaultEquipamentos } from '../scripts/state.js';
import { saveState } from '../scripts/persistence.js';
import { getRecord, getAllRecords, deleteRecord } from '../scripts/db.js';
import { applyRecord } from '../scripts/restore.js';
import { resetForm } from '../scripts/reset.js';
import { renderIniciais } from '../scripts/iniciais.js';
import { renderRetorno } from '../scripts/retornos.js';
import { renderEquipamentos } from '../scripts/equipment.js';
import { collectEquipamentos, collectIniciais } from '../scripts/collectors.js';

/**
 * Testes de preenchimento completo e persistência
 * Cenários realistas de uso: fechar/reabrir, novo registro abandonado, etc.
 */
describe('complete fill persistence', () => {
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

  afterEach(async () => {
    const all = await getAllRecords();
    for (const r of all) {
      await deleteRecord(r.uuid);
    }
  });

  // CENÁRIO 1: Preencher tudo → fechar → reabrir → alterar → verificar
  it('should persist all data after complete fill, close, reopen, and edit', async () => {
    // ═══ STEP 1: Complete fill ═══
    renderIniciais();
    document.getElementById('uc').value = '11111';
    document.getElementById('os').value = '22222';
    document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
    document.getElementById('parceiro').value = 'JOSE DOGIVAN DA SILVA';
    document.getElementById('municipio').value = 'FORTALEZA';
    document.getElementById('notificado').value = 'SIM';
    document.getElementById('placa').value = 'RIE0D84';
    document.getElementById('data').value = '2024-03-15';
    document.getElementById('hora_inicio').value = '08:00';
    document.getElementById('hora_fim').value = '17:00';
    DOM.tipoOrdem.value = 'CORTE POR FALTA DE PAGAMENTO';
    renderRetorno();
    document.getElementById('situacao_corte').value = 'CLIENTE CORTADO';

    state.equipamentos = {
      instaladoEquip: 'SIM',
      retiradoEquip: 'SIM',
      instalados: {
        medidor: '111',
        conjunto: '',
        display: '',
        tc_fase_a: '',
        tc_fase_b: '',
        tc_fase_c: '',
        tp_fase_a: '',
        tp_fase_b: '',
        tp_fase_c: '',
      },
      retirados: {
        medidor: '',
        conjunto: '',
        display: '222',
        tc_fase_a: '',
        tc_fase_b: '',
        tc_fase_c: '',
        tp_fase_a: '',
        tp_fase_b: '',
        tp_fase_c: '',
      },
      checkboxes: {
        instalados: {
          medidor: true,
          conjunto: false,
          display: false,
          tc_fase_a: false,
          tc_fase_b: false,
          tc_fase_c: false,
          tp_fase_a: false,
          tp_fase_b: false,
          tp_fase_c: false,
        },
        retirados: {
          medidor: false,
          conjunto: false,
          display: true,
          tc_fase_a: false,
          tc_fase_b: false,
          tc_fase_c: false,
          tp_fase_a: false,
          tp_fase_b: false,
          tp_fase_c: false,
        },
      },
    };
    renderEquipamentos();
    document.getElementById('instalado-equip').value = 'SIM';
    document.getElementById('retirado-equip').value = 'SIM';

    state.iniciaisValido = true;
    await saveState();
    const uuid = state.currentUUID;

    // ═══ STEP 2: Simulate close (reset form) ═══
    resetForm();
    expect(state.currentUUID).toBe('');
    expect(state.iniciais).not.toEqual({});
    expect(state.iniciais.uc).toBe('');
    expect(state.iniciais.os).toBe('');

    // ═══ STEP 3: Reopen (restore) ═══
    const record = await getRecord(uuid);
    await applyRecord(record);

    expect(state.iniciais.uc).toBe('11111');
    expect(state.iniciais.os).toBe('22222');
    expect(state.iniciais.lider).toBe('ANDRE DE SOUSA CARVALHO');
    expect(state.retorno.situacao_corte).toBe('CLIENTE CORTADO');
    expect(state.equipamentos.instaladoEquip).toBe('SIM');
    expect(state.equipamentos.instalados.medidor).toBe('111');

    // ═══ STEP 4: Edit some fields ═══
    document.getElementById('uc').value = '99999';
    document.getElementById('lider').value = 'CARLOS CRISTIANO DO NASCIMENTO SILVA';
    document.getElementById('situacao_corte').value = 'CLIENTE VISITADO CONTA PAGA';

    // Add new equipment
    state.equipamentos.instalados.tc_fase_a = '333';
    state.equipamentos.checkboxes.instalados.tc_fase_a = true;
    renderEquipamentos();
    collectEquipamentos();

    await saveState();

    // ═══ STEP 5: Verify changes persisted ═══
    const updatedRecord = await getRecord(uuid);
    expect(updatedRecord.iniciais.uc).toBe('99999');
    expect(updatedRecord.iniciais.os).toBe('22222'); // unchanged
    expect(updatedRecord.iniciais.lider).toBe('CARLOS CRISTIANO DO NASCIMENTO SILVA');
    expect(updatedRecord.retorno.situacao_corte).toBe('CLIENTE VISITADO CONTA PAGA');
    expect(updatedRecord.equipamentos.instalados.medidor).toBe('111');
    expect(updatedRecord.equipamentos.instalados.tc_fase_a).toBe('333');
  });

  // CENÁRIO 2: Novo registro → sair sem salvar → reabrir → verificar
  it('should not create ghost record when abandoning new record', async () => {
    // ═══ STEP 1: Create and save Record A ═══
    renderIniciais();
    document.getElementById('uc').value = '11111';
    document.getElementById('os').value = '22222';
    state.iniciaisValido = true;
    await saveState();
    const uuidA = state.currentUUID;

    // ═══ STEP 2: Start new record (click "Novo") ═══
    resetForm();
    renderIniciais();

    // User starts filling but doesn't save
    document.getElementById('uc').value = '99999';
    document.getElementById('os').value = '88888';

    // ═══ STEP 3: Verify no ghost record created ═══
    const allRecords = await getAllRecords();
    expect(allRecords.length).toBe(1); // Only Record A exists
    expect(allRecords[0].uuid).toBe(uuidA);

    // ═══ STEP 4: Reopen Record A ═══
    const recordA = await getRecord(uuidA);
    await applyRecord(recordA);

    expect(state.iniciais.uc).toBe('11111');
    expect(state.iniciais.os).toBe('22222');
    expect(state.currentUUID).toBe(uuidA);

    // ═══ STEP 5: Edit Record A ═══
    document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
    await saveState();

    const updatedA = await getRecord(uuidA);
    expect(updatedA.iniciais.lider).toBe('ANDRE DE SOUSA CARVALHO');
    expect(updatedA.iniciais.uc).toBe('11111'); // unchanged
  });

  it('should persist cleared field', async () => {
    renderIniciais();
    document.getElementById('uc').value = '11111';
    document.getElementById('os').value = '22222';
    document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
    state.iniciaisValido = true;
    await saveState();
    const uuid = state.currentUUID;

    // Restore and clear lider
    const record = await getRecord(uuid);
    await applyRecord(record);
    document.getElementById('lider').value = '';
    await saveState();

    const updated = await getRecord(uuid);
    expect(updated.iniciais.lider).toBe('');
    expect(updated.iniciais.uc).toBe('11111'); // unchanged
  });

  it('should persist fields with special characters', async () => {
    renderIniciais();
    document.getElementById('uc').value = '11111';
    document.getElementById('os').value = 'OS-2024/123';
    // Sync state from DOM
    collectIniciais();
    state.iniciaisValido = true;
    await saveState();
    const uuid = state.currentUUID;

    resetForm();
    const record = await getRecord(uuid);
    await applyRecord(record);

    expect(state.iniciais.os).toBe('OS-2024/123');
  });

  it('should update preview after restore', async () => {
    renderIniciais();
    document.getElementById('uc').value = '11111';
    document.getElementById('os').value = '22222';
    document.getElementById('lider').value = 'ANDRE DE SOUSA CARVALHO';
    state.iniciaisValido = true;
    await saveState();
    const uuid = state.currentUUID;

    resetForm();
    const record = await getRecord(uuid);
    await applyRecord(record);

    expect(DOM.previewCorpo.textContent).toContain('11111');
    expect(DOM.previewCorpo.textContent).toContain('ANDRE DE SOUSA CARVALHO');
    expect(DOM.previewCorpo.textContent).not.toContain('—');
    expect(DOM.previewCorpo.textContent).not.toContain('(NAO PREENCHIDO)');
    expect(DOM.emailPreview.classList.contains('hidden')).toBe(false);
  });
});
