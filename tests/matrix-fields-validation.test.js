// tests/matrix-fields-validation.test.js
// Matriz T08–T11, T13, T14 e T17: cruzamentos entre validação, DOM e persistência.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state, createDefaultEquipamentos } from '../scripts/state.js';
import { renderIniciais } from '../scripts/iniciais.js';
import { renderRetorno } from '../scripts/retornos.js';
import { validateSection } from '../scripts/validation.js';
import {
  renderEquipamentos,
  toggleSectionVisibility,
  toggleFieldVisibility,
} from '../scripts/equipment.js';
import { handleFileChange } from '../scripts/attachments.js';
import { saveState } from '../scripts/persistence.js';
import { checkInitialPersistence } from '../scripts/app.js';
import { getAllRecords, deleteRecord } from '../scripts/db.js';
import { collectIniciais } from '../scripts/collectors.js';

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

async function clearDB() {
  const records = await getAllRecords();
  for (const record of records) {
    await deleteRecord(record.uuid);
  }
}

function fillSection1(overrides = {}) {
  renderIniciais();
  const values = {
    coordenadas: '-3.1245,-38.4156',
    lider: 'ANDRE DE SOUSA CARVALHO',
    parceiro: 'ANTONIO MAURIELLTON DE ARAUJO MARTINS',
    municipio: 'FORTALEZA',
    uc: '12345',
    os: '67890',
    notificado: 'SIM',
    placa: 'RIE0D84',
    data: '2024-03-15',
    hora_inicio: '08:00',
    hora_fim: '17:00',
    'tipo-ordem': 'ADEQUACAO SMF',
    ...overrides,
  };
  Object.entries(values).forEach(([name, value]) => {
    document.getElementById(name).value = value;
  });
  return values;
}

function setValue(name, value) {
  document.getElementById(name).value = value;
}

function setSelect(name, value) {
  const el = document.getElementById(name);
  el.value = value;
  el.dispatchEvent(new Event('change'));
  return el;
}

function setText(name, value) {
  const el = document.getElementById(name);
  el.value = value;
  el.dispatchEvent(new Event('input'));
  return el;
}

function groupOf(nome) {
  return DOM.retornoCampos.querySelector(`[data-field-nome="${nome}"]`);
}

function errorTextFor(nome) {
  const el = document.getElementById(nome);
  const span = el?.nextElementSibling?.classList.contains('field-error')
    ? el.nextElementSibling
    : el?.parentElement?.querySelector('.field-error');
  return span ? span.textContent : '';
}

function smallFile(name) {
  return new File(['x'], name, { type: 'image/jpeg' });
}

function filesEvent(files) {
  return { target: { files } };
}

