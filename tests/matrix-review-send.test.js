// tests/matrix-review-send.test.js
// Matriz T04 e T30–T39: revisão, persistência e sidebar (cruzamentos entre módulos).
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state, createDefaultEquipamentos, setCurrentUUID } from '../scripts/state.js';
import { renderIniciais } from '../scripts/iniciais.js';
import { renderRetorno } from '../scripts/retornos.js';
import { validateSection } from '../scripts/validation.js';
import {
  composeEmail,
  applyRetornoTemplate,
  updateLivePreview,
  matchCondition,
} from '../scripts/email.js';
import { fingerprintAttachments } from '../scripts/utils.js';
import { collectIniciais } from '../scripts/collectors.js';
import { applyRecord } from '../scripts/restore.js';
import { saveState, debouncedSave } from '../scripts/persistence.js';
import { saveDraft, getRecord, getAllRecords, deleteRecord } from '../scripts/db.js';
import { renderSidebar } from '../scripts/sidebar.js';
import { removeFile } from '../scripts/attachments.js';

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
    createTestDOM();
    resetState();
  });

  afterEach(async () => {
    await clearDB();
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

  it('T04b reabrir registro já enviado com descricao antiga mantém sent e o mesmo e-mail', async () => {
    const iniciais = {
      lider: 'TECNICO UM',
      parceiro: 'TECNICO DOIS',
      municipio: 'FORTALEZA',
      coordenadas: '-3.12345678,-38.41567890',
      uc: '12345',
      os: '67890',
      notificado: 'SIM',
      placa: 'ABC1D23',
      data: '2026-12-01',
      hora_inicio: '08:00',
      hora_fim: '09:00',
      'tipo-ordem': 'ADEQUACAO SMF',
    };
    const retorno = { descricao: 'Servico executado no local' };
    const equipamentos = createDefaultEquipamentos();
    const now = new Date().toISOString();
    const record = {
      uuid: 'legacy-sent-desc',
      status: 'sent',
      tipoOrdem: 'ADEQUACAO SMF',
      iniciais,
      retorno,
      equipamentos,
      attachments: [],
      attachmentCount: 0,
      createdAt: now,
      updatedAt: now,
      sentData: {
        subject: 'RETORNO',
        sentAt: now,
        snapshot: {
          iniciais,
          retorno,
          equipamentos,
          attachments: fingerprintAttachments([]),
        },
      },
    };
    await saveDraft(record);

    await applyRecord(record);

    const textarea = document.getElementById('descricao');
    expect(textarea.closest('#revisao-campos')).toBeTruthy();
    expect(textarea.value).toBe('Servico executado no local');
    expect(state.retorno.descricao).toBe('Servico executado no local');
    // Pré-visualização do registro reaberto = e-mail original (sem espaços nas pontas).
    expect(DOM.previewCorpo.textContent).toBe(
      composeEmail({ iniciais, retorno, equipamentos }).trim()
    );
    expect(DOM.emailPreview.classList.contains('hidden')).toBe(false);

    await saveState();
    expect((await getRecord('legacy-sent-desc')).status).toBe('sent');
  });

  it('T30 revisão vazia não mostra texto e mantém a caixa da pré-visualização oculta', () => {
    updateLivePreview();

    const preview = DOM.previewCorpo.textContent;
    expect(preview).toBe('');
    expect(DOM.emailPreview.classList.contains('hidden')).toBe(true);
    expect(preview).not.toMatch(/\{[^}]+\}/);
  });

  it('T30b campo preenchido entra na revisão e some ao ser limpo', () => {
    renderIniciais();
    document.getElementById('uc').value = '12345';
    collectIniciais();

    updateLivePreview();
    expect(DOM.previewCorpo.textContent).toBe('UC: 12345');
    expect(DOM.emailPreview.classList.contains('hidden')).toBe(false);

    document.getElementById('uc').value = '';
    collectIniciais();

    updateLivePreview();
    expect(DOM.previewCorpo.textContent).toBe('');
    expect(DOM.emailPreview.classList.contains('hidden')).toBe(true);
  });

  it('T30c frase composta só aparece na revisão quando todos os campos dela estão preenchidos', () => {
    DOM.tipoOrdem.value = 'INSPECAO UC CORTADA I15';
    renderRetorno();
    syncTipo();

    setSelect('situacao-cliente', 'CORTADO');
    setSelect('ramal', 'COM RAMAL');
    updateLivePreview();
    expect(DOM.previewCorpo.textContent).not.toContain('CLIENTE ENCONTRADO');

    setSelect('medicao', 'COM MEDIÇÃO');
    setSelect('jump', 'COM JUMP');
    setSelect('chaves', 'COM CHAVE');
    updateLivePreview();
    expect(DOM.previewCorpo.textContent).toContain(
      'CLIENTE ENCONTRADO CORTADO, COM RAMAL, COM MEDICAO, COM JUMP, COM CHAVE'
    );
  });

  it('T30d campo Descrição do Serviço segue visível na revisão mesmo vazio', () => {
    DOM.tipoOrdem.value = 'ADEQUACAO SMF';
    renderRetorno();

    updateLivePreview();
    expect(DOM.previewCorpo.textContent).toBe('');
    expect(DOM.emailPreview.classList.contains('hidden')).toBe(true);

    const grupo = document.querySelector('#revisao-campos [data-field-nome="descricao"]');
    expect(grupo).toBeTruthy();
    expect(grupo.style.display).not.toBe('none');
    expect(document.getElementById('descricao').value).toBe('');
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
