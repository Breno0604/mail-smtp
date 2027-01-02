import { DOM } from './dom.js';
import { state } from './state.js';
import { updateRecordStatus, markSendAttempt, clearSendAttempt } from './db.js';
import { showSendModal, showConfirm } from './ui.js';
import { checkDuplicate } from './duplicate.js';
import { compressAttachments, getTotalAttachmentBytes } from './compress.js';
import { prepareSendAttachments } from './send-attachments.js';
import { MAX_TOTAL_SIZE_MB, MAX_TOTAL_SIZE_BYTES } from './limits.js';
import { validateAll, validateCoordinates } from './validation.js';
import { waitForAttachmentProcessing } from './attachment-processing.js';
import { collectAllData } from './collectors.js';
import { composeEmail } from './email.js';
import { saveState, enqueuePersistence, comparableJson } from './persistence.js';
import { fingerprintAttachments } from './utils.js';
import { logClientEvent } from './telemetry.js';
import { expireSession } from './auth.js';

let isSending = false;

const UNCERTAIN_SEND_MESSAGE =
  'Não foi possível confirmar o envio — o email pode ter sido enviado. Verifique a caixa de entrada antes de reenviar.';

const RECORD_CHANGED_MESSAGE =
  'O registro aberto foi trocado durante o envio \u2014 nenhum email foi enviado. Abra o registro novamente e clique Enviar.';

const SAVE_FAILED_MESSAGE =
  'Não foi possível salvar o registro antes do envio. Nenhum email foi enviado. Tente novamente.';

// Rede que aceita a conexão e não responde: sem prazo o botão ficaria em
// "Enviando..." indefinidamente.
export const SEND_TIMEOUT_MS = 20000;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clearAttemptBestEffort(uuid) {
  if (!uuid) return;
  enqueuePersistence(() => clearSendAttempt(uuid)).catch(() => {});
}

function redactAttachmentNames(message) {
  return String(message || '').replace(/"[^"]*"/g, '"anexo"');
}

// Resposta que não dá para interpretar: o email pode ter saído, então avisa
// que o envio é incerto e mantém a tentativa pendente.
function reportUnreadableResponse(res) {
  logClientEvent('SEND_TIMEOUT', {
    requestId: res.headers?.get?.('x-nf-request-id') || undefined,
    action: 'aguardando a resposta do envio',
    message: 'O servidor não retornou uma resposta válida.',
  });
  showSendModal(UNCERTAIN_SEND_MESSAGE);
}

function setSendButtonLabel(btn, text) {
  const label = btn?.querySelector?.('.btn-label');
  if (label) label.textContent = text;
  else if (btn) btn.textContent = text;
}