function isoLocal(date) {
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

describe('matrix fields/validation', () => {
  beforeEach(() => {
    createTestDOM();
    resetState();
  });

  afterEach(async () => {
    await clearDB();
  });

  it('T08 qtd_medidor_bt exige inteiro positivo e tipo_medicao só aparece com COM MEDICAO', () => {
    DOM.tipoOrdem.value = 'LIGACAO NOVA MEDIA TENSAO';
    renderRetorno();
    setSelect('retorno_ligacao', 'VISTORIA');
    expect(groupOf('tipo_medicao').style.display).toBe('none');

    setSelect('status_medicao', 'COM MEDICAO');
    expect(groupOf('tipo_medicao').style.display).toBe('');

    setSelect('tipo_medicao', 'ACOPLADA');
    setSelect('obra', 'CONCLUIDA');
    setSelect('ponto_de_entrega', 'DE ACORDO');
    setSelect('medidor_bt', 'COM MEDIDOR BT');
    setSelect('acesso_medicao', 'REGULAR');
    setText('descricao', 'Descricao valida');

    const qtd = document.getElementById('qtd_medidor_bt');
    [
      ['2', true],
      ['0', false],
      ['-1', false],
      ['2.5', false],
      ['abc', false],
    ].forEach(([value, expected]) => {
      qtd.value = value;
      qtd.dispatchEvent(new Event('input'));
      expect(validateSection(3), `qtd_medidor_bt: ${value}`).toBe(expected);
    });
    expect(errorTextFor('qtd_medidor_bt')).toContain('Quantidade deve ser');
  });

  it('T09 equipamento numérico aceita apenas dígitos inteiros', () => {
    renderEquipamentos();
    DOM.instaladoEquip.value = 'SIM';
    DOM.retiradoEquip.value = 'NAO';
    state.equipamentos.retiradoEquip = 'NAO';
    toggleSectionVisibility('instalados');
    expect(state.equipamentos.instaladoEquip).toBe('SIM');
    toggleFieldVisibility('instalados', 'medidor', true);

    const input = document.querySelector('#campos-instalados input[type="number"]');
    input.value = '12';
    expect(validateSection(2)).toBe(true);

    ['1.5', '-2'].forEach(value => {
      input.value = value;
      expect(validateSection(2), `equipamento: ${value}`).toBe(false);
      if (input.value === value) {
        expect(input.classList.contains('error')).toBe(true);
      }
    });
  });

  it('T10 data local aceita hoje e ontem e rejeita amanhã', () => {
    fillSection1();
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);

    setValue('data', isoLocal(today));
    expect(validateSection(1)).toBe(true);
    setValue('data', isoLocal(yesterday));
    expect(validateSection(1)).toBe(true);
    setValue('data', isoLocal(tomorrow));
    expect(validateSection(1)).toBe(false);
    expect(errorTextFor('data')).toContain('Data não pode ser futura');
  });

  it('T11 horas valida formato HH:MM e igualdade por minutos', () => {
    fillSection1();
    const cases = [
      ['23:00', '01:00', true],
      ['08:00', '17:00', true],
      ['10:00', '10:00', false],
      ['8:00', '08:00', false],
      ['24:00', '01:00', false],
      ['08:00', '08:60', false],
    ];
    cases.forEach(([inicio, fim, expected]) => {
      setValue('hora_inicio', inicio);
      setValue('hora_fim', fim);
      expect(validateSection(1), `${inicio} -> ${fim}`).toBe(expected);
    });

    setValue('hora_inicio', '10:00');
    setValue('hora_fim', '10:00');
    validateSection(1);
    expect(errorTextFor('hora_fim')).toContain('Hora fim');

    setValue('hora_inicio', '24:00');
    setValue('hora_fim', '01:00');
    validateSection(1);
    expect(errorTextFor('hora_inicio')).toContain('Horário inválido');

    setValue('hora_inicio', '08:00');
    setValue('hora_fim', '08:60');
    validateSection(1);
    expect(errorTextFor('hora_fim')).toContain('Horário inválido');
  });

  it('T13 cada select obrigatório vazio reprova a Seção 1', () => {
    const validValues = {
      lider: 'ANDRE DE SOUSA CARVALHO',
      municipio: 'FORTALEZA',
      notificado: 'SIM',
      placa: 'RIE0D84',
      'tipo-ordem': 'ADEQUACAO SMF',
    };
    fillSection1();
    expect(validateSection(1)).toBe(true);
    Object.keys(validValues).forEach(name => {
      setValue(name, '');
      expect(validateSection(1), `${name} vazio`).toBe(false);
      setValue(name, validValues[name]);
    });
    expect(validateSection(1)).toBe(true);
  });

  it('T14 equipamentos exigem checkbox marcado e valor preenchido', () => {
    renderEquipamentos();
    DOM.instaladoEquip.value = 'SIM';
    DOM.retiradoEquip.value = 'NAO';
    state.equipamentos.retiradoEquip = 'NAO';
    toggleSectionVisibility('instalados');

    expect(validateSection(2)).toBe(false);
    expect(DOM.instaladoEquip.classList.contains('error')).toBe(true);

    toggleFieldVisibility('instalados', 'medidor', true);
    const medidor = document.querySelector('#campos-instalados [data-equip="medidor"] input');
    expect(validateSection(2)).toBe(false);

    medidor.value = '123';
    expect(validateSection(2)).toBe(true);

    toggleFieldVisibility('instalados', 'conjunto', true);
    const conjunto = document.querySelector('#campos-instalados [data-equip="conjunto"] input');
    expect(validateSection(2)).toBe(false);

    conjunto.value = '456';
    expect(validateSection(2)).toBe(true);
  });

  it('T17 anexos antes de UC+OS não são persistidos até checkInitialPersistence', async () => {
    renderIniciais();
    state.iniciaisValido = false;
    handleFileChange(filesEvent([smallFile('a.jpg'), smallFile('b.jpg')]));
    expect(state.attachments).toHaveLength(2);

    await saveState();
    expect(await getAllRecords()).toHaveLength(0);

    setValue('uc', '12345');
    setValue('os', '67890');
    collectIniciais();
    await checkInitialPersistence();

    const records = await getAllRecords();
    expect(records).toHaveLength(1);
    expect(records[0].uuid).toBe(state.currentUUID);
    expect(records[0].attachmentCount).toBe(2);
  });
});
