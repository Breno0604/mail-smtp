import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { checkDuplicate } from '../scripts/duplicate.js';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state } from '../scripts/state.js';
import { saveDraft, getAllRecords, deleteRecord } from '../scripts/db.js';

describe('duplicate', () => {
  async function clearDB() {
    const records = await getAllRecords();
    for (const r of records) {
      await deleteRecord(r.uuid);
    }
  }

  beforeEach(async () => {
    createTestDOM();
    state.currentUUID = '';
    await clearDB();
  });

  describe('checkDuplicate', () => {
    it('should resolve true when no currentUUID', async () => {
      state.currentUUID = '';
      const result = await checkDuplicate();
      expect(result).toBe(true);
    });

    it('should resolve true when record does not exist', async () => {
      state.currentUUID = 'non-existent-uuid';
      const result = await checkDuplicate();
      expect(result).toBe(true);
    });

    it('should resolve true when record status is not "sent"', async () => {
      state.currentUUID = 'draft-uuid';
      await saveDraft({
        uuid: 'draft-uuid',
        status: 'draft',
        iniciais: { uc: '123', os: '456' },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });
      const result = await checkDuplicate();
      expect(result).toBe(true);
    });

    it('should show modal when record was already sent', async () => {
      state.currentUUID = 'sent-uuid';
      await saveDraft({
        uuid: 'sent-uuid',
        status: 'sent',
        iniciais: { uc: '123', os: '456' },
        sentData: {
          to: ['test@example.com'],
          subject: 'Test',
          sentAt: '2024-03-15T12:00:00.000Z',
        },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      const promise = checkDuplicate();
      // Wait briefly for the promise microtask
      await new Promise(resolve => setTimeout(resolve, 200));

      // Modal should be visible
      expect(DOM.dupModal.classList.contains('hidden')).toBe(false);
      expect(DOM.dupModalTitle.textContent).toBe('Registro já enviado');
      expect(DOM.dupModalBody.innerHTML).toContain('456');

      // Click confirm to resolve
      DOM.dupModalConfirm.click();
      const result = await promise;
      expect(result).toBe(true);
    });

    it('should resolve false when user clicks cancel on sent modal', async () => {
      state.currentUUID = 'sent-uuid-2';
      await saveDraft({
        uuid: 'sent-uuid-2',
        status: 'sent',
        iniciais: { uc: '789', os: '012' },
        sentData: {
          to: ['test@example.com'],
          subject: 'Test',
          sentAt: '2024-03-15T12:00:00.000Z',
        },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      const promise = checkDuplicate();
      await new Promise(resolve => setTimeout(resolve, 200));

      expect(DOM.dupModal.classList.contains('hidden')).toBe(false);
      DOM.dupModalCancel.click();
      const result = await promise;
      expect(result).toBe(false);
    });

    it('should show unconfirmed-attempt modal when lastAttemptAt exists without sent status', async () => {
      state.currentUUID = 'attempt-uuid';
      await saveDraft({
        uuid: 'attempt-uuid',
        status: 'draft',
        iniciais: { uc: '123', os: '456' },
        lastAttemptAt: '2024-03-15T12:00:00.000Z',
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      const promise = checkDuplicate();
      await new Promise(resolve => setTimeout(resolve, 200));

      expect(DOM.dupModal.classList.contains('hidden')).toBe(false);
      expect(DOM.dupModalTitle.textContent).toBe('Envio não confirmado');
      expect(DOM.dupModalBody.textContent).toContain('não foi confirmada');
      expect(DOM.dupModalBody.textContent).toContain('pode ter sido enviado');

      DOM.dupModalConfirm.click();
      const result = await promise;
      expect(result).toBe(true);
    });

    it('should resolve false when user cancels the unconfirmed-attempt modal', async () => {
      state.currentUUID = 'attempt-uuid-2';
      await saveDraft({
        uuid: 'attempt-uuid-2',
        status: 'draft',
        iniciais: { uc: '123', os: '456' },
        lastAttemptAt: '2024-03-15T12:00:00.000Z',
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      const promise = checkDuplicate();
      await new Promise(resolve => setTimeout(resolve, 200));

      expect(DOM.dupModalTitle.textContent).toBe('Envio não confirmado');
      DOM.dupModalCancel.click();
      const result = await promise;
      expect(result).toBe(false);
    });

    it('should prioritize sent modal over unconfirmed attempt', async () => {
      state.currentUUID = 'sent-plus-attempt';
      await saveDraft({
        uuid: 'sent-plus-attempt',
        status: 'sent',
        iniciais: { uc: '123', os: '456' },
        lastAttemptAt: '2024-03-15T12:00:00.000Z',
        sentData: {
          subject: 'Test',
          sentAt: '2024-03-15T12:00:00.000Z',
        },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      const promise = checkDuplicate();
      await new Promise(resolve => setTimeout(resolve, 200));

      expect(DOM.dupModalTitle.textContent).toBe('Registro já enviado');

      DOM.dupModalConfirm.click();
      await promise;
    });

    it('should not interpret HTML in the sent modal body when os contains markup', async () => {
      const payload = '<img src=x onerror="window.__xss=1">';
      state.currentUUID = 'xss-sent-uuid';
      await saveDraft({
        uuid: 'xss-sent-uuid',
        status: 'sent',
        iniciais: { uc: '123', os: payload },
        sentData: {
          subject: 'Test',
          sentAt: '2024-03-15T12:00:00.000Z',
        },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      const promise = checkDuplicate();
      await new Promise(resolve => setTimeout(resolve, 200));

      expect(DOM.dupModalTitle.textContent).toBe('Registro já enviado');
      expect(DOM.dupModalBody.querySelector('img')).toBeNull();
      expect(DOM.dupModalBody.textContent).toContain(payload);
      expect(window.__xss).toBeUndefined();

      DOM.dupModalConfirm.click();
      await promise;
    });

    it('should not create img elements in the unconfirmed-attempt modal body', async () => {
      state.currentUUID = 'xss-attempt-uuid';
      await saveDraft({
        uuid: 'xss-attempt-uuid',
        status: 'draft',
        iniciais: { uc: '123', os: '<img src=x onerror="window.__xss=1">' },
        lastAttemptAt: '2024-03-15T12:00:00.000Z',
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      const promise = checkDuplicate();
      await new Promise(resolve => setTimeout(resolve, 200));

      expect(DOM.dupModalTitle.textContent).toBe('Envio não confirmado');
      expect(DOM.dupModalBody.querySelector('img')).toBeNull();
      expect(DOM.dupModalBody.textContent).toContain('pode ter sido enviado');
      expect(window.__xss).toBeUndefined();

      DOM.dupModalCancel.click();
      await promise;
    });

    it('should hide modal after confirm', async () => {
      state.currentUUID = 'sent-uuid-3';
      await saveDraft({
        uuid: 'sent-uuid-3',
        status: 'sent',
        iniciais: { uc: '111', os: '222' },
        sentData: {
          to: ['test@example.com'],
          subject: 'Test',
          sentAt: '2024-03-15T12:00:00.000Z',
        },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      const promise = checkDuplicate();
      await new Promise(resolve => setTimeout(resolve, 200));

      DOM.dupModalConfirm.click();
      await promise;
      expect(DOM.dupModal.classList.contains('hidden')).toBe(true);
    });

    it('should hide modal after cancel', async () => {
      state.currentUUID = 'sent-uuid-4';
      await saveDraft({
        uuid: 'sent-uuid-4',
        status: 'sent',
        iniciais: { uc: '333', os: '444' },
        sentData: {
          to: ['test@example.com'],
          subject: 'Test',
          sentAt: '2024-03-15T12:00:00.000Z',
        },
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        equipamentos: [],
        attachments: [],
      });

      const promise = checkDuplicate();
      await new Promise(resolve => setTimeout(resolve, 200));

      DOM.dupModalCancel.click();
      await promise;
      expect(DOM.dupModal.classList.contains('hidden')).toBe(true);
    });
  });
});
