// tests/matrix-conditionals.test.js
// Matriz T19–T29: campos condicionais de retorno e de equipamentos.
import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state, createDefaultEquipamentos } from '../scripts/state.js';
import { renderRetorno, handleTipoChange } from '../scripts/retornos.js';
import { updateLivePreview } from '../scripts/email.js';
import { updateFilledClass } from '../scripts/filled-state.js';
import {
  renderEquipamentos,
  toggleSectionVisibility,
  toggleFieldVisibility,
  updateFieldValue,
} from '../scripts/equipment.js';

function resetState() {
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
}

function groupOf(nome) {
  return DOM.retornoCampos.querySelector(`[data-field-nome="${nome}"]`);
}

function setSelect(nome, value) {
  const el = document.getElementById(nome);
  el.value = value;
  el.dispatchEvent(new Event('change'));
  return el;
}

function setText(nome, value) {
  const el = document.getElementById(nome);
  el.value = value;
  el.dispatchEvent(new Event('input'));
  return el;
}

function typeField(nome, value) {
  const el = setText(nome, value);
  // No navegador, o listener global de app.js chama updateFilledClass no input.
  updateFilledClass(el);
  return el;
}

function syncTipo() {
  state.iniciais = { ...state.iniciais, 'tipo-ordem': DOM.tipoOrdem.value };
}

function renderTipo(tipo) {
  DOM.tipoOrdem.value = tipo;
  state.lastTipoOrdem = tipo;
  renderRetorno();
  syncTipo();
}

function expectHidden(nome) {
  expect(groupOf(nome).style.display, `${nome} oculto`).toBe('none');
  expect(state.retorno[nome], `${nome} fora do estado`).toBeUndefined();
}

function expectVisible(nome) {
  expect(groupOf(nome).style.display, `${nome} visível`).toBe('');
}

