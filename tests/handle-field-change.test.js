import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';

const telemetryMock = vi.hoisted(() => vi.fn());
vi.mock('../scripts/telemetry.js', () => ({ logClientEvent: telemetryMock }));
vi.mock('../scripts/send-warmup.js', () => ({ scheduleSendWarmup: vi.fn() }));

import { createTestDOM } from './helpers/dom-fixture.js';
import { state, createDefaultEquipamentos } from '../scripts/state.js';
import { getAllRecords, deleteRecord } from '../scripts/db.js';
import { renderIniciais } from '../scripts/iniciais.js';
import { renderEquipamentos } from '../scripts/equipment.js';
import { cancelDebouncedSave } from '../scripts/persistence.js';
import '../scripts/app.js';

const TEXTUAL_INPUT_TYPES = new Set(['text', 'search', 'tel', 'url', 'email', 'password']);

function isTextualControl(el) {
  if (el.tagName === 'TEXTAREA') return true;
  return el.tagName === 'INPUT' && TEXTUAL_INPUT_TYPES.has(el.type);
}

function spySelectionRangeThrowingForNonTextual() {
  const original = HTMLInputElement.prototype.setSelectionRange;
  return vi.spyOn(HTMLInputElement.prototype, 'setSelectionRange').mockImplementation(function (
    start,
    end,
    ...rest
  ) {
    if (!isTextualControl(this)) {
      const error = new Error(
        "Failed to execute 'setSelectionRange' on 'HTMLInputElement': The input element's type does not support selection."
      );
      error.name = 'InvalidStateError';
      throw error;
    }
    return original.call(this, start, end, ...rest);
  });
}

function dispatchInputAndChange(element) {
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

function createInput(type, value) {
  const input = document.createElement('input');
  input.type = type;
  input.value = value;
  document.body.appendChild(input);
  return input;
}

function resetState() {
  state.iniciais = {};
  state.retorno = {};
  state.equipamentos = createDefaultEquipamentos();
  state.attachments = [];
  state.iniciaisValido = false;
  state.currentUUID = '';
  state._createdAt = null;
}

describe('handleFieldChange — campos não textuais não sofrem uppercase/seleção', () => {
  beforeAll(async () => {
    localStorage.clear();
    resetState();
    createTestDOM();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await new Promise(resolve => setTimeout(resolve, 50));
    cancelDebouncedSave();
    for (const record of await getAllRecords()) await deleteRecord(record.uuid);
    localStorage.clear();
  });

  beforeEach(() => {
    createTestDOM();
    resetState();
    renderIniciais();
    renderEquipamentos();
    localStorage.clear();
    telemetryMock.mockClear();
  });

  afterEach(async () => {
    cancelDebouncedSave();
    vi.restoreAllMocks();
    for (const record of await getAllRecords()) await deleteRecord(record.uuid);
  });

  it('checkbox de equipamento focado não lança erro, mantém value "on" e não gera APP_ERROR', () => {
    const checkbox = document.querySelector('#checkboxes-instalados input[type="checkbox"]');
    expect(checkbox).toBeTruthy();
    expect(checkbox.value).toBe('on');

    const selectionSpy = spySelectionRangeThrowingForNonTextual();
    const windowErrors = [];
    const onWindowError = event => windowErrors.push(event.error || event.message);
    window.addEventListener('error', onWindowError);

    try {
      checkbox.focus();
      expect(document.activeElement).toBe(checkbox);
      checkbox.checked = true;

      expect(() => dispatchInputAndChange(checkbox)).not.toThrow();
    } finally {
      window.removeEventListener('error', onWindowError);
    }

    expect(checkbox.value).toBe('on');
    expect(selectionSpy).not.toHaveBeenCalled();
    expect(windowErrors).toEqual([]);
    expect(telemetryMock.mock.calls.filter(([code]) => code === 'APP_ERROR')).toEqual([]);
  });

  it('checkbox, radio, number, date e time não mutam value nem chamam setSelectionRange', () => {
    const controls = [
      createInput('checkbox', 'on'),
      createInput('radio', 'on'),
      createInput('number', '123'),
      createInput('date', '2026-12-18'),
      createInput('time', '10:30'),
    ];
    const selectionSpy = spySelectionRangeThrowingForNonTextual();
    const windowErrors = [];
    const onWindowError = event => windowErrors.push(event.error || event.message);
    window.addEventListener('error', onWindowError);

    try {
      for (const control of controls) {
        control.focus();
        expect(() => dispatchInputAndChange(control)).not.toThrow();
      }
    } finally {
      window.removeEventListener('error', onWindowError);
    }

    expect(controls.map(control => control.value)).toEqual([
      'on',
      'on',
      '123',
      '2026-12-18',
      '10:30',
    ]);
    expect(selectionSpy).not.toHaveBeenCalled();
    expect(windowErrors).toEqual([]);
    expect(telemetryMock).not.toHaveBeenCalled();
  });

  it('input de texto continua convertendo para maiúsculas preservando a seleção', () => {
    const input = createInput('text', 'abc');
    input.focus();
    input.setSelectionRange(1, 1);

    dispatchInputAndChange(input);

    expect(input.value).toBe('ABC');
    expect(input.selectionStart).toBe(1);
    expect(input.selectionEnd).toBe(1);
  });

  it('textarea continua convertendo para maiúsculas preservando a seleção', () => {
    const textarea = document.createElement('textarea');
    textarea.value = 'abc';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.setSelectionRange(1, 2);

    dispatchInputAndChange(textarea);

    expect(textarea.value).toBe('ABC');
    expect(textarea.selectionStart).toBe(1);
    expect(textarea.selectionEnd).toBe(2);
  });
});
