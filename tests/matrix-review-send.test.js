// tests/matrix-review-send.test.js
// Matriz T01–T04 e T30–T39: revisão, envio, persistência e sidebar.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state, createDefaultEquipamentos, setCurrentUUID } from '../scripts/state.js';
import { renderIniciais } from '../scripts/iniciais.js';
import { renderRetorno } from '../scripts/retornos.js';
import { validateSection, validateAll } from '../scripts/validation.js';
import {
  composeEmail,
  applyRetornoTemplate,
  updateLivePreview,
  matchCondition,
} from '../scripts/email.js';
import { fingerprintAttachments } from '../scripts/utils.js';
import { collectAllData, collectIniciais } from '../scripts/collectors.js';
import { applyRecord } from '../scripts/restore.js';
import { saveState, debouncedSave } from '../scripts/persistence.js';
import { checkInitialPersistence } from '../scripts/app.js';
import { saveDraft, getRecord, getAllRecords, deleteRecord } from '../scripts/db.js';
import { renderSidebar } from '../scripts/sidebar.js';
import { removeFile } from '../scripts/attachments.js';

const TELEMEDICAO = 'TELEMEDIÇÃO MANUTENÇÃO';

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

function equipNAO() {
  DOM.instaladoEquip.value = 'NAO';
  DOM.retiradoEquip.value = 'NAO';
  state.equipamentos.instaladoEquip = 'NAO';
  state.equipamentos.retiradoEquip = 'NAO';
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

function groupOf(nome) {
  return DOM.retornoCampos.querySelector(`[data-field-nome="${nome}"]`);
}

function syncTipo() {
  state.iniciais = { ...state.iniciais, 'tipo-ordem': DOM.tipoOrdem.value };
}

function emailData(tipo, retorno, iniciaisExtra = {}) {
  return {
    iniciais: { 'tipo-ordem': tipo, ...iniciaisExtra },
    equipamentos: { instaladoEquip: 'NAO', retiradoEquip: 'NAO', instalados: {}, retirados: {} },
    retorno,
  };
}

function smallFile(name) {
  return new File(['x'], name, { type: 'image/jpeg' });
}

describe('matrix review/send', () => {
  beforeEach(() => {
    createTestDOM({
      extraTipoOptions: [
        `<option value="${TELEMEDICAO}">${TELEMEDICAO}</option>`,
        '<option value="TELEMEDIÇÃO MANUTENÇÃO LOTE">TELEMEDIÇÃO MANUTENÇÃO LOTE</option>',
      ],
    });
    resetState();
  });

  afterEach(async () => {
    await clearDB();
  });

  it('T01 fluxo feliz ADEQUACAO SMF valida e compõe o email', () => {
    fillSection1();
    equipNAO();
    state.attachments = [smallFile('a.jpg'), smallFile('b.jpg')];
    renderRetorno();
    setText('descricao', 'Descricao valida');

    expect(validateAll()).toBe(true);

    const body = composeEmail(collectAllData());
    expect(body).toContain('TIPO: ADEQUACAO SMF');
    expect(body).toContain('TECNICOS:');
    expect(body).toContain('DATA: 15/03/2024 08:00 AS 17:00');
    expect(body).toContain('DESCRICAO VALIDA');
  });

  it('T01 checkInitialPersistence cria registro após UC+OS com fake-indexeddb', async () => {
    renderIniciais();
    document.getElementById('uc').value = '12345';
    document.getElementById('os').value = '67890';
    state.iniciais.uc = '12345';
    state.iniciais.os = '67890';
    state.iniciaisValido = false;

    await checkInitialPersistence();

    const records = await getAllRecords();
    expect(records).toHaveLength(1);
    expect(records[0].uuid).toBe(state.currentUUID);
  });

  it('T02 LIGACAO NOVA VISTORIA + LIGAÇÃO completo valida e compõe os blocos do ramo', () => {
    DOM.tipoOrdem.value = 'LIGACAO NOVA MEDIA TENSAO';
    renderRetorno();
    syncTipo();
    setSelect('retorno_ligacao', 'VISTORIA + LIGAÇÃO');
    setSelect('obra', 'CONCLUIDA');
    setSelect('ligacao', 'CONCLUIDA');
    setSelect('status_medicao', 'COM MEDICAO');
    setSelect('tipo_medicao', 'ACOPLADA');
    setSelect('ponto_de_entrega', 'DE ACORDO');
    setText('tombamento', 'ABC1234');
    setSelect('medidor_bt', 'COM MEDIDOR BT');
    setText('qtd_medidor_bt', '2');
    setSelect('acesso_medicao', 'IRREGULAR');
    setText('acesso_ponto_de_entrega', 'MURO ALTO');
    setText('descricao', 'Descricao valida');

    expect(validateSection(3)).toBe(true);

    const body = composeEmail(collectAllData());
    expect(body).toContain('EXECUTADO: VISTORIA + LIGACAO');
    expect(body).toContain('LIGACAO CONCLUIDA');
    expect(body).toContain('TOMBAMENTO: ABC1234');
    expect(body).toContain('OBRA CONCLUIDA');
    expect(body).toContain('COM MEDICAO ACOPLADO NO LOCAL');
    expect(body).toContain('PONTO DE ENTREGA DE ACORDO COM PROJETO');
    expect(body).toContain('COM 2 MEDIDOR DE BT');
    expect(body).toContain('ACESSO A MEDICAO IRREGULAR DEVIDO MURO ALTO');
    expect(body).not.toContain('SEM MEDICAO NO LOCAL');
    expect(body).not.toContain('SEM MEDIDOR DE BT');
    expect(body).not.toContain('LIGACAO NAO CONCLUIDA');
  });

  it('T03 TELEMEDIÇÃO SIM e NAO compõem os blocos corretos via composeEmail', () => {
    const sim = composeEmail(
      emailData(TELEMEDICAO, {
        executado_telemedicao: 'SIM',
        atentende_com: 'Carlos',
        realizado_telemedicao: 'Troca realizada',
        descricao: 'Concluido',
      })
    );
    expect(sim).toContain('EXECUTADO: SIM');
    expect(sim).toContain('ATENDENTE:');
    expect(sim).toContain('REALIZADO:');

    const naoAcesso = composeEmail(
      emailData(TELEMEDICAO, {
        executado_telemedicao: 'NAO',
        motivo_cancelamento_telemedicao: 'SEM ACESSO',
        descreva_problema_telemedicao: 'Portao fechado',
        descricao: 'Nao executado',
      })
    );
    expect(naoAcesso).toContain('EXECUTADO: NAO');
    expect(naoAcesso).toContain('MOTIVO:');
    expect(naoAcesso).toContain('PROBLEMA:');

    const naoBypass = composeEmail(
      emailData(TELEMEDICAO, {
        executado_telemedicao: 'NAO',
        motivo_cancelamento_telemedicao: 'MEDICAO COM BY-PASS',
        descricao: 'Nao executado',
      })
    );
    expect(naoBypass).toContain('MOTIVO:');
    expect(naoBypass).not.toContain('PROBLEMA:');
  });

  it('T03 UI TELEMEDIÇÃO NAO mostra motivo e oculta atentende_com', () => {
    DOM.tipoOrdem.value = TELEMEDICAO;
    renderRetorno();

    setSelect('executado_telemedicao', 'NAO');

    expect(groupOf('motivo_cancelamento_telemedicao').style.display).toBe('');
    expect(groupOf('atentende_com').style.display).toBe('none');
  });

  it('T04 applyRecord restaura registro legado DESLOCAMENTO DE SUBESTAÇÃO', async () => {
    const record = {
      uuid: 'legacy-1',
      status: 'draft',
      tipoOrdem: 'DESLOCAMENTO DE SUBESTAÇÃO',
      iniciais: {},
      retorno: { descricao: 'legado' },
      equipamentos: createDefaultEquipamentos(),
      attachments: [],
      createdAt: '2024-01-01T10:00:00.000Z',
      updatedAt: '2024-01-01T10:00:00.000Z',
    };

    await applyRecord(record);

    expect(DOM.tipoOrdem.value).toBe('DESLOCAMENTO DE SUBESTAÇÃO');
    expect(document.getElementById('descricao').value).toBe('legado');
    updateLivePreview();
    expect(DOM.previewCorpo.textContent).toContain('LEGADO');
  });

  it('T30 revisão vazia mostra travessões e nenhum placeholder cru', () => {
    updateLivePreview();

    const preview = DOM.previewCorpo.textContent;
    expect(preview).toContain('TIPO: —');
    expect(preview).toContain('COORDENADAS: —');
    expect(preview).toContain('TECNICOS: —');
    expect(preview).not.toMatch(/\{[^}]+\}/);
  });

  it('T31 placeholders ausentes viram (nao preenchido) e nunca ficam crus', () => {
    const result = applyRetornoTemplate('INSPECAO UC CORTADA I15', { retorno: {} });
    expect(result).not.toMatch(/\{[^}]+\}/);
    expect(result).toContain('(nao preenchido)');

    const body = composeEmail(emailData('INSPECAO UC CORTADA I15', {}));
    expect(body).toContain('(NAO PREENCHIDO)');
    expect(body).not.toMatch(/\{[^}]+\}/);

    const ligacao = applyRetornoTemplate('LIGACAO NOVA MEDIA TENSAO', {
      retorno: { retorno_ligacao: 'LIGAÇÃO', ligacao: 'CONCLUIDA' },
    });
    expect(ligacao).not.toContain('TOMBAMENTO:');
  });

  it('T31 matchCondition suporta negado, diferenteDe com campo ausente e array AND', () => {
    expect(
      matchCondition({ campo: 'x', valor: 'SIM', negado: true }, { retorno: { x: 'NAO' } })
    ).toBe(true);
    expect(
      matchCondition({ campo: 'x', valor: 'SIM', negado: true }, { retorno: { x: 'SIM' } })
    ).toBe(false);
    expect(matchCondition({ campo: 'ausente', diferenteDe: '' }, { retorno: {} })).toBe(false);
    expect(matchCondition({ campo: 'ausente', diferenteDe: 'N/A' }, { retorno: {} })).toBe(true);
    expect(
      matchCondition(
        [
          { campo: 'a', valor: '1' },
          { campo: 'b', diferenteDe: '2' },
        ],
        { retorno: { a: '1', b: '3' } }
      )
    ).toBe(true);
    expect(
      matchCondition(
        [
          { campo: 'a', valor: '1' },
          { campo: 'b', diferenteDe: '2' },
        ],
        { retorno: { a: '1', b: '2' } }
      )
    ).toBe(false);
  });

  it('T32 limpar retorno_ligacao não vaza obra nem placeholders na revisão', () => {
    DOM.tipoOrdem.value = 'LIGACAO NOVA MEDIA TENSAO';
    renderRetorno();
    syncTipo();
    setSelect('retorno_ligacao', 'VISTORIA');
    setSelect('obra', 'CONCLUIDA');

    updateLivePreview();
    expect(DOM.previewCorpo.textContent).toContain('CONCLUIDA');

    setSelect('retorno_ligacao', '');
    updateLivePreview();

    expect(DOM.previewCorpo.textContent).not.toContain('CONCLUIDA');
    expect(DOM.previewCorpo.textContent).not.toContain('OBRA');
    expect(DOM.previewCorpo.textContent).not.toMatch(/\{[^}]+\}/);
  });

  it('T33 tipo_medicao oculto com SEM MEDICAO não é exigido nem exibido', () => {
    DOM.tipoOrdem.value = 'LIGACAO NOVA MEDIA TENSAO';
    renderRetorno();
    setSelect('retorno_ligacao', 'VISTORIA');
    setSelect('status_medicao', 'SEM MEDICAO');
    expect(groupOf('tipo_medicao').style.display).toBe('none');

    setSelect('obra', 'CONCLUIDA');
    setSelect('ponto_de_entrega', 'DE ACORDO');
    setSelect('medidor_bt', 'SEM MEDIDOR BT');
    setSelect('acesso_medicao', 'REGULAR');
    setText('descricao', 'Descricao valida');
    expect(validateSection(3)).toBe(true);

    setSelect('status_medicao', 'COM MEDICAO');
    expect(groupOf('tipo_medicao').style.display).toBe('');
    expect(validateSection(3)).toBe(false);

    const body = composeEmail(
      emailData('LIGACAO NOVA MEDIA TENSAO', {
        retorno_ligacao: 'VISTORIA',
        status_medicao: 'SEM MEDICAO',
        tipo_medicao: 'DIRETA',
        descricao: 'Legado',
      })
    );
    expect(body).toContain('SEM MEDICAO NO LOCAL');
    expect(body).not.toContain('DIRETA');
  });

  it('T34 composeEmail normaliza acentos de município, notificado e descrição', () => {
    const body = composeEmail(
      emailData(
        'ADEQUACAO SMF',
        { descricao: 'ação concluída' },
        { municipio: 'EUSÉBIO', notificado: 'NÃO' }
      )
    );

    expect(body).toContain('EUSEBIO');
    expect(body).toContain('NAO');
    expect(body).toContain('ACAO CONCLUIDA');
    expect(body).not.toContain('É');
    expect(body).not.toContain('Ã');
    expect(body).not.toContain('Ç');
  });

  it('T35 linha DATA formata data e horas, com e sem hora_fim', () => {
    const comFim = composeEmail(
      emailData(
        'ADEQUACAO SMF',
        { descricao: 'x' },
        { data: '2024-03-15', hora_inicio: '08:00', hora_fim: '17:00' }
      )
    );
    expect(comFim).toContain('DATA: 15/03/2024 08:00 AS 17:00');

    const semFim = composeEmail(
      emailData(
        'ADEQUACAO SMF',
        { descricao: 'x' },
        { data: '2024-03-15', hora_inicio: '08:00', hora_fim: '' }
      )
    );
    expect(semFim).toContain('DATA: 15/03/2024 08:00');
    expect(semFim).not.toContain(' AS ');
  });

  it('T36 validateAll bloqueia campos pendentes sem abrir modal de anexos', () => {
    renderIniciais();

    expect(validateAll()).toBe(false);
    expect(DOM.anexosModal.classList.contains('hidden')).toBe(true);
  });

  it('T36 validateAll válido sem 2 anexos retorna false e abre modal de anexos', () => {
    fillSection1();
    equipNAO();
    state.attachments = [];
    renderRetorno();
    setText('descricao', 'Descricao valida');

    expect(validateAll()).toBe(false);
    expect(DOM.anexosModal.classList.contains('hidden')).toBe(false);
  });

  it('T37 fingerprintAttachments é estável e sensível a nome, conteúdo e ordem', () => {
    expect(fingerprintAttachments([])).toBe('');
    expect(fingerprintAttachments()).toBe('');
    expect(fingerprintAttachments(null)).toBe('');

    const base = fingerprintAttachments([{ filename: 'a.jpg', content: 'YWJj' }]);
    expect(base).not.toBe('');
    expect(base).toBe(fingerprintAttachments([{ name: 'a.jpg', data: 'YWJj' }]));
    expect(fingerprintAttachments([{ filename: 'a.jpg', content: 'eHl6' }])).not.toBe(base);
    expect(fingerprintAttachments([{ filename: 'b.jpg', content: 'YWJj' }])).not.toBe(base);

    const dois = [
      { filename: 'a.jpg', content: 'YWJj' },
      { filename: 'b.jpg', content: 'eHl6' },
    ];
    expect(fingerprintAttachments(dois)).not.toBe(fingerprintAttachments([...dois].reverse()));
  });

  it('T37 persistence compara fingerprint vazio no snapshot sent/changed', async () => {
    renderIniciais();
    document.getElementById('uc').value = '12345';
    document.getElementById('os').value = '67890';
    state.iniciaisValido = true;
    setCurrentUUID('t37-vazio');
    state.equipamentos = createDefaultEquipamentos();
    state.retorno = {};
    state.attachments = [];

    const now = new Date().toISOString();
    const snapshot = {
      iniciais: collectIniciais(),
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
      attachments: '',
    };
    await saveDraft({
      uuid: 't37-vazio',
      schemaVersion: 1,
      status: 'sent',
      createdAt: now,
      updatedAt: now,
      iniciais: snapshot.iniciais,
      retorno: {},
      tipoOrdem: '',
      equipamentos: snapshot.equipamentos,
      attachmentCount: 0,
      sentData: { subject: 's', sentAt: now, snapshot },
      lastAttemptAt: null,
    });

    await saveState();
    expect((await getRecord('t37-vazio')).status).toBe('sent');

    const existing = await getRecord('t37-vazio');
    await saveDraft({
      ...existing,
      sentData: { subject: 's', sentAt: now, snapshot: { ...snapshot, attachments: 'outro' } },
    });

    await saveState();
    expect((await getRecord('t37-vazio')).status).toBe('changed');
  });

  it('T37 persistence detecta troca de conteúdo de anexo pelo fingerprint', async () => {
    renderIniciais();
    document.getElementById('uc').value = '12345';
    document.getElementById('os').value = '67890';
    state.iniciaisValido = true;
    setCurrentUUID('t37-file');
    state.equipamentos = createDefaultEquipamentos();
    state.retorno = {};
    state.attachments = [new File(['abc'], 'a.jpg', { type: 'image/jpeg' })];

    const now = new Date().toISOString();
    const snapshot = {
      iniciais: collectIniciais(),
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
      attachments: fingerprintAttachments([{ name: 'a.jpg', data: btoa('abc') }]),
    };
    await saveDraft({
      uuid: 't37-file',
      schemaVersion: 1,
      status: 'sent',
      createdAt: now,
      updatedAt: now,
      iniciais: snapshot.iniciais,
      retorno: {},
      tipoOrdem: '',
      equipamentos: snapshot.equipamentos,
      attachmentCount: 1,
      sentData: { subject: 's', sentAt: now, snapshot },
      lastAttemptAt: null,
    });

    await saveState();
    expect((await getRecord('t37-file')).status).toBe('sent');

    state.attachments = [new File(['xyz'], 'a.jpg', { type: 'image/jpeg' })];
    await saveState();
    expect((await getRecord('t37-file')).status).toBe('changed');
  });

  it('T38 saveState não persiste condicional oculto toi', async () => {
    renderIniciais();
    DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I15';
    renderRetorno();
    setSelect('aplicado-toi', 'SIM');
    setText('toi', '123');
    setSelect('aplicado-toi', 'NAO');

    document.getElementById('uc').value = '12345';
    document.getElementById('os').value = '67890';
    state.iniciaisValido = true;
    await saveState();

    const record = await getRecord(state.currentUUID);
    expect(record.retorno.toi).toBeUndefined();
    expect(record.retorno['aplicado-toi']).toBe('NAO');
  });

  it('T38 applyRecord descarta tipo_medicao legado sem status_medicao', async () => {
    const record = {
      uuid: 't38-legacy',
      status: 'draft',
      tipoOrdem: 'LIGACAO NOVA MEDIA TENSAO',
      iniciais: {},
      retorno: {
        retorno_ligacao: 'VISTORIA',
        tipo_medicao: 'DIRETA',
        obra: 'CONCLUIDA',
        descricao: 'x',
      },
      equipamentos: createDefaultEquipamentos(),
      attachments: [],
      createdAt: '2024-01-01T10:00:00.000Z',
      updatedAt: '2024-01-01T10:00:00.000Z',
    };

    await applyRecord(record);

    expect(state.retorno.tipo_medicao).toBeUndefined();
    expect(state.retorno.obra).toBe('CONCLUIDA');
    updateLivePreview();
    expect(DOM.previewCorpo.textContent).not.toContain('DIRETA');
  });

  it('T39 sidebar faz flush do save pendente antes de trocar de registro', async () => {
    const now = new Date().toISOString();
    await saveDraft({
      uuid: 'old-rec',
      status: 'draft',
      tipoOrdem: 'ADEQUACAO SMF',
      iniciais: { uc: '11111', os: '22222', 'tipo-ordem': 'ADEQUACAO SMF' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
      attachments: [],
      createdAt: now,
      updatedAt: new Date(Date.now() - 10000).toISOString(),
    });
    await saveDraft({
      uuid: 'new-rec',
      status: 'draft',
      tipoOrdem: 'ADEQUACAO SMF',
      iniciais: { uc: '33333', os: '44444', 'tipo-ordem': 'ADEQUACAO SMF' },
      retorno: {},
      equipamentos: createDefaultEquipamentos(),
      attachments: [],
      createdAt: now,
      updatedAt: now,
    });

    renderIniciais();
    setCurrentUUID('old-rec');
    state.iniciaisValido = true;
    state._createdAt = now;
    document.getElementById('uc').value = '99999';
    document.getElementById('os').value = '22222';
    debouncedSave();

    await renderSidebar();
    const items = DOM.sidebarList.querySelectorAll('.sidebar-item');
    let editBtn = null;
    items.forEach(item => {
      if (item.querySelector('.sidebar-item-title')?.textContent.includes('33333')) {
        editBtn = item.querySelector('.sidebar-btn-edit');
      }
    });
    expect(editBtn).toBeTruthy();
    editBtn.click();

    await vi.waitFor(() => expect(state.currentUUID).toBe('new-rec'));

    const saved = await getRecord('old-rec');
    expect(saved.iniciais.uc).toBe('99999');
  });

  it('T37 revisão não exibe nomes/título de anexos', () => {
    state.iniciaisValido = false;
    state.attachments = [smallFile('um.jpg'), smallFile('dois.jpg')];

    updateLivePreview();
    expect(DOM.previewCorpo.textContent).not.toContain('ANEXOS');
    expect(DOM.previewCorpo.textContent).not.toContain('um.jpg');
    expect(DOM.previewCorpo.textContent).not.toContain('dois.jpg');

    removeFile(0);
    expect(DOM.previewCorpo.textContent).not.toContain('ANEXOS');
    expect(DOM.previewCorpo.textContent).not.toContain('dois.jpg');
  });
});
