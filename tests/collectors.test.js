// tests/collectors.test.js
// collectIniciais e collectRetorno têm cobertura própria em iniciais.test.js e retornos.test.js.
import { describe, it, expect, beforeEach } from 'vitest';
import { collectAllData, collectEquipamentos } from '../scripts/collectors.js';
import { createTestDOM } from './helpers/dom-fixture.js';
import { state, createDefaultEquipamentos } from '../scripts/state.js';

describe('collectors', () => {
  beforeEach(() => {
    createTestDOM();

    state.iniciais = {};
    state.retorno = {};
    state.equipamentos = createDefaultEquipamentos();
    state.equipamentos.instaladoEquip = 'NAO';
    state.equipamentos.retiradoEquip = 'NAO';
    state.attachments = [];
  });

  describe('collectEquipamentos', () => {
    it('should collect equipment fields from DOM and update state', () => {
      document.getElementById('instalado-equip').value = 'SIM';

      const camposInstalados = document.getElementById('campos-instalados');
      const fieldDiv = document.createElement('div');
      fieldDiv.setAttribute('data-equip', 'medidor');
      fieldDiv.innerHTML =
        '<input type="number" data-tipo="instalados" data-equip="medidor" value="12345">';
      camposInstalados.appendChild(fieldDiv);

      const result = collectEquipamentos();

      expect(result.instaladoEquip).toBe('SIM');
      expect(result.instalados.medidor).toBe('12345');
    });
  });

  describe('collectAllData', () => {
    it('should return all data from state (single source of truth)', () => {
      state.iniciais = { uc: '12345', os: '67890' };
      state.equipamentos = createDefaultEquipamentos();
      state.equipamentos.instaladoEquip = 'SIM';
      state.equipamentos.retiradoEquip = 'NAO';
      state.equipamentos.instalados.medidor = '12345';
      state.equipamentos.checkboxes.instalados.medidor = true;
      state.retorno = { situacao_corte: 'CLIENTE CORTADO' };
      state.attachments = [new File(['test'], 'test.jpg', { type: 'image/jpeg' })];
      state.iniciais['tipo-ordem'] = 'CORTE POR FALTA DE PAGAMENTO';

      const result = collectAllData();

      expect(result.iniciais.uc).toBe('12345');
      expect(result.iniciais.os).toBe('67890');
      expect(result.equipamentos.instaladoEquip).toBe('SIM');
      expect(result.equipamentos.instalados.medidor).toBe('12345');
      expect(result.attachments).toHaveLength(1);
      expect(result.tipoOrdem).toBe('CORTE POR FALTA DE PAGAMENTO');
      expect(state.iniciais.uc).toBe('12345');
      expect(state.equipamentos.instaladoEquip).toBe('SIM');
    });
  });
});