export async function sendEmail() {
  if (isSending) return false;
  isSending = true;
  const btn = DOM.btnEnviar;
  btn.disabled = true;
  try {
    await waitForAttachmentProcessing();
    if (!validateAll()) return false;

    const canProceed = await checkDuplicate();
    if (!canProceed) return false;

    if (state.status === 'changed') {
      const confirmed = await showConfirm(
        'Este registro j\u00e1 foi enviado anteriormente e sofreu altera\u00e7\u00f5es ap\u00f3s o envio. Deseja reenvi\u00e1-lo?',
        'Reenviar',
        { title: 'Reenviar registro' }
      );
      if (!confirmed) return false;
    }

    // validateAll aprovou UC/OS: libera o gate de gravação e garante o registro
    // persistido antes de qualquer envio (mesmo sem eventos input/change no DOM).
    if (!state.iniciaisValido) state.iniciaisValido = true;
    const saved = await saveState();
    if (!saved || !state.currentUUID) {
      showSendModal(SAVE_FAILED_MESSAGE);
      return false;
    }

    // Última barreira: revalida as coordenadas imediatamente antes de enviar,
    // para que nenhum evento ou caminho alternativo burle a regra depois do
    // validateAll() (há passos assíncronos entre a validação e o envio).
    if (!validateCoordinates()) return false;

    const uc = state.iniciais?.uc || '\u2014';
    const os = state.iniciais?.os || '\u2014';
    const tipoLabel = DOM.tipoOrdem?.options[DOM.tipoOrdem.selectedIndex]?.text || '\u2014';
    const subject = `RETORNO DE ORDEM UC ${uc} OS ${os} - ${tipoLabel}`;

    // Registro efetivamente enviado: capturado depois do save, antes dos awaits
    // seguintes (preparo dos anexos), para que tentativa, status e snapshot
    // nunca sejam gravados no registro que o usuário abrir depois.
    const sentUuid = state.currentUUID;
    const collectedData = collectAllData();
    const text = composeEmail(collectedData);
    const recordContext = {
      uc: collectedData.iniciais?.uc || '',
      os: collectedData.iniciais?.os || '',
      data: collectedData.iniciais?.data || '',
    };

    // Snapshot do que está sendo enviado: se o usuário editar durante um
    // envio lento, o status final vira 'changed' em vez de esconder a edição.
    const snapshotSections = JSON.parse(
      JSON.stringify({
        iniciais: collectedData.iniciais || {},
        retorno: collectedData.retorno || {},
        equipamentos: collectedData.equipamentos || {},
      })
    );

    const originalAttachments = state.attachments.slice();
    let prepared;
    let attachments;
    try {
      prepared = await prepareSendAttachments(originalAttachments, {
        maxTotalBytes: MAX_TOTAL_SIZE_BYTES,
        onOptimizingPdf: () => {
          setSendButtonLabel(btn, 'Otimizando PDF...');
          btn.setAttribute('aria-busy', 'true');
          btn.classList.add('is-loading');
        },
      });
      attachments = prepared.payload;
    } catch (err) {
      console.error('[send] compress error:', err);
      logClientEvent('COMPRESS_FAILED', {
        action: 'compactando os anexos antes do envio',
        message: redactAttachmentNames(err?.message),
        errCode: err?.name,
      });
      showSendModal(err?.message || 'Não foi possível processar os anexos. Tente novamente.');
      return false;
    }

    // Troca de registro durante o preparo: aborta antes de marcar tentativa e
    // de chamar o servidor (nenhum dos dois registros fica com marca pendente).
    if (state.currentUUID !== sentUuid) {
      showSendModal(RECORD_CHANGED_MESSAGE);
      return false;
    }

    const sentSnapshot = { ...snapshotSections, attachments: fingerprintAttachments(attachments) };

    const totalBytes = getTotalAttachmentBytes(attachments);
    if (totalBytes > MAX_TOTAL_SIZE_BYTES) {
      const totalMB = (totalBytes / (1024 * 1024)).toFixed(1).replace('.', ',');
      showSendModal(
        `Os anexos somam ${totalMB} MB após a compressão e excedem o limite total de ${MAX_TOTAL_SIZE_MB} MB. Remova ou substitua anexos antes de enviar.`
      );
      return false;
    }

    setSendButtonLabel(btn, 'Enviando...');
    btn.setAttribute('aria-busy', 'true');
    btn.classList.add('is-loading');

    // Persiste a tentativa antes do fetch: um reload no meio do envio deixa
    // lastAttemptAt, e o próximo envio avisa sobre a possível duplicata.
    if (sentUuid) {
      try {
        await enqueuePersistence(() => markSendAttempt(sentUuid));
      } catch (err) {
        console.warn('[send] Falha ao registrar tentativa de envio:', err);
        logClientEvent('SEND_ATTEMPT_FAILED', {
          action: 'registrando a tentativa de envio',
          message: err?.message,
          errCode: err?.name,
        });
      }
    }

    // A gravação da tentativa também é assíncrona: se o registro mudou nesse
    // intervalo, desfaz a marca e aborta antes do fetch.
    if (state.currentUUID !== sentUuid) {
      clearAttemptBestEffort(sentUuid);
      showSendModal(RECORD_CHANGED_MESSAGE);
      return false;
    }

    let res;
    let sendTimeoutId = null;
    // shortcut: o prazo cobre só a resposta inicial do fetch; um corpo que
    // pare depois dos headers não tem prazo — proteger se houver relato.
    try {
      const Controller = globalThis.AbortController;
      const controller = typeof Controller === 'function' ? new Controller() : null;
      if (controller) sendTimeoutId = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
      res = await fetch('/api/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        ...(controller ? { signal: controller.signal } : {}),
        body: JSON.stringify({
          subject,
          text,
          attachments,
          iniciais: collectedData.iniciais,
          ...recordContext,
        }),
      });
    } catch (fetchErr) {
      console.error('[send] Fetch error:', fetchErr.message);
      if (fetchErr?.name === 'AbortError') {
        // Prazo estourado com o request possivelmente já no servidor: mesmo
        // offline não dá para afirmar que o email não saiu.
        logClientEvent('SEND_TIMEOUT', {
          action: 'aguardando a resposta do envio',
          message: `O servidor não respondeu em ${SEND_TIMEOUT_MS / 1000} s.`,
          errCode: fetchErr?.name,
        });
        showSendModal(UNCERTAIN_SEND_MESSAGE);
      } else if (!navigator.onLine) {
        // Offline: o request nunca saiu — definitivamente não enviado.
        clearAttemptBestEffort(sentUuid);
        showSendModal('Sem internet \u2014 dados salvos. Conecte-se e clique Enviar novamente.');
      } else {
        logClientEvent('SEND_NETWORK', {
          action: 'enviando o email',
          message: fetchErr?.message,
          errCode: fetchErr?.name,
        });
        showSendModal(UNCERTAIN_SEND_MESSAGE);
      }
      return false;
    } finally {
      if (sendTimeoutId) clearTimeout(sendTimeoutId);
    }

    // Sessão inválida: o servidor recusou antes de tentar enviar, mesmo que o
    // corpo venha vazio ou inválido. Mantém o formulário preenchido e volta
    // para a tela de entrada.
    if (res.status === 401) {
      clearAttemptBestEffort(sentUuid);
      expireSession();
      return false;
    }

    const ct = res.headers?.get?.('content-type') || '';
    if (!ct.includes('application/json')) {
      const snippet = (await res.text().catch(() => '')).slice(0, 200);
      console.error('[send] Non-JSON response:', snippet);
      reportUnreadableResponse(res);
      return false;
    }

    let data = null;
    try {
      data = await res.json();
    } catch (err) {
      console.error('[send] Invalid JSON response:', err?.message);
    }
    if (!isPlainObject(data)) {
      console.error('[send] Unreadable JSON body');
      reportUnreadableResponse(res);
      return false;
    }

    if (res.ok && data.success) {
      if (sentUuid) {
        const isSameRecord = state.currentUUID === sentUuid;
        if (isSameRecord) {
          for (const { original, optimized } of prepared.replacements) {
            const index = state.attachments.indexOf(original);
            if (index !== -1) state.attachments[index] = optimized;
          }
        }
        let currentFingerprint = '';
        if (isSameRecord && state.attachments.length > 0) {
          try {
            currentFingerprint = fingerprintAttachments(
              await compressAttachments(state.attachments)
            );
          } catch (_err) {
            currentFingerprint = null;
          }
        }
        const stillSameRecord = state.currentUUID === sentUuid;
        const currentSections = {
          iniciais: state.iniciais,
          retorno: state.retorno,
          equipamentos: state.equipamentos,
        };
        const sentSections = {
          iniciais: sentSnapshot.iniciais,
          retorno: sentSnapshot.retorno,
          equipamentos: sentSnapshot.equipamentos,
        };
        // Fingerprint desconhecido (compressAttachments falhou): compara só as
        // seções, como determineRecordStatus (persistence.js), para não marcar
        // 'changed' falso por causa dos anexos.
        const currentComparable =
          currentFingerprint === null
            ? comparableJson(currentSections)
            : comparableJson({ ...currentSections, attachments: currentFingerprint });
        const sentComparable =
          currentFingerprint === null ? comparableJson(sentSections) : comparableJson(sentSnapshot);
        const finalStatus =
          stillSameRecord && currentComparable === sentComparable
            ? 'sent'
            : stillSameRecord
              ? 'changed'
              : 'sent';
        try {
          const updated = await enqueuePersistence(() =>
            updateRecordStatus(
              sentUuid,
              { subject, sentAt: new Date().toISOString(), snapshot: sentSnapshot },
              finalStatus
            )
          );
          if (updated && state.currentUUID === sentUuid) {
            state.status = updated.status;
            state._lastSeenUpdatedAt = updated.updatedAt;
          }
          if (prepared.replacements.length > 0 && state.currentUUID === sentUuid) {
            await saveState();
          }
        } catch (err) {
          console.warn('[send] Falha ao persistir status sent:', err);
          logClientEvent('SENT_STATUS_FAILED', {
            action: 'atualizando o status do envio',
            message: err?.message,
            errCode: err?.name,
          });
        }
      }
      // O email já saiu: o modal de sucesso vem depois de tentar persistir o
      // status (falha de gravação é só logada em SENT_STATUS_FAILED).
      showSendModal('Email enviado com sucesso!', { offerNew: true });
      return true;
    }

    if (data.ambiguous) {
      showSendModal(UNCERTAIN_SEND_MESSAGE);
      return false;
    }

    // Resposta JSON definitiva do servidor: email não foi enviado.
    clearAttemptBestEffort(sentUuid);
    showSendModal(data.error || 'Erro ao enviar email.');
    return false;
  } finally {
    isSending = false;
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    btn.classList.remove('is-loading');
    setSendButtonLabel(btn, 'Enviar');
  }
}
