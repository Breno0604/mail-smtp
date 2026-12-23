// tests/matrix-fields-validation.test.js
// Matriz T05–T18: campos da Seção 1, retorno, equipamentos e anexos.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state, createDefaultEquipamentos } from '../scripts/state.js';
import { renderIniciais } from '../scripts/iniciais.js';
import { renderRetorno } from '../scripts/retornos.js';
import { validateSection, validateAll } from '../scripts/validation.js';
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
import { iniciaisFields, retornoFieldsByTipo } from '../scripts/fields.js';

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

  it('T05 OS aceita A12345, 12345, 1234567890, A123456789 e rejeita formatos inválidos', () => {
    fillSection1();
    ['A12345', '12345', '1234567890', 'A123456789'].forEach(os => {
      setValue('os', os);
      expect(validateSection(1), `os válida: ${os}`).toBe(true);
    });
    ['1234', '12345678901', '123a5', '1A2345', 'a12345'].forEach(os => {
      setValue('os', os);
      expect(validateSection(1), `os inválida: ${os}`).toBe(false);
    });
  });

  it('T06 descricao respeita mínimo 5 e máximo 2000 na Seção 3', () => {
    DOM.tipoOrdem.value = 'ADEQUACAO SMF';
    renderRetorno();
    const descricao = document.getElementById('descricao');
    [
      ['', false],
      ['    ', false],
      ['abcd', false],
      ['abcde', true],
      ['a'.repeat(2000), true],
      ['a'.repeat(2001), false],
    ].forEach(([value, expected]) => {
      descricao.value = value;
      expect(validateSection(3), `descricao (${value.length} chars)`).toBe(expected);
    });
  });

  it('T07 uc aceita 5-10 dígitos e rejeita curto, longo, letras e espaços', () => {
    fillSection1();
    ['12345', '1234567890'].forEach(uc => {
      setValue('uc', uc);
      expect(validateSection(1), `uc válida: ${uc}`).toBe(true);
    });
    ['1234', '12345678901', '12a45', ' 12345 '].forEach(uc => {
      setValue('uc', uc);
      expect(validateSection(1), `uc inválida: ${uc}`).toBe(false);
    });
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

  it('T12 coordenadas aceita 8 casas e rejeita formato/limites inválidos', () => {
    fillSection1();
    setValue('coordenadas', '-9.99999999,-99.99999999');
    expect(validateSection(1)).toBe(true);

    const invalid = [
      '-90.00000000,-38.4',
      '-3.123456789,-38.4',
      '3.1234,-38.4',
      '-3.1234, -38.4',
      '',
    ];
    invalid.forEach(value => {
      setValue('coordenadas', value);
      expect(validateSection(1), `coordenadas: ${value}`).toBe(false);
    });

    setValue('coordenadas', '3.1234,-38.4');
    validateSection(1);
    expect(document.querySelector('.coord-wrapper .field-error').textContent).toContain(
      'Formato inválido'
    );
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

  it('T15 nenhum campo usa tipo currency', () => {
    const allowed = new Set([
      'select',
      'number',
      'date',
      'time',
      'text',
      'textarea',
      'coordinates',
    ]);
    const allTypes = [
      ...iniciaisFields.map(field => field.tipo),
      ...Object.values(retornoFieldsByTipo)
        .flat()
        .map(field => field.tipo),
    ];
    expect(allTypes.length).toBeGreaterThan(0);
    expect(allTypes.every(tipo => allowed.has(tipo))).toBe(true);
    expect(allTypes).not.toContain('currency');
  });

  it('T16 limites de anexos, tamanho e rejeição de não-imagens', () => {
    state.attachments = [];
    expect(validateSection(4)).toBe(false);
    expect(document.getElementById('anexos-modal').classList.contains('hidden')).toBe(false);

    state.attachments = [smallFile('a.jpg'), smallFile('b.jpg')];
    expect(validateSection(4)).toBe(true);

    state.attachments = Array.from({ length: 12 }, (_, i) => smallFile(`f${i}.jpg`));
    expect(validateSection(4)).toBe(true);
    state.attachments = Array.from({ length: 13 }, (_, i) => smallFile(`f${i}.jpg`));
    expect(validateSection(4)).toBe(false);

    // 2 arquivos: com menos de 2 o modal de contagem dispara antes da checagem de tamanho.
    state.attachments = [
      smallFile('ok.jpg'),
      { name: 'big.jpg', size: 9 * 1024 * 1024, type: 'image/jpeg' },
    ];
    expect(validateSection(4)).toBe(false);
    expect(document.getElementById('error-msg').textContent).toContain('big.jpg');
  });

  it('T16 handleFileChange aceita imagens e PDFs, rejeita outros tipos e limita a 12 anexos', () => {
    state.attachments = [];
    handleFileChange(
      filesEvent([
        smallFile('foto.jpg'),
        new File(['pdf'], 'doc.pdf', { type: 'application/pdf' }),
        new File(['texto'], 'nota.txt', { type: 'text/plain' }),
      ])
    );
    expect(state.attachments).toHaveLength(2);
    expect(state.attachments.map(f => f.name)).toEqual(['foto.jpg', 'doc.pdf']);
    expect(document.getElementById('error-msg').textContent).toContain('ignorado');

    state.attachments = [];
    const files = Array.from({ length: 13 }, (_, i) => smallFile(`img${i}.jpg`));
    handleFileChange(filesEvent(files));
    expect(state.attachments).toHaveLength(12);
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

  it('T18 validateAll vazio mostra resumo e mantém modal de anexos oculto', () => {
    renderIniciais();
    expect(validateAll()).toBe(false);
    expect(document.getElementById('error-msg').textContent).toContain('campo(s) pendente(s)');
    expect(document.getElementById('anexos-modal').classList.contains('hidden')).toBe(true);
  });

  it('T18 campo condicional oculto toi não recebe erro no validateAll', () => {
    fillSection1({ 'tipo-ordem': 'INSPECAO UC CORTADA I15' });
    DOM.instaladoEquip.value = 'NAO';
    DOM.retiradoEquip.value = 'NAO';
    state.equipamentos.instaladoEquip = 'NAO';
    state.equipamentos.retiradoEquip = 'NAO';
    renderRetorno();
    setSelect('aplicado-toi', 'NAO');

    expect(validateAll()).toBe(false);
    const toi = document.getElementById('toi');
    expect(groupOf('toi').style.display).toBe('none');
    expect(toi.classList.contains('error')).toBe(false);
  });
});
