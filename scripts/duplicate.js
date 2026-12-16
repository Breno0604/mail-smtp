import { DOM } from './dom.js';
import { state } from './state.js';
import { getRecord } from './db.js';
import { formatDate } from './utils.js';
import { showModalElements } from './ui.js';
import { logClientEvent } from './telemetry.js';

export async function checkDuplicate() {
  const uuid = state.currentUUID;
  if (!uuid) return true;

  try {
    const record = await getRecord(uuid);
    if (!record) return true;

    if (record.status === 'sent') {
      const os = record.iniciais?.os || '—';
      const sentAt = record.sentData?.sentAt
        ? formatDate(record.sentData.sentAt)
        : 'data desconhecida';

      DOM.dupModalTitle.textContent = 'Registro já enviado';

      const bodyContent =
        `Este registro (OS #${os}) já foi enviado com sucesso em ${sentAt}. ` +
        'Deseja realizar um novo envio mesmo assim?';

      return showModalElements(
        DOM.dupModal,
        DOM.dupModalBody,
        DOM.dupModalConfirm,
        DOM.dupModalCancel,
        bodyContent
      );
    }

    if (record.lastAttemptAt) {
      DOM.dupModalTitle.textContent = 'Envio não confirmado';

      const bodyContent =
        `Este registro teve uma tentativa de envio em ${formatDate(record.lastAttemptAt)} ` +
        'que não foi confirmada. O email pode ter sido enviado. Deseja reenviar mesmo assim?';

      return showModalElements(
        DOM.dupModal,
        DOM.dupModalBody,
        DOM.dupModalConfirm,
        DOM.dupModalCancel,
        bodyContent
      );
    }

    return true;
  } catch (err) {
    logClientEvent('DUP_CHECK_FAILED', {
      action: 'verificando se o registro já foi enviado',
      message: err?.message,
      errCode: err?.name,
    });
    return true;
  }
}
