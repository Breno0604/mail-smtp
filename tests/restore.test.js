import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { applyRecord } from '../scripts/restore.js';
import { DOM } from '../scripts/dom.js';
import { state, createDefaultEquipamentos } from '../scripts/state.js';
import { saveState } from '../scripts/persistence.js';
import { getRecord } from '../scripts/db.js';
import { handleFileChange } from '../scripts/attachments.js';
import { showError } from '../scripts/ui.js';
import { createTestDOM } from './helpers/dom-fixture.js';

describe('restore', () => {
  beforeEach(() => {
    createTestDOM();

    // Reset state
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

  describe('applyRecord', () => {
    const sampleRecord = {
      uuid: 'restored-uuid-123',
      currentSection: 3,
      status: 'draft',
      iniciais: {
        uc: '99999',
        os: '88888',
        lider: 'ANDRE DE SOUSA CARVALHO',
        municipio: 'FORTALEZA',
        placa: 'RIE0D84',
        notificado: 'SIM',
        tipo_ordem: 'ADEQUACAO SMF',
        data: '2024-03-15',
        hora_inicio: '08:00',
        hora_fim: '17:00',
      },
      equipamentos: {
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
      },
      retorno: { descricao: 'Restored description' },
      lastTipoOrdem: 'ADEQUACAO SMF',
      tipoOrdem: 'ADEQUACAO SMF',
      attachments: [{ name: 'photo.jpg', type: 'image/jpeg', data: btoa('fake-image-data') }],
      createdAt: '2024-01-01T10:00:00.000Z',
    };

    it('should set currentUUID in state and localStorage', () => {
      applyRecord(sampleRecord);
      expect(state.currentUUID).toBe('restored-uuid-123');
      expect(localStorage.getItem('currentUUID')).toBe('restored-uuid-123');
    });

    it('should set iniciaisValido to true', () => {
      applyRecord(sampleRecord);
      expect(state.iniciaisValido).toBe(true);
      expect(document.documentElement.classList.contains('is-restoring')).toBe(false);
    });

    it('should restore equipamentos', () => {
      applyRecord(sampleRecord);
      expect(state.equipamentos).toEqual(sampleRecord.equipamentos);
    });

    it('should clear equipment control select errors on restore', () => {
      DOM.instaladoEquip.classList.add('error');
      DOM.retiradoEquip.classList.add('error');
      DOM.instaladoEquip.setAttribute('aria-invalid', 'true');

      applyRecord(sampleRecord);

      expect(DOM.instaladoEquip.classList.contains('error')).toBe(false);
      expect(DOM.retiradoEquip.classList.contains('error')).toBe(false);
      expect(DOM.instaladoEquip.hasAttribute('aria-invalid')).toBe(false);
    });

    it('should restore lastTipoOrdem', () => {
      applyRecord(sampleRecord);
      expect(state.lastTipoOrdem).toBe('ADEQUACAO SMF');
    });

    it('should restore iniciais data', () => {
      applyRecord(sampleRecord);
      // state.iniciais is now synced from DOM via collectIniciais(),
      // so it uses DOM field names (kebab-case) and includes all defined fields
      expect(state.iniciais.uc).toBe('99999');
      expect(state.iniciais.os).toBe('88888');
      expect(state.iniciais.lider).toBe('ANDRE DE SOUSA CARVALHO');
      expect(state.iniciais.municipio).toBe('FORTALEZA');
      expect(state.iniciais['tipo-ordem']).toBe('ADEQUACAO SMF');
    });

    it('should restore retorno data', () => {
      applyRecord(sampleRecord);
      expect(state.retorno).toEqual({ descricao: 'Restored description' });
    });

    it('should restore descricao into the Revisão field', () => {
      applyRecord(sampleRecord);
      const textarea = document.getElementById('descricao');
      expect(textarea.value).toBe('Restored description');
      expect(DOM.revisaoCampos.contains(textarea)).toBe(true);
      expect(DOM.retornoCampos.querySelector('[data-field-nome="descricao"]')).toBeNull();
    });

    it('should restore _createdAt', () => {
      applyRecord(sampleRecord);
      expect(state._createdAt).toBe('2024-01-01T10:00:00.000Z');
    });

    it('should restore attachments as File objects', () => {
      applyRecord(sampleRecord);
      expect(state.attachments).toHaveLength(1);
      expect(state.attachments[0]).toBeInstanceOf(File);
      expect(state.attachments[0].name).toBe('photo.jpg');
      expect(state.attachments[0].type).toBe('image/jpeg');
    });

    it('should set attachments to empty array when no attachments in record', () => {
      const recordWithoutAttachments = { ...sampleRecord, attachments: null };
      applyRecord(recordWithoutAttachments);
      expect(state.attachments).toEqual([]);
    });

    it('should restore iniciais field values in DOM', () => {
      applyRecord(sampleRecord);
      const uc = document.getElementById('uc');
      expect(uc.value).toBe('99999');
      const os = document.getElementById('os');
      expect(os.value).toBe('88888');
    });

    it('should restore tipoOrdem select value', () => {
      applyRecord(sampleRecord);
      expect(DOM.tipoOrdem.value).toBe('ADEQUACAO SMF');
    });

    // ── Bug 1: lastTipoOrdem must match record.tipoOrdem, not record.lastTipoOrdem ──

    it('should set lastTipoOrdem to record.tipoOrdem (not record.lastTipoOrdem)', () => {
      const record = {
        ...sampleRecord,
        tipoOrdem: 'CORTE POR FALTA DE PAGAMENTO',
        lastTipoOrdem: 'ADEQUACAO SMF', // stale value from a previous session
      };
      applyRecord(record);
      expect(state.lastTipoOrdem).toBe('CORTE POR FALTA DE PAGAMENTO');
    });

    it('should set lastTipoOrdem to empty string when record has no tipoOrdem', () => {
      const record = {
        ...sampleRecord,
        tipoOrdem: '',
        lastTipoOrdem: 'ADEQUACAO SMF',
      };
      applyRecord(record);
      expect(state.lastTipoOrdem).toBe('');
    });

    // ── Bug 4: state.retorno must sync with DOM after restore ──

    it('should fill equipamentos defaults when record has empty equipamentos object', async () => {
      await applyRecord({ ...sampleRecord, equipamentos: {} });
      expect(state.equipamentos).toEqual(createDefaultEquipamentos());
    });

    it('should merge partial equipamentos over defaults without throwing', async () => {
      const record = {
        ...sampleRecord,
        equipamentos: { instaladoEquip: 'SIM', instalados: { medidor: '321' } },
      };
      await applyRecord(record);
      const defaults = createDefaultEquipamentos();
      expect(state.equipamentos.instaladoEquip).toBe('SIM');
      expect(state.equipamentos.instalados.medidor).toBe('321');
      expect(state.equipamentos.instalados.conjunto).toBe(defaults.instalados.conjunto);
      expect(state.equipamentos.retirados).toEqual(defaults.retirados);
      expect(state.equipamentos.checkboxes).toEqual(defaults.checkboxes);
    });

    it('should synchronize state.retorno with DOM values after restore', () => {
      applyRecord(sampleRecord);
      // state.retorno must be consistent with what getRetornoData() returns from the DOM
      expect(state.retorno).toEqual(sampleRecord.retorno);
    });

    it('should clear retorno UI when switching from a record with tipo to one without tipo', async () => {
      await applyRecord(sampleRecord);
      expect(document.getElementById('descricao')).toBeTruthy();

      await applyRecord({
        uuid: 'restored-uuid-456',
        iniciais: { uc: '11111', os: '22222' },
        equipamentos: createDefaultEquipamentos(),
        retorno: {},
        attachments: [],
      });

      expect(DOM.tipoOrdem.value).toBe('');
      expect(state.lastTipoOrdem).toBe('');
      expect(DOM.retornoCampos.children.length).toBe(0);
      expect(DOM.revisaoCampos.children.length).toBe(0);
      expect(document.getElementById('descricao')).toBeNull();
      expect(DOM.retornoDesc.textContent).toBe('—');
      expect(DOM.retornoPlaceholder.style.display).toBe('');
      expect(state.retorno).toEqual({});
    });

    it('should render retorno from a legacy record that keeps the tipo only in iniciais["tipo-ordem"]', async () => {
      const legacyRecord = {
        uuid: 'legacy-uuid-789',
        iniciais: { uc: '55555', os: '66666', 'tipo-ordem': 'VISTORIA DA UC' },
        equipamentos: createDefaultEquipamentos(),
        retorno: { descricao: 'Vistoria concluida' },
        attachments: [],
      };

      await applyRecord(legacyRecord);

      expect(DOM.tipoOrdem.value).toBe('VISTORIA DA UC');
      expect(state.lastTipoOrdem).toBe('VISTORIA DA UC');
      const textarea = document.getElementById('descricao');
      expect(textarea).toBeTruthy();
      expect(textarea.value).toBe('Vistoria concluida');
      expect(state.retorno).toEqual({ descricao: 'Vistoria concluida' });

      await saveState();

      expect(state.retorno).toEqual({ descricao: 'Vistoria concluida' });
      const saved = await getRecord('legacy-uuid-789');
      expect(saved.retorno).toEqual({ descricao: 'Vistoria concluida' });
    });

    it('normaliza o legado notificado "NÃO" para "NAO" ao restaurar e persistir', async () => {
      const legacyRecord = {
        uuid: 'legacy-notificado',
        iniciais: { uc: '55555', os: '66666', notificado: 'NÃO' },
        equipamentos: createDefaultEquipamentos(),
        retorno: {},
        attachments: [],
      };

      await applyRecord(legacyRecord);

      const notificado = document.getElementById('notificado');
      expect(notificado.value).toBe('NAO');
      expect(Array.from(notificado.options).map(o => o.value)).not.toContain('NÃO');
      expect(state.iniciais.notificado).toBe('NAO');

      await saveState();
      const saved = await getRecord('legacy-notificado');
      expect(saved.iniciais.notificado).toBe('NAO');
    });

    it('não leva avisos de seleção nem o erro do topo do registro A para o registro B', async () => {
      const huge = {
        name: 'enorme.jpg',
        type: 'image/jpeg',
        size: 31 * 1024 * 1024,
        lastModified: 1,
      };
      handleFileChange({ target: { files: [huge] } });
      showError('3 arquivo(s) ignorado(s) — apenas imagens e PDFs são permitidos.');
      expect(DOM.anexosLimitWarning.classList.contains('hidden')).toBe(false);
      expect(DOM.errorMsg.style.display).toBe('block');

      await applyRecord({
        uuid: 'registro-b',
        iniciais: { uc: '11111', os: '22222' },
        equipamentos: createDefaultEquipamentos(),
        retorno: {},
        attachments: [],
      });

      expect(DOM.anexosLimitWarning.classList.contains('hidden')).toBe(true);
      expect(DOM.errorMsg.style.display).toBe('none');
      expect(DOM.errorMsg.textContent).toBe('');
    });
  });
});
