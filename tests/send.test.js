// tests/send.test.js
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state } from '../scripts/state.js';
import { MAX_TOTAL_SIZE_BYTES } from '../scripts/limits.js';
import { fingerprintAttachments } from '../scripts/utils.js';

// Usar vi.hoisted() para criar referências compartilhadas entre o factory
// do vi.mock e o escopo do teste, garantindo isolation de mocks.
const {
  showSendModalMock,
  showConfirmMock,
  validateAllMock,
  validateCoordinatesMock,
  waitForAttachmentProcessingMock,
  checkDuplicateMock,
  compressMock,
  getTotalAttachmentBytesMock,
  prepareSendAttachmentsMock,
  saveStateMock,
  enqueuePersistenceMock,
  updateStatusMock,
  markAttemptMock,
  clearAttemptMock,
  collectAllDataMock,
  composeEmailMock,
  telemetryMock,
} = vi.hoisted(() => ({
  showSendModalMock: vi.fn(),
  showConfirmMock: vi.fn(() => Promise.resolve(true)),
  validateAllMock: vi.fn(() => true),
  validateCoordinatesMock: vi.fn(() => true),
  waitForAttachmentProcessingMock: vi.fn(() => Promise.resolve()),
  checkDuplicateMock: vi.fn(() => Promise.resolve(true)),
  compressMock: vi.fn(() => Promise.resolve([])),
  getTotalAttachmentBytesMock: vi.fn(attachments =>
    Math.ceil(attachments.reduce((n, a) => n + (a.content?.length || 0), 0) * (3 / 4))
  ),
  prepareSendAttachmentsMock: vi.fn(() => Promise.resolve({ payload: [], replacements: [] })),
  saveStateMock: vi.fn(() => Promise.resolve(true)),
  enqueuePersistenceMock: vi.fn(task => Promise.resolve().then(task)),
  updateStatusMock: vi.fn(() => Promise.resolve()),
  markAttemptMock: vi.fn(() => Promise.resolve()),
  clearAttemptMock: vi.fn(() => Promise.resolve()),
  collectAllDataMock: vi.fn(() => ({
    iniciais: { uc: '12345', os: '67890', 'tipo-ordem': 'CORTE POR FALTA DE PAGAMENTO' },
    retorno: {},
    equipamentos: [],
    attachments: [],
    tipoOrdem: 'CORTE POR FALTA DE PAGAMENTO',
  })),
  composeEmailMock: vi.fn(() => 'UC: 12345\nOS: 67890'),
  telemetryMock: vi.fn(),
}));

vi.mock('../scripts/validation.js', () => ({
  validateAll: validateAllMock,
  validateCoordinates: validateCoordinatesMock,
}));

vi.mock('../scripts/attachment-processing.js', () => ({
  waitForAttachmentProcessing: waitForAttachmentProcessingMock,
}));

vi.mock('../scripts/duplicate.js', () => ({
  checkDuplicate: checkDuplicateMock,
}));

vi.mock('../scripts/compress.js', () => ({
  compressAttachments: compressMock,
  getTotalAttachmentBytes: getTotalAttachmentBytesMock,
}));

vi.mock('../scripts/send-attachments.js', () => ({
  prepareSendAttachments: prepareSendAttachmentsMock,
}));

vi.mock('../scripts/persistence.js', async importOriginal => {
  const actual = await importOriginal();
  return {
    saveState: saveStateMock,
    enqueuePersistence: enqueuePersistenceMock,
    comparableJson: actual.comparableJson,
  };
});

vi.mock('../scripts/ui.js', () => ({
  showSendModal: showSendModalMock,
  showConfirm: showConfirmMock,
}));

vi.mock('../scripts/db.js', () => ({
  updateRecordStatus: updateStatusMock,
  markSendAttempt: markAttemptMock,
  clearSendAttempt: clearAttemptMock,
}));

vi.mock('../scripts/collectors.js', () => ({
  collectAllData: collectAllDataMock,
}));

vi.mock('../scripts/email.js', () => ({
  composeEmail: composeEmailMock,
}));

vi.mock('../scripts/telemetry.js', () => ({ logClientEvent: telemetryMock }));

import { sendEmail, SEND_TIMEOUT_MS } from '../scripts/send.js';

const RECORD_CHANGED_MESSAGE =
  'O registro aberto foi trocado durante o envio — nenhum email foi enviado. Abra o registro novamente e clique Enviar.';

const UNCERTAIN_SEND_MESSAGE =
  'Não foi possível confirmar o envio — o email pode ter sido enviado. Verifique a caixa de entrada antes de reenviar.';

