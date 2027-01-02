import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { renderRetorno, setRetornoData, handleTipoChange } from '../scripts/retornos.js';
import { DOM } from '../scripts/dom.js';
import { state } from '../scripts/state.js';
import { collectRetorno } from '../scripts/collectors.js';
import { composeEmail } from '../scripts/email.js';
import { createTestDOM } from './helpers/dom-fixture.js';

describe('retornos', () => {
  beforeEach(() => {
    createTestDOM({
      extraTipoOptions: [
        '<option value="DESLIG.PROG.MANUTENÇÃO">DESLIG.PROG.MANUTENÇÃO</option>',
        '<option value="INSPECAO UC CORTADA I30">INSPECAO UC CORTADA I30</option>',
        '<option value="AFERIÇÃO DE MEDIDOR">AFERIÇÃO DE MEDIDOR</option>',
        '<option value="AFERIÇÃO MEDIDOR CLIENTE LIVRE">AFERIÇÃO MEDIDOR CLIENTE LIVRE</option>',
        '<option value="TELEMEDIÇÃO MANUTENÇÃO">TELEMEDIÇÃO MANUTENÇÃO</option>',
        '<option value="TELEMEDIÇÃO MANUTENÇÃO CLIENTE LIVRE">TELEMEDIÇÃO MANUTENÇÃO CLIENTE LIVRE</option>',
        '<option value="TELEMEDIÇÃO MANUTENÇÃO LOTE">TELEMEDIÇÃO MANUTENÇÃO LOTE</option>',
      ],
    });
    state.lastTipoOrdem = '';
    state.retorno = {};
  });

  describe('renderRetorno', () => {
    it('should create a textarea with id descricao', () => {
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      renderRetorno();
      const textarea = document.getElementById('descricao');
      expect(textarea).toBeTruthy();
      expect(textarea.tagName).toBe('TEXTAREA');
    });

    it('should set data-required attribute on textarea', () => {
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      renderRetorno();
      const textarea = document.getElementById('descricao');
      expect(textarea.hasAttribute('data-required')).toBe(true);
    });

    it('should clear existing content before rendering', () => {
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      DOM.retornoCampos.innerHTML = '<div>old content</div>';
      DOM.revisaoCampos.innerHTML = '<div>old revisao</div>';
      renderRetorno();
      expect(DOM.retornoCampos.children.length).toBe(0);
      expect(DOM.revisaoCampos.children.length).toBe(1); // just the new field
    });

    it('should update retorno-desc with the current tipo label', () => {
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      renderRetorno();
      expect(DOM.retornoDesc.innerHTML).toContain('ADEQUACAO SMF');
    });

    it('should render a tipo label containing HTML as literal text (no XSS)', () => {
      const payload = '<img src=x onerror=alert(1)>';
      const opt = document.createElement('option');
      opt.value = 'ADEQUACAO SMF';
      opt.textContent = payload;
      DOM.tipoOrdem.appendChild(opt);
      opt.selected = true;

      renderRetorno();

      expect(DOM.retornoDesc.querySelector('img')).toBeNull();
      expect(DOM.retornoDesc.textContent).toContain(payload);
    });

    it('should show an em dash when no tipo is selected', () => {
      DOM.tipoOrdem.value = '';
      renderRetorno();
      expect(DOM.retornoDesc.textContent).toBe('—');
    });

    it('should create a label for the textarea', () => {
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      renderRetorno();
      const label = document.querySelector('label[for="descricao"]');
      expect(label).toBeTruthy();
      expect(label.textContent).toContain('Descrição');
    });
  });

  describe('collectRetorno', () => {
    it('should return empty object when no tipo is selected', () => {
      DOM.retornoCampos.innerHTML = '';
      const data = collectRetorno();
      expect(data).toEqual({});
    });

    it('should return descricao from textarea', () => {
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      renderRetorno();
      const textarea = document.getElementById('descricao');
      textarea.value = 'Test description';
      const data = collectRetorno();
      expect(data.descricao).toBe('Test description');
    });

    it('should return empty string when textarea is empty', () => {
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      renderRetorno();
      const data = collectRetorno();
      expect(data.descricao).toBe('');
    });

    it('should update state.retorno when collecting', () => {
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      renderRetorno();
      const textarea = document.getElementById('descricao');
      textarea.value = 'Test description';
      collectRetorno();
      expect(state.retorno.descricao).toBe('Test description');
    });
  });

  describe('setRetornoData', () => {
    it('should set descricao value on textarea', () => {
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      renderRetorno();
      setRetornoData({ descricao: 'Restored description' });
      const textarea = document.getElementById('descricao');
      expect(textarea.value).toBe('Restored description');
    });

    it('should not throw when data is null', () => {
      renderRetorno();
      expect(() => setRetornoData(null)).not.toThrow();
    });

    it('should not throw when data is undefined', () => {
      renderRetorno();
      expect(() => setRetornoData(undefined)).not.toThrow();
    });

    it('should set value to empty string when descricao is empty', () => {
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      renderRetorno();
      const textarea = document.getElementById('descricao');
      textarea.value = 'existing';
      setRetornoData({ descricao: '' });
      expect(textarea.value).toBe('');
    });
  });

  describe('handleTipoChange', () => {
    it('should update lastTipoOrdem when tipo changes', () => {
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      handleTipoChange();
      expect(state.lastTipoOrdem).toBe('ADEQUACAO SMF');
    });

    it('should clear retorno when tipo changes', () => {
      state.iniciaisValido = true;
      state.retorno = { descricao: 'old' };
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      handleTipoChange();
      // After tipo change, retorno is cleared then re-collected from DOM (empty fields)
      expect(state.retorno).toEqual({ descricao: '' });
    });

    it('should not change when tipo matches lastTipoOrdem', () => {
      state.lastTipoOrdem = 'ADEQUACAO SMF';
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      handleTipoChange();
      expect(state.lastTipoOrdem).toBe('ADEQUACAO SMF');
    });
  });

  describe('UC Cortada - layout lado-a-lado', () => {
    it('should render 8 fields for INSPECAO UC CORTADA I15', () => {
      DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I15';
      renderRetorno();
      const situacao = document.getElementById('situacao-cliente');
      const viavel = document.getElementById('viavel-retirar');
      const ramal = document.getElementById('ramal');
      const medicao = document.getElementById('medicao');
      const jump = document.getElementById('jump');
      const chaves = document.getElementById('chaves');
      const aplicadoToi = document.getElementById('aplicado-toi');
      const toi = document.getElementById('toi');
      expect(situacao).toBeTruthy();
      expect(viavel).toBeTruthy();
      expect(ramal).toBeTruthy();
      expect(medicao).toBeTruthy();
      expect(jump).toBeTruthy();
      expect(chaves).toBeTruthy();
      expect(aplicadoToi).toBeTruthy();
      expect(toi).toBeTruthy();
    });

    it('should render ramal and medicao in same flex row container', () => {
      DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I15';
      renderRetorno();
      const ramalGroup = document.querySelector('[data-field-nome="ramal"]');
      const medicaoGroup = document.querySelector('[data-field-nome="medicao"]');
      expect(ramalGroup.parentElement).toBe(medicaoGroup.parentElement);
      expect(ramalGroup.parentElement.classList.contains('flex')).toBe(true);
    });

    it('should render jump and chaves in same flex row container', () => {
      DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I15';
      renderRetorno();
      const jumpGroup = document.querySelector('[data-field-nome="jump"]');
      const chavesGroup = document.querySelector('[data-field-nome="chaves"]');
      expect(jumpGroup.parentElement).toBe(chavesGroup.parentElement);
      expect(jumpGroup.parentElement.classList.contains('flex')).toBe(true);
    });

    it('should render aplicado-toi and toi in same flex row container', () => {
      DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I15';
      renderRetorno();
      const aplicadoGroup = document.querySelector('[data-field-nome="aplicado-toi"]');
      const toiGroup = document.querySelector('[data-field-nome="toi"]');
      expect(aplicadoGroup.parentElement).toBe(toiGroup.parentElement);
      expect(aplicadoGroup.parentElement.classList.contains('flex')).toBe(true);
    });

    it('should render situacao-cliente alone (no flex container)', () => {
      DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I15';
      renderRetorno();
      const situacaoGroup = document.querySelector('[data-field-nome="situacao-cliente"]');
      expect(situacaoGroup.parentElement.classList.contains('flex')).toBe(false);
    });

    it('should have flex-1 class on fields sharing a row', () => {
      DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I15';
      renderRetorno();
      const ramalGroup = document.querySelector('[data-field-nome="ramal"]');
      const medicaoGroup = document.querySelector('[data-field-nome="medicao"]');
      expect(ramalGroup.classList.contains('flex-1')).toBe(true);
      expect(medicaoGroup.classList.contains('flex-1')).toBe(true);
    });
  });

  describe('UC Cortada - campo TOI condicional', () => {
    it('should render descricao field for UC Cortada', () => {
      DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I15';
      renderRetorno();
      const descricao = document.getElementById('descricao');
      expect(descricao).toBeTruthy();
      expect(descricao.tagName).toBe('TEXTAREA');
      expect(descricao.placeholder).toBe(' ');
    });

    it('should collect all visible UC Cortada field values via collectRetorno', () => {
      DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I15';
      renderRetorno();
      document.getElementById('situacao-cliente').value = 'CORTADO';
      document.getElementById('viavel-retirar').value = 'COM MUNK';
      document.getElementById('ramal').value = 'COM RAMAL';
      document.getElementById('medicao').value = 'COM MEDIÇÃO';
      document.getElementById('jump').value = 'COM JUMP';
      document.getElementById('chaves').value = 'COM CHAVE';
      document.getElementById('aplicado-toi').value = 'NAO';
      const data = collectRetorno();
      expect(data['situacao-cliente']).toBe('CORTADO');
      expect(data['viavel-retirar']).toBe('COM MUNK');
      expect(data['ramal']).toBe('COM RAMAL');
      expect(data['medicao']).toBe('COM MEDIÇÃO');
      expect(data['jump']).toBe('COM JUMP');
      expect(data['chaves']).toBe('COM CHAVE');
      expect(data['observacoes']).toBeUndefined();
      expect(data['toi']).toBeUndefined();
    });

    it('should include TOI in collectRetorno when visible', () => {
      DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I15';
      renderRetorno();
      document.getElementById('aplicado-toi').value = 'SIM';
      document.getElementById('aplicado-toi').dispatchEvent(new Event('change'));
      document.getElementById('toi').value = 'TOI-123';
      const data = collectRetorno();
      expect(data['toi']).toBe('TOI-123');
    });
  });

  describe('Condicionais multi-valor e negado', () => {
    describe('DESLIG.PROG.MANUTENÇÃO - campos', () => {
      it('should render only desligamento and descricao', () => {
        DOM.tipoOrdem.value = 'DESLIG.PROG.MANUTENÇÃO';
        renderRetorno();
        const grupos = DOM.retornoCampos.querySelectorAll('[data-field-nome]');
        expect(Array.from(grupos).map(group => group.dataset.fieldNome)).toEqual(['desligamento']);
        expect(document.getElementById('descricao').closest('#revisao-campos')).toBeTruthy();
        expect(document.getElementById('acesso_desligamento')).toBeNull();
      });

      it('should collect desligamento and descricao', () => {
        DOM.tipoOrdem.value = 'DESLIG.PROG.MANUTENÇÃO';
        renderRetorno();
        const deslig = document.getElementById('desligamento');
        deslig.value = 'SEM ACESSO';
        deslig.dispatchEvent(new Event('change'));
        document.getElementById('descricao').value = 'Sem acesso ao medidor';
        const data = collectRetorno();
        expect(data.desligamento).toBe('SEM ACESSO');
        expect(data.descricao).toBe('Sem acesso ao medidor');
        expect(data.acesso_desligamento).toBeUndefined();
      });
    });
  });

  describe('AFERICAO MEDIDOR - renderização', () => {
    it('should render apenas descricao para AFERIÇÃO DE MEDIDOR', () => {
      DOM.tipoOrdem.value = 'AFERIÇÃO DE MEDIDOR';
      renderRetorno();
      expect(document.getElementById('descricao')).toBeTruthy();
      expect(document.getElementById('medidor_afericao')).toBeNull();
      expect(document.getElementById('Motivo_cancel_afericao')).toBeNull();
      expect(document.getElementById('leitura_afericao')).toBeNull();
      expect(document.getElementById('toi_afericao')).toBeNull();
      const fields = document.querySelectorAll('[data-field-nome]');
      expect(fields.length).toBe(1);
    });

    it('should render apenas descricao para AFERIÇÃO MEDIDOR CLIENTE LIVRE', () => {
      DOM.tipoOrdem.value = 'AFERIÇÃO MEDIDOR CLIENTE LIVRE';
      renderRetorno();
      expect(document.getElementById('descricao')).toBeTruthy();
      expect(document.getElementById('medidor_afericao')).toBeNull();
      const fields = document.querySelectorAll('[data-field-nome]');
      expect(fields.length).toBe(1);
    });
  });

  describe('TELEMEDIÇÃO MANUTENÇÃO - renderização', () => {
    it('should render executado_telemedicao and descricao initially', () => {
      DOM.tipoOrdem.value = 'TELEMEDIÇÃO MANUTENÇÃO';
      renderRetorno();
      expect(document.getElementById('executado_telemedicao')).toBeTruthy();
      expect(document.getElementById('descricao')).toBeTruthy();
    });

    it('should hide conditional fields initially', () => {
      DOM.tipoOrdem.value = 'TELEMEDIÇÃO MANUTENÇÃO';
      renderRetorno();
      expect(
        document.querySelector('[data-field-nome="motivo_cancelamento_telemedicao"]').style.display
      ).toBe('none');
      expect(
        document.querySelector('[data-field-nome="descreva_problema_telemedicao"]').style.display
      ).toBe('none');
      expect(document.querySelector('[data-field-nome="atentende_com"]').style.display).toBe(
        'none'
      );
      expect(
        document.querySelector('[data-field-nome="realizado_telemedicao"]').style.display
      ).toBe('none');
    });

    it('should show motivo_cancelamento_telemedicao when executado_telemedicao = NAO', () => {
      DOM.tipoOrdem.value = 'TELEMEDIÇÃO MANUTENÇÃO';
      renderRetorno();
      const executado = document.getElementById('executado_telemedicao');
      executado.value = 'NAO';
      executado.dispatchEvent(new Event('change'));
      expect(
        document.querySelector('[data-field-nome="motivo_cancelamento_telemedicao"]').style.display
      ).toBe('');
    });

    it('should show atentende_com and realizado_telemedicao when executado_telemedicao = SIM', () => {
      DOM.tipoOrdem.value = 'TELEMEDIÇÃO MANUTENÇÃO';
      renderRetorno();
      const executado = document.getElementById('executado_telemedicao');
      executado.value = 'SIM';
      executado.dispatchEvent(new Event('change'));
      expect(document.querySelector('[data-field-nome="atentende_com"]').style.display).toBe('');
      expect(
        document.querySelector('[data-field-nome="realizado_telemedicao"]').style.display
      ).toBe('');
    });

    it('should show descreva_problema_telemedicao when motivo = SEM ACESSO', () => {
      DOM.tipoOrdem.value = 'TELEMEDIÇÃO MANUTENÇÃO';
      renderRetorno();
      const executado = document.getElementById('executado_telemedicao');
      executado.value = 'NAO';
      executado.dispatchEvent(new Event('change'));
      const motivo = document.getElementById('motivo_cancelamento_telemedicao');
      motivo.value = 'SEM ACESSO';
      motivo.dispatchEvent(new Event('change'));
      expect(
        document.querySelector('[data-field-nome="descreva_problema_telemedicao"]').style.display
      ).toBe('');
    });

    it('should show descreva_problema_telemedicao when motivo = OUTRO MOTIVO', () => {
      DOM.tipoOrdem.value = 'TELEMEDIÇÃO MANUTENÇÃO';
      renderRetorno();
      const executado = document.getElementById('executado_telemedicao');
      executado.value = 'NAO';
      executado.dispatchEvent(new Event('change'));
      const motivo = document.getElementById('motivo_cancelamento_telemedicao');
      motivo.value = 'OUTRO MOTIVO';
      motivo.dispatchEvent(new Event('change'));
      expect(
        document.querySelector('[data-field-nome="descreva_problema_telemedicao"]').style.display
      ).toBe('');
    });

    it('should hide descreva_problema_telemedicao when motivo = MEDICAO COM BY-PASS', () => {
      DOM.tipoOrdem.value = 'TELEMEDIÇÃO MANUTENÇÃO';
      renderRetorno();
      const executado = document.getElementById('executado_telemedicao');
      executado.value = 'NAO';
      executado.dispatchEvent(new Event('change'));
      const motivo = document.getElementById('motivo_cancelamento_telemedicao');
      motivo.value = 'MEDICAO COM BY-PASS';
      motivo.dispatchEvent(new Event('change'));
      expect(
        document.querySelector('[data-field-nome="descreva_problema_telemedicao"]').style.display
      ).toBe('none');
    });

    it('should render same fields for TELEMEDIÇÃO MANUTENÇÃO CLIENTE LIVRE', () => {
      DOM.tipoOrdem.value = 'TELEMEDIÇÃO MANUTENÇÃO CLIENTE LIVRE';
      renderRetorno();
      expect(document.getElementById('executado_telemedicao')).toBeTruthy();
      expect(document.getElementById('descricao')).toBeTruthy();
    });

    it('should render same fields for TELEMEDIÇÃO MANUTENÇÃO LOTE', () => {
      DOM.tipoOrdem.value = 'TELEMEDIÇÃO MANUTENÇÃO LOTE';
      renderRetorno();
      expect(document.getElementById('executado_telemedicao')).toBeTruthy();
      expect(document.getElementById('descricao')).toBeTruthy();
    });

    it('should collect visible fields but skip hidden ones', () => {
      DOM.tipoOrdem.value = 'TELEMEDIÇÃO MANUTENÇÃO';
      renderRetorno();
      const executado = document.getElementById('executado_telemedicao');
      executado.value = 'SIM';
      executado.dispatchEvent(new Event('change'));
      document.getElementById('atentende_com').value = 'João';
      document.getElementById('realizado_telemedicao').value = 'Troca de modem';
      const data = collectRetorno();
      expect(data.executado_telemedicao).toBe('SIM');
      expect(data.atentende_com).toBe('João');
      expect(data.realizado_telemedicao).toBe('Troca de modem');
      expect(data.motivo_cancelamento_telemedicao).toBeUndefined();
      expect(data.descreva_problema_telemedicao).toBeUndefined();
    });

    it('should keep descricao on its own row when conditional fields become visible', () => {
      DOM.tipoOrdem.value = 'TELEMEDIÇÃO MANUTENÇÃO';
      renderRetorno();
      const executado = document.getElementById('executado_telemedicao');
      executado.value = 'SIM';
      executado.dispatchEvent(new Event('change'));
      const descricaoGroup = document.querySelector('[data-field-nome="descricao"]');
      const realizadoGroup = document.querySelector('[data-field-nome="realizado_telemedicao"]');
      expect(descricaoGroup.parentElement).not.toBe(realizadoGroup.parentElement);
      expect(descricaoGroup.parentElement.classList.contains('flex')).toBe(false);
    });
  });

  describe('CORTE DE UC POR DEF TECNICO - renderização', () => {
    it('should render only descricao', () => {
      DOM.tipoOrdem.value = 'CORTE DE UC POR DEF TECNICO';
      renderRetorno();
      const grupos = DOM.retornoCampos.querySelectorAll('[data-field-nome]');
      expect(grupos.length).toBe(0);
      const revisaoGrupos = DOM.revisaoCampos.querySelectorAll('[data-field-nome]');
      expect(Array.from(revisaoGrupos).map(group => group.dataset.fieldNome)).toEqual([
        'descricao',
      ]);
      expect(document.getElementById('corte_por_defeito_tecnico')).toBeNull();
      expect(document.getElementById('motivo_cancelamento_corte_por_defeito_tecnico')).toBeNull();
      expect(document.getElementById('descreva_problema_corte_por_defeito_tecnico')).toBeNull();
    });

    it('should collect only descricao', () => {
      DOM.tipoOrdem.value = 'CORTE DE UC POR DEF TECNICO';
      renderRetorno();
      document.getElementById('descricao').value = 'Corte executado pela equipe';
      const data = collectRetorno();
      expect(data).toEqual({ descricao: 'Corte executado pela equipe' });
    });
  });

  describe('descrição na seção Revisão', () => {
    const RETORNO_INFO_TEXT =
      'A descrição do serviço está na seção Revisão. Preencha-a somente com informações adicionais.';

    it('should render descricao inside #revisao-campos for a tipo with other fields', () => {
      DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I15';
      renderRetorno();
      const textarea = document.getElementById('descricao');
      expect(textarea.closest('#revisao-campos')).toBe(DOM.revisaoCampos);
      expect(textarea.closest('[data-field-nome="descricao"]').parentElement.parentElement).toBe(
        DOM.revisaoCampos
      );
      expect(DOM.retornoCampos.querySelector('[data-field-nome="descricao"]')).toBeNull();
      expect(DOM.retornoInfo.classList.contains('hidden')).toBe(true);
    });

    it('should collect descricao from the Revisão field along with the other fields', () => {
      DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I15';
      renderRetorno();
      document.getElementById('situacao-cliente').value = 'CORTADO';
      document.getElementById('descricao').value = 'Corte efetuado';
      const data = collectRetorno();
      expect(data['situacao-cliente']).toBe('CORTADO');
      expect(data.descricao).toBe('Corte efetuado');
    });

    it('should show the info text when the retorno has only descricao', () => {
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      renderRetorno();
      expect(DOM.retornoInfo.classList.contains('hidden')).toBe(false);
      expect(DOM.retornoInfo.textContent.replace(/\s+/g, ' ').trim()).toBe(RETORNO_INFO_TEXT);
      expect(DOM.retornoCampos.children.length).toBe(0);
    });

    it('should show the info text for historical tipos with only descricao', () => {
      const opt = document.createElement('option');
      opt.value = 'DESLOCAMENTO DE SUBESTAÇÃO';
      opt.textContent = 'DESLOCAMENTO DE SUBESTAÇÃO';
      DOM.tipoOrdem.appendChild(opt);
      DOM.tipoOrdem.value = 'DESLOCAMENTO DE SUBESTAÇÃO';
      renderRetorno();
      expect(DOM.retornoInfo.classList.contains('hidden')).toBe(false);
      expect(document.getElementById('descricao').closest('#revisao-campos')).toBeTruthy();
      expect(DOM.retornoCampos.querySelector('[data-field-nome="descricao"]')).toBeNull();
      expect(DOM.retornoCampos.children.length).toBe(0);
    });

    it('should use the default descricao in Revisão (with the info text) for an unknown tipo', () => {
      const opt = document.createElement('option');
      opt.value = 'TIPO LEGADO DESCONHECIDO';
      opt.textContent = 'TIPO LEGADO DESCONHECIDO';
      DOM.tipoOrdem.appendChild(opt);
      DOM.tipoOrdem.value = 'TIPO LEGADO DESCONHECIDO';
      renderRetorno();
      expect(document.getElementById('descricao').closest('#revisao-campos')).toBe(
        DOM.revisaoCampos
      );
      expect(DOM.retornoCampos.querySelector('[data-field-nome="descricao"]')).toBeNull();
      expect(DOM.retornoInfo.classList.contains('hidden')).toBe(false);
    });

    it('should keep descricao when switching to a tipo with the same schema', () => {
      state.iniciaisValido = false;
      state.lastTipoOrdem = 'INSPECAO UC CORTADA I15';
      DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I15';
      renderRetorno();
      document.getElementById('situacao-cliente').value = 'CORTADO';
      document.getElementById('descricao').value = 'Corte efetuado';
      collectRetorno();

      DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I30';
      handleTipoChange();

      expect(state.retorno.descricao).toBe('Corte efetuado');
      expect(document.getElementById('descricao').value).toBe('Corte efetuado');
      expect(document.getElementById('descricao').closest('#revisao-campos')).toBe(
        DOM.revisaoCampos
      );
    });

    it('should keep descricao without toast when switching between tipos with the same schema in different arrays', () => {
      state.iniciaisValido = false;
      state.lastTipoOrdem = 'ADEQUACAO SMF';
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      renderRetorno();
      document.getElementById('descricao').value = 'Servico concluido';
      collectRetorno();

      DOM.tipoOrdem.value = 'AFERIÇÃO DE MEDIDOR';
      handleTipoChange();

      expect(state.retorno.descricao).toBe('Servico concluido');
      expect(document.getElementById('descricao').value).toBe('Servico concluido');
      expect(DOM.toast.textContent).toBe('');
    });

    it('should clear descricao and warn when switching to a tipo with a different schema', () => {
      state.iniciaisValido = false;
      state.lastTipoOrdem = 'INSPECAO UC CORTADA I15';
      DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I15';
      renderRetorno();
      document.getElementById('situacao-cliente').value = 'CORTADO';
      document.getElementById('descricao').value = 'Corte efetuado';
      collectRetorno();

      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      handleTipoChange();

      expect(document.getElementById('descricao').value).toBe('');
      expect(state.retorno.descricao).toBeUndefined();
      expect(DOM.toast.textContent).toContain('retorno anterior foi limpo');

      // Troca rápida de volta: continua vazia, sem ressuscitar o texto anterior.
      DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I30';
      handleTipoChange();
      expect(document.getElementById('descricao').value).toBe('');
      expect(state.retorno.descricao).toBeUndefined();
    });

    it('should keep a hidden (display:none) group value out of the collected data and the email', () => {
      DOM.tipoOrdem.value = 'TELEMEDIÇÃO MANUTENÇÃO';
      renderRetorno();
      const executado = document.getElementById('executado_telemedicao');
      executado.value = 'SIM';
      executado.dispatchEvent(new Event('change'));
      // Valor obsoleto num grupo oculto: não pode vazar para coleta/e-mail.
      document.getElementById('motivo_cancelamento_telemedicao').value = 'SEM ACESSO';
      document.getElementById('atentende_com').value = 'Carlos';
      document.getElementById('realizado_telemedicao').value = 'Troca realizada';
      document.getElementById('descricao').value = 'Modem trocado';

      const data = collectRetorno();
      expect(data.motivo_cancelamento_telemedicao).toBeUndefined();

      const body = composeEmail({
        iniciais: { 'tipo-ordem': 'TELEMEDIÇÃO MANUTENÇÃO' },
        retorno: data,
        equipamentos: {
          instaladoEquip: 'NAO',
          retiradoEquip: 'NAO',
          instalados: {},
          retirados: {},
        },
      });
      expect(body).not.toContain('SEM ACESSO');
      expect(body).toContain('MODEM TROCADO');
    });

    it('should hide the info text and clear both containers when no tipo is selected', () => {
      DOM.tipoOrdem.value = 'ADEQUACAO SMF';
      renderRetorno();
      DOM.tipoOrdem.value = '';
      renderRetorno();
      expect(DOM.retornoInfo.classList.contains('hidden')).toBe(true);
      expect(DOM.retornoCampos.children.length).toBe(0);
      expect(DOM.revisaoCampos.children.length).toBe(0);
      expect(DOM.retornoPlaceholder.style.display).toBe('');
    });
  });
});
