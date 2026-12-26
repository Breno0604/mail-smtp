import { describe, it, expect, beforeEach } from 'vitest';
import {
  state,
  setCurrentUUID,
  clearCurrentUUID,
  createDefaultEquipamentos,
} from '../scripts/state.js';

describe('state', () => {
  beforeEach(() => {
    state.currentUUID = '';
    localStorage.clear();
  });

  describe('setCurrentUUID', () => {
    it('should set UUID in state and localStorage', () => {
      setCurrentUUID('test-uuid-456');
      expect(state.currentUUID).toBe('test-uuid-456');
      expect(localStorage.getItem('currentUUID')).toBe('test-uuid-456');
    });
  });

  describe('clearCurrentUUID', () => {
    it('should clear UUID from state and localStorage', () => {
      state.currentUUID = 'test-uuid';
      localStorage.setItem('currentUUID', 'test-uuid');
      clearCurrentUUID();
      expect(state.currentUUID).toBe('');
      expect(localStorage.getItem('currentUUID')).toBeNull();
    });
  });

  describe('state.equipamentos structure', () => {
    it('should create control fields, equipment values and checkbox states', () => {
      const equipamentos = createDefaultEquipamentos();
      expect(equipamentos.instaladoEquip).toBe('');
      expect(equipamentos.retiradoEquip).toBe('');
      expect(equipamentos.instalados.medidor).toBe('');
      expect(equipamentos.instalados.tc_fase_a).toBe('');
      expect(equipamentos.retirados.medidor).toBe('');
      expect(equipamentos.retirados.tc_fase_a).toBe('');
      expect(equipamentos.checkboxes.instalados.medidor).toBe(false);
      expect(equipamentos.checkboxes.retirados.medidor).toBe(false);
    });
  });
});