describe('matrix conditionals', () => {
  beforeEach(() => {
    createTestDOM({
      extraTipoOptions: [
        '<option value="INSPECAO UC CORTADA I30">INSPECAO UC CORTADA I30</option>',
        '<option value="TELEMEDIÇÃO MANUTENÇÃO">TELEMEDIÇÃO MANUTENÇÃO</option>',
        '<option value="TELEMEDIÇÃO MANUTENÇÃO CLIENTE LIVRE">TELEMEDIÇÃO MANUTENÇÃO CLIENTE LIVRE</option>',
        '<option value="TELEMEDIÇÃO MANUTENÇÃO LOTE">TELEMEDIÇÃO MANUTENÇÃO LOTE</option>',
        '<option value="LIGACAO NOVA MT - CLIENTE LIVRE">LIGACAO NOVA MT - CLIENTE LIVRE</option>',
      ],
    });
    resetState();
  });

  it('T19 condicionais começam ocultos em I15 e TELEMEDIÇÃO', () => {
    renderTipo('INSPECAO UC CORTADA I15');
    expectHidden('toi');
    setSelect('aplicado-toi', 'NAO');
    expectHidden('toi');

    renderTipo('TELEMEDIÇÃO MANUTENÇÃO');
    expectHidden('motivo_cancelamento_telemedicao');
    expectHidden('atentende_com');
    expectHidden('realizado_telemedicao');
    expectHidden('descreva_problema_telemedicao');
  });

  it('T20 ocultar toi limpa DOM, estado, erro e is-filled sem ressuscitar ao reexibir', () => {
    renderTipo('INSPECAO UC CORTADA I15');
    setSelect('aplicado-toi', 'SIM');
    expectVisible('toi');

    const toi = typeField('toi', '999');
    expect(state.retorno.toi).toBe('999');
    expect(toi.classList.contains('is-filled')).toBe(true);
    toi.classList.add('error');

    setSelect('aplicado-toi', 'NAO');
    expect(groupOf('toi').style.display).toBe('none');
    expect(toi.value).toBe('');
    expect(toi.classList.contains('error')).toBe(false);
    expect(toi.classList.contains('is-filled')).toBe(false);
    expect(state.retorno.toi).toBeUndefined();

    updateLivePreview();
    expect(DOM.previewCorpo.textContent).not.toContain('999');
    expect(DOM.previewCorpo.textContent).not.toMatch(/\{[^}]+\}/);

    setSelect('aplicado-toi', 'SIM');
    expectVisible('toi');
    expect(toi.value).toBe('');
    expect(state.retorno.toi).toBeUndefined();
    updateLivePreview();
    expect(DOM.previewCorpo.textContent).not.toContain('999');
  });

  it('T21 cascata LIGACAO NOVA alterna ramos e limpa o estado dos ocultos', () => {
    renderTipo('LIGACAO NOVA MEDIA TENSAO');
    setSelect('retorno_ligacao', 'VISTORIA + LIGAÇÃO');
    setSelect('obra', 'CONCLUIDA');
    setSelect('ligacao', 'CONCLUIDA');
    setSelect('status_medicao', 'COM MEDICAO');
    expectVisible('tipo_medicao');
    setSelect('tipo_medicao', 'ACOPLADA');
    setSelect('ponto_de_entrega', 'DE ACORDO');
    setText('tombamento', 'ABC1234');
    setSelect('medidor_bt', 'COM MEDIDOR BT');
    expectVisible('qtd_medidor_bt');
    setText('qtd_medidor_bt', '2');
    setSelect('acesso_medicao', 'IRREGULAR');
    expectVisible('acesso_ponto_de_entrega');
    setText('acesso_ponto_de_entrega', 'MURO ALTO');
    setText('descricao', 'Descricao valida');

    setSelect('retorno_ligacao', 'LIGAÇÃO');
    [
      'obra',
      'tipo_medicao',
      'status_medicao',
      'ponto_de_entrega',
      'medidor_bt',
      'qtd_medidor_bt',
      'acesso_medicao',
      'acesso_ponto_de_entrega',
    ].forEach(expectHidden);
    expectVisible('ligacao');
    expectVisible('tombamento');
    expect(state.retorno.ligacao).toBe('CONCLUIDA');
    expect(state.retorno.tombamento).toBe('ABC1234');

    setSelect('retorno_ligacao', 'VISTORIA');
    expectHidden('ligacao');
    expectHidden('tombamento');
    expectVisible('obra');
    expectVisible('status_medicao');
    expectHidden('tipo_medicao');
  });

  it('T22 limpar retorno_ligacao remove obra do estado e da revisão', () => {
    renderTipo('LIGACAO NOVA MEDIA TENSAO');
    setSelect('retorno_ligacao', 'VISTORIA');
    setSelect('obra', 'CONCLUIDA');

    updateLivePreview();
    expect(DOM.previewCorpo.textContent).toContain('OBRA CONCLUIDA');

    setSelect('retorno_ligacao', '');
    expect(state.retorno.obra).toBeUndefined();

    updateLivePreview();
    expect(DOM.previewCorpo.textContent).not.toContain('OBRA');
    expect(DOM.previewCorpo.textContent).not.toContain('CONCLUIDA');
    expect(DOM.previewCorpo.textContent).not.toMatch(/\{[^}]+\}/);
  });

  it('T23 TELEMEDIÇÃO alterna ramos SIM/NAO limpando condicionais ocultos', () => {
    renderTipo('TELEMEDIÇÃO MANUTENÇÃO');
    setSelect('executado_telemedicao', 'SIM');
    setText('atentende_com', 'João');
    setText('realizado_telemedicao', 'Troca');

    setSelect('executado_telemedicao', 'NAO');
    expectHidden('atentende_com');
    expectHidden('realizado_telemedicao');
    expectVisible('motivo_cancelamento_telemedicao');

    setSelect('motivo_cancelamento_telemedicao', 'SEM ACESSO');
    expectVisible('descreva_problema_telemedicao');
    setText('descreva_problema_telemedicao', 'Portao fechado');

    setSelect('motivo_cancelamento_telemedicao', 'MEDICAO COM BY-PASS');
    expectHidden('descreva_problema_telemedicao');
  });

  it('T24 troca I15 para I30 preserva retorno; schema diferente limpa e avisa', () => {
    renderTipo('INSPECAO UC CORTADA I15');
    setSelect('situacao-cliente', 'CORTADO');
    setSelect('aplicado-toi', 'SIM');
    setText('toi', '123');
    setText('descricao', 'Texto valido');

    DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I30';
    handleTipoChange();
    syncTipo();

    expect(state.retorno['situacao-cliente']).toBe('CORTADO');
    expect(state.retorno.toi).toBe('123');
    expect(document.getElementById('situacao-cliente').value).toBe('CORTADO');
    expect(document.getElementById('situacao-cliente').classList.contains('is-filled')).toBe(true);
    expect(document.getElementById('aplicado-toi').classList.contains('is-filled')).toBe(true);
    expectVisible('toi');
    expect(document.getElementById('toi').value).toBe('123');
    expect(document.getElementById('toi').classList.contains('is-filled')).toBe(true);

    DOM.tipoOrdem.value = 'LIGACAO NOVA MEDIA TENSAO';
    handleTipoChange();

    expect(state.retorno).toEqual({});
    expect(DOM.toast.textContent).toContain('retorno anterior foi limpo');
  });

  it('T24 troca TELEMEDIÇÃO para LOTE preserva retorno', () => {
    renderTipo('TELEMEDIÇÃO MANUTENÇÃO');
    setSelect('executado_telemedicao', 'SIM');
    setText('atentende_com', 'Carlos');
    setText('realizado_telemedicao', 'Troca realizada');
    setText('descricao', 'Descricao valida');

    DOM.tipoOrdem.value = 'TELEMEDIÇÃO MANUTENÇÃO LOTE';
    handleTipoChange();

    expect(state.retorno.atentende_com).toBe('Carlos');
    expect(state.retorno.realizado_telemedicao).toBe('Troca realizada');
    expect(document.getElementById('atentende_com').value).toBe('Carlos');
    expectVisible('atentende_com');
  });

  it('T25 tipo-ordem vazio mostra placeholder e limpa retorno', () => {
    renderTipo('INSPECAO UC CORTADA I15');
    setText('descricao', 'Texto valido');

    DOM.tipoOrdem.value = '';
    handleTipoChange();

    expect(document.getElementById('retorno-placeholder').style.display).toBe('');
    expect(document.getElementById('retorno-campos').innerHTML).toBe('');
    expect(state.retorno).toEqual({});
  });

  it('T26 equipamentos NAO limpa seção e voltar para SIM não restaura valores', () => {
    renderEquipamentos();
    setEquipSection('instalados', 'SIM');
    toggleFieldVisibility('instalados', 'medidor', true);
    fillEquip('instalados', 'medidor', '5');

    setEquipSection('instalados', 'NAO');
    const checkbox = document.querySelector('[data-tipo="instalados"][data-equip="medidor"]');
    expect(checkbox.checked).toBe(false);
    expect(document.querySelector('#campos-instalados input')).toBeNull();
    expect(state.equipamentos.instalados.medidor).toBe('');

    setEquipSection('instalados', 'SIM');
    expect(document.querySelector('#campos-instalados input')).toBeNull();
    expect(state.equipamentos.instalados.medidor).toBe('');
  });

  it('T27 equipamentos Selecione limpa seção como NAO', () => {
    renderEquipamentos();
    setEquipSection('instalados', 'SIM');
    toggleFieldVisibility('instalados', 'medidor', true);
    fillEquip('instalados', 'medidor', '5');

    setEquipSection('instalados', '');
    const section = document.getElementById('sec-equip-instalados');
    const checkbox = document.querySelector('[data-tipo="instalados"][data-equip="medidor"]');
    expect(section.classList.contains('hidden')).toBe(true);
    expect(checkbox.checked).toBe(false);
    expect(document.querySelector('#campos-instalados input')).toBeNull();
    expect(state.equipamentos.instalados.medidor).toBe('');
    expect(state.equipamentos.checkboxes.instalados.medidor).toBe(false);

    setEquipSection('instalados', 'SIM');
    expect(document.querySelector('#campos-instalados input')).toBeNull();
    expect(state.equipamentos.instalados.medidor).toBe('');
  });

  it('T28 desmarcar checkbox limpa valor e remarcar volta vazio', () => {
    renderEquipamentos();
    setEquipSection('instalados', 'SIM');
    toggleFieldVisibility('instalados', 'medidor', true);
    fillEquip('instalados', 'medidor', '7');

    toggleFieldVisibility('instalados', 'medidor', false);
    expect(state.equipamentos.instalados.medidor).toBe('');
    expect(document.querySelector('#campos-instalados [data-equip="medidor"]')).toBeNull();

    toggleFieldVisibility('instalados', 'medidor', true);
    const input = document.querySelector('#campos-instalados [data-equip="medidor"] input');
    expect(input).toBeTruthy();
    expect(input.value).toBe('');
  });

  it('T29 reexibir condicional não ressuscita valor antigo', () => {
    renderTipo('TELEMEDIÇÃO MANUTENÇÃO');
    setSelect('executado_telemedicao', 'NAO');
    setSelect('motivo_cancelamento_telemedicao', 'SEM ACESSO');
    const descreva = typeField('descreva_problema_telemedicao', 'Portao fechado');

    setSelect('executado_telemedicao', 'SIM');
    expectHidden('descreva_problema_telemedicao');

    setSelect('executado_telemedicao', 'NAO');
    setSelect('motivo_cancelamento_telemedicao', 'SEM ACESSO');
    expectVisible('descreva_problema_telemedicao');
    expect(descreva.value).toBe('');
    expect(descreva.classList.contains('is-filled')).toBe(false);
    expect(state.retorno.descreva_problema_telemedicao).toBeUndefined();

    updateLivePreview();
    expect(DOM.previewCorpo.textContent).not.toContain('Portao fechado');
  });

  function setEquipSection(tipo, value) {
    const select = document.getElementById(
      tipo === 'instalados' ? 'instalado-equip' : 'retirado-equip'
    );
    select.value = value;
    toggleSectionVisibility(tipo);
  }

  function fillEquip(tipo, key, value) {
    const input = document.querySelector(`#campos-${tipo} [data-equip="${key}"] input`);
    input.value = value;
    updateFieldValue(tipo, key, value);
    return input;
  }
});