describe('sendEmail', () => {
  beforeEach(() => {
    // Reset global fetch antes de cada teste
    vi.stubGlobal('fetch', vi.fn());

    createTestDOM();

    // Configurar state
    state.iniciais = {
      uc: '12345',
      os: '67890',
      'tipo-ordem': 'CORTE POR FALTA DE PAGAMENTO',
    };
    state.attachments = [];
    state.currentUUID = 'test-uuid-123';
    state.status = 'draft';
    // Alinhados com o collectAllDataMock para o snapshot enviado == estado atual
    state.retorno = {};
    state.equipamentos = [];
    state._lastSeenUpdatedAt = null;

    DOM.tipoOrdem.value = 'CORTE POR FALTA DE PAGAMENTO';

    // No vitest 4.x, clearAllMocks também reseta implementações (mockReset).
    // Reaplicamos as implementações padrão após o clear.
    vi.clearAllMocks();
    validateAllMock.mockImplementation(() => true);
    validateCoordinatesMock.mockImplementation(() => true);
    waitForAttachmentProcessingMock.mockImplementation(() => Promise.resolve());
    checkDuplicateMock.mockImplementation(() => Promise.resolve(true));
    compressMock.mockImplementation(() => Promise.resolve([]));
    getTotalAttachmentBytesMock.mockImplementation(attachments =>
      Math.ceil(attachments.reduce((n, a) => n + (a.content?.length || 0), 0) * (3 / 4))
    );
    prepareSendAttachmentsMock.mockImplementation(async files => ({
      payload: await compressMock(files),
      replacements: [],
    }));
    saveStateMock.mockImplementation(() => Promise.resolve(true));
    enqueuePersistenceMock.mockImplementation(task => Promise.resolve().then(task));
    markAttemptMock.mockImplementation(() => Promise.resolve());
    clearAttemptMock.mockImplementation(() => Promise.resolve());
    updateStatusMock.mockImplementation((uuid, sentData, status) =>
      Promise.resolve({ uuid, status, sentData, updatedAt: '2026-01-01T00:00:00.000Z' })
    );
    collectAllDataMock.mockImplementation(() => ({
      iniciais: { uc: '12345', os: '67890', 'tipo-ordem': 'CORTE POR FALTA DE PAGAMENTO' },
      retorno: {},
      equipamentos: [],
      attachments: [],
      tipoOrdem: 'CORTE POR FALTA DE PAGAMENTO',
    }));
    composeEmailMock.mockImplementation(() => 'UC: 12345\nOS: 67890');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // ── CENÁRIO 1: Envio bem-sucedido ─────────────────────────────────────

  it('should return true on successful send', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true, to: 'test@example.com' }),
    });

    const result = await sendEmail();
    expect(result).toBe(true);
    expect(showSendModalMock).toHaveBeenCalledWith('Email enviado com sucesso!', {
      offerNew: true,
    });
    expect(telemetryMock).not.toHaveBeenCalled();
  });

  it('should revalidate coordinates right before sending', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    await sendEmail();

    expect(validateCoordinatesMock).toHaveBeenCalled();
  });

  it('should abort the send when coordinates are invalid, even if validateAll approves', async () => {
    validateCoordinatesMock.mockImplementation(() => false);
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(showSendModalMock).not.toHaveBeenCalledWith('Email enviado com sucesso!', {
      offerNew: true,
    });
  });

  it('should call fetch with correct URL and method', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true, to: 'test@example.com' }),
    });

    await sendEmail();
    expect(fetch).toHaveBeenCalledWith(
      '/api/send',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      })
    );
  });

  it('should build correct subject from state', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true, to: 'test@example.com' }),
    });

    await sendEmail();
    const callBody = JSON.parse(fetch.mock.calls[0][1].body);
    expect(callBody.subject).toContain('RETORNO DE ORDEM UC 12345 OS 67890');
    expect(callBody.subject).toContain('CORTE POR FALTA DE PAGAMENTO');
  });

  it('should build body from composeEmail', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true, to: 'test@example.com' }),
    });

    await sendEmail();
    const callBody = JSON.parse(fetch.mock.calls[0][1].body);
    expect(callBody.text).toContain('UC: 12345');
    expect(composeEmailMock).toHaveBeenCalled();
    expect(collectAllDataMock).toHaveBeenCalled();
  });

  it('aguarda o processamento silencioso dos anexos antes de validar o envio', async () => {
    let resolveProcessing;
    waitForAttachmentProcessingMock.mockReturnValueOnce(
      new Promise(resolve => {
        resolveProcessing = resolve;
      })
    );
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    const sending = sendEmail();
    await Promise.resolve();
    await Promise.resolve();
    expect(validateAllMock).not.toHaveBeenCalled();

    resolveProcessing();
    await sending;
    expect(validateAllMock).toHaveBeenCalledOnce();
  });

  it('should prepare attachments before sending', async () => {
    state.attachments = [new File(['a'], 'a.jpg', { type: 'image/jpeg' })];
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true, to: 'test@example.com' }),
    });

    await sendEmail();
    expect(compressMock).toHaveBeenCalledWith(state.attachments);
    expect(prepareSendAttachmentsMock).toHaveBeenCalledWith(state.attachments, {
      maxTotalBytes: MAX_TOTAL_SIZE_BYTES,
      onOptimizingPdf: expect.any(Function),
    });
  });

  it('shows Otimizando PDF... during optimization callback and restores label at end', async () => {
    let resolvePrepare;
    let capturedOptions;
    prepareSendAttachmentsMock.mockImplementationOnce((files, options) => {
      capturedOptions = options;
      options.onOptimizingPdf();
      return new Promise(resolve => {
        resolvePrepare = resolve;
      });
    });
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    const promise = sendEmail();
    await vi.waitFor(() => expect(capturedOptions).toBeTruthy());
    expect(DOM.btnEnviar.querySelector('.btn-label').textContent).toBe('Otimizando PDF...');

    resolvePrepare({ payload: [], replacements: [] });
    await promise;
    expect(DOM.btnEnviar.querySelector('.btn-label').textContent).toBe('Enviar');
  });

  it('shows the PDF budget error modal without marking attempt or sending', async () => {
    const message =
      'Não foi possível reduzir os PDFs para caber no limite total de 4 MB. Remova ou reduza: docA.pdf, docB.pdf.';
    const error = new Error(message);
    error.name = 'PdfBudgetError';
    prepareSendAttachmentsMock.mockRejectedValueOnce(error);

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(showSendModalMock).toHaveBeenCalledWith(message);
    expect(markAttemptMock).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('persists optimized PDFs after a successful send and matches the sent snapshot', async () => {
    const originalPdf = new File(['old'], 'doc.pdf', { type: 'application/pdf' });
    const optimizedPdf = new File(['new'], 'doc.pdf', { type: 'application/pdf' });
    const payload = [
      { filename: 'doc.pdf', content: 'bmV3', encoding: 'base64', contentType: 'application/pdf' },
    ];
    state.attachments = [originalPdf];
    prepareSendAttachmentsMock.mockResolvedValueOnce({
      payload,
      replacements: [{ original: originalPdf, optimized: optimizedPdf }],
    });
    compressMock.mockResolvedValueOnce(payload);
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    const result = await sendEmail();

    expect(result).toBe(true);
    expect(state.attachments).toEqual([optimizedPdf]);
    expect(updateStatusMock).toHaveBeenCalledWith(
      'test-uuid-123',
      expect.objectContaining({
        snapshot: expect.objectContaining({
          attachments: fingerprintAttachments(payload),
        }),
      }),
      'sent'
    );
    expect(saveStateMock).toHaveBeenCalledTimes(2);
    expect(saveStateMock.mock.invocationCallOrder[1]).toBeGreaterThan(
      updateStatusMock.mock.invocationCallOrder[0]
    );
  });

  it('does not resurrect a PDF removed during send and marks status changed', async () => {
    const originalPdf = new File(['old'], 'doc.pdf', { type: 'application/pdf' });
    const optimizedPdf = new File(['new'], 'doc.pdf', { type: 'application/pdf' });
    const payload = [
      { filename: 'doc.pdf', content: 'bmV3', encoding: 'base64', contentType: 'application/pdf' },
    ];
    state.attachments = [originalPdf];
    prepareSendAttachmentsMock.mockResolvedValueOnce({
      payload,
      replacements: [{ original: originalPdf, optimized: optimizedPdf }],
    });
    let resolveFetch;
    fetch.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveFetch = resolve;
        })
    );

    const promise = sendEmail();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    state.attachments = [];
    resolveFetch({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });
    await promise;

    expect(state.attachments).toEqual([]);
    expect(updateStatusMock).toHaveBeenCalledWith(
      'test-uuid-123',
      expect.objectContaining({
        snapshot: expect.objectContaining({
          attachments: fingerprintAttachments(payload),
        }),
      }),
      'changed'
    );
  });

  it('should update record status on success', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    await sendEmail();
    expect(updateStatusMock).toHaveBeenCalledWith(
      'test-uuid-123',
      expect.objectContaining({ subject: expect.any(String) }),
      'sent'
    );
  });

  it('should mark the send attempt before the fetch', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    await sendEmail();

    expect(markAttemptMock).toHaveBeenCalledWith('test-uuid-123');
    expect(markAttemptMock.mock.invocationCallOrder[0]).toBeLessThan(
      fetch.mock.invocationCallOrder[0]
    );
  });

  it('should persist sentData.snapshot and status sent on success', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    await sendEmail();

    expect(updateStatusMock).toHaveBeenCalledWith(
      'test-uuid-123',
      expect.objectContaining({
        snapshot: {
          iniciais: { uc: '12345', os: '67890', 'tipo-ordem': 'CORTE POR FALTA DE PAGAMENTO' },
          retorno: {},
          equipamentos: [],
          attachments: '',
        },
      }),
      'sent'
    );
  });

  it('should use final status changed when state changes between snapshot and response', async () => {
    let resolveFetch;
    fetch.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveFetch = resolve;
        })
    );

    const promise = sendEmail();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());

    // Edição durante o envio lento: o email saiu com os dados antigos.
    state.iniciais.uc = '99999';

    resolveFetch({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });
    await promise;

    expect(updateStatusMock).toHaveBeenCalledWith(
      'test-uuid-123',
      expect.objectContaining({ snapshot: expect.objectContaining({}) }),
      'changed'
    );
  });

  it('should sync state.status and _lastSeenUpdatedAt from the updated record', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });
    updateStatusMock.mockResolvedValue({
      status: 'sent',
      updatedAt: '2026-06-01T12:00:00.000Z',
    });

    await sendEmail();

    expect(state.status).toBe('sent');
    expect(state._lastSeenUpdatedAt).toBe('2026-06-01T12:00:00.000Z');
  });

  it('should clear the send attempt on offline failure', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    fetch.mockRejectedValue(new Error('Network failure'));

    await sendEmail();

    expect(clearAttemptMock).toHaveBeenCalledWith('test-uuid-123');
    expect(telemetryMock).not.toHaveBeenCalled();
  });

  it('should clear the send attempt on definitive server JSON error', async () => {
    fetch.mockResolvedValue({
      ok: false,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: false, error: 'SMTP error' }),
    });

    await sendEmail();

    expect(clearAttemptMock).toHaveBeenCalledWith('test-uuid-123');
    expect(telemetryMock).not.toHaveBeenCalled();
  });

  it('em 401 trata como sessão expirada, limpa a tentativa e não mostra modal de envio', async () => {
    localStorage.setItem('auth_tecnico', 'Ana Souza');
    fetch.mockResolvedValue({
      ok: false,
      status: 401,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ error: 'Sessão expirada.', code: 'AUTH_REQUIRED' }),
    });

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(clearAttemptMock).toHaveBeenCalledWith('test-uuid-123');
    expect(localStorage.getItem('auth_tecnico')).toBeNull();
    expect(showSendModalMock).not.toHaveBeenCalled();
  });

  it('should NOT clear the send attempt on ambiguous server SMTP error', async () => {
    fetch.mockResolvedValue({
      ok: false,
      headers: { get: () => 'application/json' },
      json: () =>
        Promise.resolve({
          success: false,
          error: 'Erro interno ao enviar o email. Tente novamente.',
          ambiguous: true,
        }),
    });

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(clearAttemptMock).not.toHaveBeenCalled();
    expect(showSendModalMock).toHaveBeenCalledWith(
      'Não foi possível confirmar o envio — o email pode ter sido enviado. Verifique a caixa de entrada antes de reenviar.'
    );
  });

  it('should NOT clear the send attempt on ambiguous online fetch failure', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    fetch.mockRejectedValue(new Error('Network failure'));

    await sendEmail();

    expect(clearAttemptMock).not.toHaveBeenCalled();
    expect(telemetryMock).toHaveBeenCalledWith('SEND_NETWORK', {
      action: 'enviando o email',
      message: 'Network failure',
      errCode: 'Error',
    });
  });

  it('should NOT clear the send attempt on non-JSON response', async () => {
    fetch.mockResolvedValue({
      ok: false,
      headers: { get: () => 'text/html' },
      text: () => Promise.resolve('<html>error</html>'),
      json: () => Promise.resolve({}),
    });

    await sendEmail();

    expect(clearAttemptMock).not.toHaveBeenCalled();
  });

  it('should still return true and log warning when persisting sent status fails', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });
    updateStatusMock.mockRejectedValue(new Error('IDB quota'));

    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const result = await sendEmail();
    expect(result).toBe(true);
    expect(console.warn).toHaveBeenCalled();
    expect(console.warn.mock.calls[0][0]).toContain('Falha ao persistir status sent');
    expect(telemetryMock).toHaveBeenCalledWith('SENT_STATUS_FAILED', {
      action: 'atualizando o status do envio',
      message: 'IDB quota',
      errCode: 'Error',
    });
    // O email já saiu: o modal de sucesso aparece mesmo sem gravar o status.
    expect(showSendModalMock).toHaveBeenCalledWith('Email enviado com sucesso!', {
      offerNew: true,
    });
  });

  it('should continue sending and log when marking the send attempt fails', async () => {
    markAttemptMock.mockRejectedValue(new Error('IDB failure'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    const result = await sendEmail();

    expect(result).toBe(true);
    expect(fetch).toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalled();
    expect(telemetryMock).toHaveBeenCalledWith('SEND_ATTEMPT_FAILED', {
      action: 'registrando a tentativa de envio',
      message: 'IDB failure',
      errCode: 'Error',
    });
  });

  it('should not log SEND_SLOW when a successful send takes over 6s', async () => {
    let now = 1000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    fetch.mockImplementation(() => {
      now = 8000;
      return Promise.resolve({
        ok: true,
        headers: { get: () => 'application/json' },
        json: () => Promise.resolve({ success: true }),
      });
    });

    const result = await sendEmail();

    expect(result).toBe(true);
    expect(telemetryMock).not.toHaveBeenCalledWith('SEND_SLOW', expect.anything());
    expect(telemetryMock.mock.calls.filter(([code]) => code === 'SEND_SLOW')).toEqual([]);
  });

  it('should disable button while sending and re-enable after', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true, to: 'test@example.com' }),
    });

    const btn = DOM.btnEnviar;
    expect(btn.disabled).toBe(false);

    await sendEmail();

    expect(btn.disabled).toBe(false);
    expect(btn.textContent).toBe('Enviar');
  });

  // ── CENÁRIO 2: Falha na validação ─────────────────────────────────────

  it('should return false when validateAll returns false', async () => {
    validateAllMock.mockReturnValue(false);

    const result = await sendEmail();
    expect(result).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('aborta com modal sem fetch quando o save antes do envio falha', async () => {
    saveStateMock.mockResolvedValueOnce(false);

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(showSendModalMock).toHaveBeenCalledWith(
      expect.stringContaining('Não foi possível salvar o registro antes do envio')
    );
    expect(markAttemptMock).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(showSendModalMock).not.toHaveBeenCalledWith('Email enviado com sucesso!', {
      offerNew: true,
    });
  });

  it('aborta com modal sem fetch quando o save não deixa UUID de registro', async () => {
    state.currentUUID = '';
    saveStateMock.mockResolvedValueOnce(true);

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(showSendModalMock).toHaveBeenCalledWith(
      expect.stringContaining('Não foi possível salvar o registro antes do envio')
    );
    expect(markAttemptMock).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('libera o gate de gravação quando UC/OS foram validados sem evento de input', async () => {
    state.iniciaisValido = false;
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    await sendEmail();

    expect(state.iniciaisValido).toBe(true);
    expect(saveStateMock).toHaveBeenCalled();
  });

  // ── CENÁRIO 2B: Confirmação para registro alterado ──────────────────

  it('should prompt confirmation when status is changed and proceed on confirm', async () => {
    state.status = 'changed';
    showConfirmMock.mockResolvedValue(true);
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true, to: 'test@example.com' }),
    });

    const result = await sendEmail();
    expect(showConfirmMock).toHaveBeenCalledWith(
      'Este registro já foi enviado anteriormente e sofreu alterações após o envio. Deseja reenviá-lo?',
      'Reenviar',
      { title: 'Reenviar registro' }
    );
    expect(result).toBe(true);
  });

  it('should return false when user declines confirmation', async () => {
    state.status = 'changed';
    showConfirmMock.mockResolvedValue(false);

    const result = await sendEmail();
    expect(result).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('should NOT prompt confirmation when status is draft', async () => {
    state.status = 'draft';
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true, to: 'test@example.com' }),
    });

    await sendEmail();
    expect(showConfirmMock).not.toHaveBeenCalled();
  });

  it('should NOT prompt confirmation when status is sent', async () => {
    state.status = 'sent';
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true, to: 'test@example.com' }),
    });

    await sendEmail();
    expect(showConfirmMock).not.toHaveBeenCalled();
  });

  // ── CENÁRIO 3: Duplicata detectada ────────────────────────────────────

  it('should return false when checkDuplicate returns false', async () => {
    checkDuplicateMock.mockResolvedValue(false);

    const result = await sendEmail();
    expect(result).toBe(false);
  });

  // ── CENÁRIO 4: Erro HTTP ──────────────────────────────────────────────

  it('should return false when server returns error', async () => {
    fetch.mockResolvedValue({
      ok: false,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: false, error: 'SMTP error' }),
    });

    const result = await sendEmail();
    expect(result).toBe(false);
    expect(showSendModalMock).toHaveBeenCalledWith('SMTP error');
  });

  // ── CENÁRIO 5: Erro de rede ───────────────────────────────────────────

  it('should return false on network error and show uncertainty message when online', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    fetch.mockRejectedValue(new Error('Network failure'));

    const result = await sendEmail();
    expect(result).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(showSendModalMock).toHaveBeenCalledWith(
      'Não foi possível confirmar o envio — o email pode ter sido enviado. Verifique a caixa de entrada antes de reenviar.'
    );
  });

  // ── CENÁRIO 5B: Envio duplicado / guarda de reentrância ─────────────────

  it('should make a single fetch when called concurrently', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    const [a, b] = await Promise.all([sendEmail(), sendEmail()]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect([a, b]).toContain(false);
    expect([a, b]).toContain(true);
  });

  it('should disable button while sending and re-enable after pending fetch resolves', async () => {
    let resolveFetch;
    fetch.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveFetch = resolve;
        })
    );

    const promise = sendEmail();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(DOM.btnEnviar.disabled).toBe(true);

    resolveFetch({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });
    await promise;
    expect(DOM.btnEnviar.disabled).toBe(false);
  });

  it('should return false and show uncertainty message on non-JSON response without retry', async () => {
    fetch.mockResolvedValue({
      ok: false,
      headers: { get: () => 'text/html' },
      text: () => Promise.resolve('<html>error</html>'),
      json: () => Promise.resolve({}),
    });

    const result = await sendEmail();
    expect(result).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(showSendModalMock).toHaveBeenCalledWith(
      'Não foi possível confirmar o envio — o email pode ter sido enviado. Verifique a caixa de entrada antes de reenviar.'
    );
  });

  it('should log SEND_TIMEOUT with requestId on non-JSON response', async () => {
    fetch.mockResolvedValue({
      ok: false,
      headers: {
        get: key => (key === 'x-nf-request-id' ? 'req-abc' : 'text/html'),
      },
      text: () => Promise.resolve('<html>error</html>'),
      json: () => Promise.resolve({}),
    });

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(telemetryMock).toHaveBeenCalledWith(
      'SEND_TIMEOUT',
      expect.objectContaining({
        requestId: 'req-abc',
        action: 'aguardando a resposta do envio',
        message: 'O servidor não retornou uma resposta válida.',
      })
    );
  });

  it('should show offline message when fetch fails and navigator is offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    fetch.mockRejectedValue(new Error('Network failure'));

    const result = await sendEmail();
    expect(result).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(showSendModalMock).toHaveBeenCalledWith(
      'Sem internet — dados salvos. Conecte-se e clique Enviar novamente.'
    );
  });

  // ── CENÁRIO 6: Body without complemento ───────────────────────────────────

  it('should send body from composeEmail', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true, to: 'test@example.com' }),
    });

    await sendEmail();
    const callBody = JSON.parse(fetch.mock.calls[0][1].body);
    expect(callBody.text).not.toContain('\n\n');
    expect(callBody.text).toBe('UC: 12345\nOS: 67890');
  });

  it('should include UC, OS, date and Setor 1 fields in /api/send body', async () => {
    collectAllDataMock.mockImplementationOnce(() => ({
      iniciais: {
        uc: '12345',
        os: '67890',
        data: '2026-12-16',
        'tipo-ordem': 'CORTE POR FALTA DE PAGAMENTO',
      },
      retorno: {},
      equipamentos: [],
      attachments: [],
      tipoOrdem: 'CORTE POR FALTA DE PAGAMENTO',
    }));
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    await sendEmail();
    const callBody = JSON.parse(fetch.mock.calls[0][1].body);
    expect(callBody).toMatchObject({
      uc: '12345',
      os: '67890',
      data: '2026-12-16',
      iniciais: {
        uc: '12345',
        os: '67890',
        data: '2026-12-16',
        'tipo-ordem': 'CORTE POR FALTA DE PAGAMENTO',
      },
    });
  });

  it('mostra modal e não envia quando a compressão falha', async () => {
    compressMock.mockRejectedValueOnce(new Error('Não foi possível comprimir "foto.jpg".'));

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(showSendModalMock).toHaveBeenCalledWith('Não foi possível comprimir "foto.jpg".');
    expect(telemetryMock).toHaveBeenCalledWith('COMPRESS_FAILED', {
      action: 'compactando os anexos antes do envio',
      message: 'Não foi possível comprimir "anexo".',
      errCode: 'Error',
    });
    expect(markAttemptMock).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('T37 should include attachments fingerprint in snapshot and keep status sent', async () => {
    state.attachments = [new File(['abc'], 'a.jpg', { type: 'image/jpeg' })];
    compressMock.mockImplementation(() =>
      Promise.resolve([{ filename: 'a.jpg', content: 'YWJj', encoding: 'base64' }])
    );
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    const result = await sendEmail();

    expect(result).toBe(true);
    expect(updateStatusMock).toHaveBeenCalledWith(
      'test-uuid-123',
      expect.objectContaining({
        snapshot: expect.objectContaining({
          attachments: fingerprintAttachments([{ filename: 'a.jpg', content: 'YWJj' }]),
        }),
      }),
      'sent'
    );
  });

  it('T37 should mark status changed when attachments are removed during send', async () => {
    state.attachments = [new File(['abc'], 'a.jpg', { type: 'image/jpeg' })];
    compressMock.mockImplementation(() =>
      Promise.resolve([{ filename: 'a.jpg', content: 'YWJj', encoding: 'base64' }])
    );
    let resolveFetch;
    fetch.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveFetch = resolve;
        })
    );

    const promise = sendEmail();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());

    state.attachments = [];
    resolveFetch({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });
    await promise;

    expect(compressMock).toHaveBeenCalledTimes(1);
    expect(updateStatusMock).toHaveBeenCalledWith(
      'test-uuid-123',
      expect.objectContaining({
        snapshot: expect.objectContaining({
          attachments: fingerprintAttachments([{ filename: 'a.jpg', content: 'YWJj' }]),
        }),
      }),
      'changed'
    );
  });

  it('mantém status sent quando o recálculo do fingerprint falha após o envio e as seções não mudaram', async () => {
    const payload = [{ filename: 'a.jpg', content: 'YWJj', encoding: 'base64' }];
    state.attachments = [new File(['abc'], 'a.jpg', { type: 'image/jpeg' })];
    prepareSendAttachmentsMock.mockResolvedValueOnce({ payload, replacements: [] });
    compressMock.mockRejectedValueOnce(new Error('falha ao comprimir'));
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    const result = await sendEmail();

    expect(result).toBe(true);
    expect(compressMock).toHaveBeenCalledTimes(1);
    expect(updateStatusMock).toHaveBeenCalledWith(
      'test-uuid-123',
      expect.objectContaining({
        snapshot: expect.objectContaining({ attachments: fingerprintAttachments(payload) }),
      }),
      'sent'
    );
  });

  it('marca status changed quando o recálculo do fingerprint falha após o envio e as seções mudaram', async () => {
    const payload = [{ filename: 'a.jpg', content: 'YWJj', encoding: 'base64' }];
    state.attachments = [new File(['abc'], 'a.jpg', { type: 'image/jpeg' })];
    prepareSendAttachmentsMock.mockResolvedValueOnce({ payload, replacements: [] });
    compressMock.mockRejectedValueOnce(new Error('falha ao comprimir'));
    fetch.mockImplementation(async () => {
      state.iniciais.uc = '99999';
      return {
        ok: true,
        headers: { get: () => 'application/json' },
        json: () => Promise.resolve({ success: true }),
      };
    });

    const result = await sendEmail();

    expect(result).toBe(true);
    expect(compressMock).toHaveBeenCalledTimes(1);
    expect(updateStatusMock).toHaveBeenCalledWith('test-uuid-123', expect.anything(), 'changed');
  });

  it('mostra modal e não envia quando o total comprimido excede 4 MB', async () => {
    const chars = Math.ceil((MAX_TOTAL_SIZE_BYTES * 4) / 3) + 4;
    compressMock.mockResolvedValueOnce([
      { filename: 'a.jpg', content: 'A'.repeat(chars), encoding: 'base64' },
    ]);

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(showSendModalMock).toHaveBeenCalledWith(
      expect.stringContaining('excedem o limite total de 4 MB')
    );
    expect(markAttemptMock).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  // ── CENÁRIO 7: Troca de registro com envio em andamento ──────────────────

  it('aborta sem fetch e sem sujar os registros quando o registro muda durante a preparação dos anexos', async () => {
    let resolvePrepare;
    prepareSendAttachmentsMock.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolvePrepare = resolve;
        })
    );
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    const promise = sendEmail();
    await vi.waitFor(() => expect(prepareSendAttachmentsMock).toHaveBeenCalled());
    state.currentUUID = 'outro-uuid';
    resolvePrepare({ payload: [], replacements: [] });

    expect(await promise).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(markAttemptMock).not.toHaveBeenCalled();
    expect(clearAttemptMock).not.toHaveBeenCalled();
    expect(updateStatusMock).not.toHaveBeenCalled();
    expect(showSendModalMock).toHaveBeenCalledWith(RECORD_CHANGED_MESSAGE);
  });

  it('aborta e desfaz a tentativa quando o registro muda durante a gravação da tentativa', async () => {
    markAttemptMock.mockImplementationOnce(async () => {
      state.currentUUID = 'outro-uuid';
    });
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(markAttemptMock).toHaveBeenCalledWith('test-uuid-123');
    expect(clearAttemptMock).toHaveBeenCalledWith('test-uuid-123');
    expect(clearAttemptMock).not.toHaveBeenCalledWith('outro-uuid');
    expect(fetch).not.toHaveBeenCalled();
    expect(updateStatusMock).not.toHaveBeenCalled();
    expect(showSendModalMock).toHaveBeenCalledWith(RECORD_CHANGED_MESSAGE);
  });

  it('grava status sent e snapshot no registro enviado quando o registro muda durante o fetch', async () => {
    const originalPdf = new File(['old'], 'doc.pdf', { type: 'application/pdf' });
    const optimizedPdf = new File(['new'], 'doc.pdf', { type: 'application/pdf' });
    const payload = [
      { filename: 'doc.pdf', content: 'bmV3', encoding: 'base64', contentType: 'application/pdf' },
    ];
    state.attachments = [originalPdf];
    prepareSendAttachmentsMock.mockResolvedValueOnce({
      payload,
      replacements: [{ original: originalPdf, optimized: optimizedPdf }],
    });
    const outroAnexo = new File(['outro'], 'outro.jpg', { type: 'image/jpeg' });
    let resolveFetch;
    fetch.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveFetch = resolve;
        })
    );

    const promise = sendEmail();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());

    state.currentUUID = 'outro-uuid';
    state.iniciais.uc = '99999';
    state.attachments = [outroAnexo];
    resolveFetch({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    expect(await promise).toBe(true);
    expect(updateStatusMock).toHaveBeenCalledWith(
      'test-uuid-123',
      expect.objectContaining({
        snapshot: expect.objectContaining({
          iniciais: { uc: '12345', os: '67890', 'tipo-ordem': 'CORTE POR FALTA DE PAGAMENTO' },
          attachments: fingerprintAttachments(payload),
        }),
      }),
      'sent'
    );
    // Estado em memória do registro atual permanece intocado.
    expect(state.status).toBe('draft');
    expect(state._lastSeenUpdatedAt).toBeNull();
    expect(state.iniciais.uc).toBe('99999');
    expect(state.attachments).toEqual([outroAnexo]);
    expect(saveStateMock).toHaveBeenCalledTimes(1);
  });

  it('limpa a tentativa no registro enviado quando fica offline após troca de registro durante o fetch', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    fetch.mockImplementation(async () => {
      state.currentUUID = 'outro-uuid';
      throw new Error('Network failure');
    });

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(markAttemptMock).toHaveBeenCalledWith('test-uuid-123');
    expect(clearAttemptMock).toHaveBeenCalledWith('test-uuid-123');
    expect(clearAttemptMock).not.toHaveBeenCalledWith('outro-uuid');
  });

  it('limpa a tentativa no registro enviado no 401 após troca de registro durante o fetch', async () => {
    localStorage.setItem('auth_tecnico', 'Ana Souza');
    fetch.mockImplementation(async () => {
      state.currentUUID = 'outro-uuid';
      return {
        ok: false,
        status: 401,
        headers: { get: () => 'application/json' },
        json: () => Promise.resolve({ error: 'Sessão expirada.', code: 'AUTH_REQUIRED' }),
      };
    });

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(clearAttemptMock).toHaveBeenCalledWith('test-uuid-123');
    expect(clearAttemptMock).not.toHaveBeenCalledWith('outro-uuid');
  });

  it('limpa a tentativa no registro enviado em erro definitivo após troca de registro durante o fetch', async () => {
    fetch.mockImplementation(async () => {
      state.currentUUID = 'outro-uuid';
      return {
        ok: false,
        headers: { get: () => 'application/json' },
        json: () => Promise.resolve({ success: false, error: 'SMTP error' }),
      };
    });

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(markAttemptMock).toHaveBeenCalledWith('test-uuid-123');
    expect(clearAttemptMock).toHaveBeenCalledWith('test-uuid-123');
    expect(clearAttemptMock).not.toHaveBeenCalledWith('outro-uuid');
  });

  // ── CENÁRIO 8: Resposta JSON ilegível e timeout de rede ────────────────

  it('trata corpo JSON que não faz parse como envio incerto e mantém a tentativa', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: key => (key === 'x-nf-request-id' ? 'req-json' : 'application/json') },
      json: () => Promise.reject(new SyntaxError('Unexpected end of JSON input')),
    });

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(clearAttemptMock).not.toHaveBeenCalled();
    expect(showSendModalMock).toHaveBeenCalledWith(UNCERTAIN_SEND_MESSAGE);
    expect(telemetryMock).toHaveBeenCalledWith(
      'SEND_TIMEOUT',
      expect.objectContaining({
        requestId: 'req-json',
        action: 'aguardando a resposta do envio',
        message: 'O servidor não retornou uma resposta válida.',
      })
    );
    expect(DOM.btnEnviar.disabled).toBe(false);
  });

  it('trata JSON null como envio incerto e mantém a tentativa', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve(null),
    });

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(clearAttemptMock).not.toHaveBeenCalled();
    expect(showSendModalMock).toHaveBeenCalledWith(UNCERTAIN_SEND_MESSAGE);
    expect(telemetryMock).toHaveBeenCalledWith('SEND_TIMEOUT', expect.objectContaining({}));
  });

  it('trata JSON em array como envio incerto e mantém a tentativa', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve([{ success: true }]),
    });

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(clearAttemptMock).not.toHaveBeenCalled();
    expect(showSendModalMock).toHaveBeenCalledWith(UNCERTAIN_SEND_MESSAGE);
    expect(showSendModalMock).not.toHaveBeenCalledWith('Email enviado com sucesso!', {
      offerNew: true,
    });
  });

  it('em 401 com corpo JSON inválido ainda limpa a tentativa e expira a sessão', async () => {
    localStorage.setItem('auth_tecnico', 'Ana Souza');
    fetch.mockResolvedValue({
      ok: false,
      status: 401,
      headers: { get: () => 'application/json' },
      json: () => Promise.reject(new SyntaxError('bad json')),
    });

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(clearAttemptMock).toHaveBeenCalledWith('test-uuid-123');
    expect(localStorage.getItem('auth_tecnico')).toBeNull();
    expect(showSendModalMock).not.toHaveBeenCalled();
  });

  it('em 401 sem JSON ainda limpa a tentativa e expira a sessão', async () => {
    localStorage.setItem('auth_tecnico', 'Ana Souza');
    fetch.mockResolvedValue({
      ok: false,
      status: 401,
      headers: { get: () => 'text/html' },
      text: () => Promise.resolve('<html>Unauthorized</html>'),
      json: () => Promise.resolve({}),
    });

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(clearAttemptMock).toHaveBeenCalledWith('test-uuid-123');
    expect(localStorage.getItem('auth_tecnico')).toBeNull();
    expect(showSendModalMock).not.toHaveBeenCalled();
  });

  it('limpa a tentativa no 500 definitivo sem ambiguous', async () => {
    fetch.mockResolvedValue({
      ok: false,
      status: 500,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ error: 'Erro interno ao enviar o email. Tente novamente.' }),
    });

    const result = await sendEmail();

    expect(result).toBe(false);
    expect(clearAttemptMock).toHaveBeenCalledWith('test-uuid-123');
    expect(showSendModalMock).toHaveBeenCalledWith(
      'Erro interno ao enviar o email. Tente novamente.'
    );
    expect(showSendModalMock).not.toHaveBeenCalledWith(UNCERTAIN_SEND_MESSAGE);
  });

  it('trata o timeout do envio como incerto, mantendo a tentativa e liberando o botão', async () => {
    vi.useFakeTimers();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    fetch.mockImplementation(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => {
            const error = new Error('The operation was aborted.');
            error.name = 'AbortError';
            reject(error);
          });
        })
    );

    const promise = sendEmail();
    await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS);
    const result = await promise;

    expect(result).toBe(false);
    expect(clearAttemptMock).not.toHaveBeenCalled();
    expect(showSendModalMock).toHaveBeenCalledWith(UNCERTAIN_SEND_MESSAGE);
    expect(telemetryMock).toHaveBeenCalledWith(
      'SEND_TIMEOUT',
      expect.objectContaining({ errCode: 'AbortError' })
    );
    expect(DOM.btnEnviar.disabled).toBe(false);
    expect(DOM.btnEnviar.querySelector('.btn-label').textContent).toBe('Enviar');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('não limpa a tentativa no timeout nem quando o navegador fica offline', async () => {
    vi.useFakeTimers();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    fetch.mockImplementation(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => {
            const error = new Error('The operation was aborted.');
            error.name = 'AbortError';
            reject(error);
          });
        })
    );

    const promise = sendEmail();
    await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS);
    const result = await promise;

    expect(result).toBe(false);
    expect(clearAttemptMock).not.toHaveBeenCalled();
    expect(showSendModalMock).toHaveBeenCalledWith(UNCERTAIN_SEND_MESSAGE);
    expect(showSendModalMock).not.toHaveBeenCalledWith(expect.stringContaining('Sem internet'));
  });

  it('envia sem signal quando o ambiente não tem AbortController', async () => {
    vi.stubGlobal('AbortController', undefined);
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    const result = await sendEmail();

    expect(result).toBe(true);
    expect(fetch.mock.calls[0][1]).not.toHaveProperty('signal');
  });

  // ── CENÁRIO 9: Ordem do modal de sucesso ───────────────────────────────

  it('mostra o modal de sucesso somente depois de persistir o status do envio', async () => {
    fetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ success: true }),
    });

    await sendEmail();

    expect(showSendModalMock).toHaveBeenCalledWith('Email enviado com sucesso!', {
      offerNew: true,
    });
    expect(updateStatusMock.mock.invocationCallOrder[0]).toBeLessThan(
      showSendModalMock.mock.invocationCallOrder[0]
    );
  });
});
