import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import { JSDOM } from 'jsdom';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state } from '../scripts/state.js';
import { closeSidebar, initSidebarFilter } from '../scripts/sidebar.js';
import { setFieldError, clearFieldError, showConfirm, showSendModal } from '../scripts/ui.js';
import { renderEquipamentos, toggleFieldVisibility } from '../scripts/equipment.js';
import { createEmptyEquipmentValues, createEmptyCheckboxes } from '../scripts/equipment-keys.js';
import { openDatePicker } from '../scripts/datepicker.js';
import { openTimePicker } from '../scripts/timepicker.js';

const root = path.resolve(__dirname, '..');

const staticDocument = () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf-8');
  return new JSDOM(html).window.document;
};

const keydown = (target, key, options = {}) =>
  target.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, ...options }));

const IS_HIDDEN = el =>
  el.type === 'hidden' ||
  el.classList.contains('hidden') ||
  /display\s*:\s*none/i.test(el.getAttribute('style') || '');

beforeEach(() => {
  createTestDOM();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('UI refinement — index.html estático', () => {
  it('viewport cobre largura e notch sem resize de conteúdo pelo teclado', () => {
    const doc = staticDocument();
    const meta = doc.querySelector('meta[name="viewport"]');
    expect(meta).toBeTruthy();
    const content = meta.getAttribute('content') || '';
    expect(content).toContain('width=device-width');
    expect(content).toContain('viewport-fit=cover');
    // resizes-content encolhe o layout com o teclado e pode virar orientation: landscape
    expect(content).not.toContain('interactive-widget=resizes-content');
  });

  it('overlay de orientação só aparece em largura real de paisagem', () => {
    const css = fs.readFileSync(path.join(root, 'style.css'), 'utf-8').replace(/\s+/g, ' ');
    expect(css).toMatch(
      /@media \(orientation: landscape\) and \(max-height: 500px\) and \(min-width: 500px\) \{ \.orientation-overlay \{/
    );
  });

  it('todo controle visível tem label associado', () => {
    const doc = staticDocument();
    const controls = Array.from(doc.querySelectorAll('input, select, textarea')).filter(
      el => !IS_HIDDEN(el)
    );

    controls.forEach(el => {
      const hasForLabel = el.id && doc.querySelector(`label[for="${el.id}"]`);
      const hasAria =
        el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby') || el.labels?.length;
      expect(Boolean(hasForLabel || hasAria), `controle sem label: ${el.id || el.name}`).toBe(true);
    });
  });

  it('labels estáticos não exibem asterisco', () => {
    const doc = staticDocument();
    doc.querySelectorAll('label').forEach(label => {
      expect(label.textContent).not.toContain('*');
    });
  });

  it('sidebar começa oculta e hamburger controla a sidebar', () => {
    const doc = staticDocument();
    const sidebar = doc.getElementById('sidebar');
    const hamburger = doc.getElementById('hamburger');
    expect(sidebar.getAttribute('aria-hidden')).toBe('true');
    expect(hamburger.getAttribute('aria-controls')).toBe('sidebar');
  });

  it('botões estáticos são type="button" e não há IDs duplicados', () => {
    const doc = staticDocument();
    const buttons = Array.from(doc.querySelectorAll('button'));
    buttons.forEach(btn => {
      expect(btn.getAttribute('type'), `botão sem type: ${btn.id || btn.className}`).toBe('button');
    });

    const ids = Array.from(doc.querySelectorAll('[id]')).map(el => el.id);
    const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
    expect(duplicates).toEqual([]);
  });
});

describe('UI refinement — sidebar', () => {
  const openSidebar = () => {
    document.body.classList.add('sidebar-open');
    document.getElementById('hamburger').setAttribute('aria-expanded', 'true');
    const sidebar = document.getElementById('sidebar');
    sidebar.setAttribute('aria-hidden', 'false');
    sidebar.removeAttribute('inert');
  };

  const expectClosed = () => {
    expect(document.body.classList.contains('sidebar-open')).toBe(false);
    expect(document.getElementById('hamburger').getAttribute('aria-expanded')).toBe('false');
    const sidebar = document.getElementById('sidebar');
    expect(sidebar.getAttribute('aria-hidden')).toBe('true');
    expect(sidebar.hasAttribute('inert') || sidebar.inert === true).toBe(true);
  };

  it('Escape no document fecha a sidebar aberta', () => {
    initSidebarFilter();
    openSidebar();
    keydown(document, 'Escape');
    expectClosed();
  });

  it('closeSidebar remove classe e reflete estado acessível', () => {
    openSidebar();
    closeSidebar();
    expectClosed();
  });
});

describe('UI refinement — ui.js', () => {
  const appendFieldWithError = () => {
    const input = document.createElement('input');
    input.id = 'campo-refino';
    const span = document.createElement('span');
    span.id = 'campo-refino-error';
    span.className = 'field-error';
    document.body.append(input, span);
    return { input, span };
  };

  it('setFieldError marca erro, aria-invalid e aria-describedby', () => {
    const { input, span } = appendFieldWithError();

    setFieldError(input, 'Campo obrigatório');

    expect(span.textContent).toBe('Campo obrigatório');
    expect(span.classList.contains('show')).toBe(true);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(span.id);
  });

  it('clearFieldError limpa mensagem e atributos ARIA', () => {
    const { input, span } = appendFieldWithError();
    setFieldError(input, 'Campo obrigatório');

    clearFieldError(input);

    expect(span.textContent).toBe('');
    expect(span.classList.contains('show')).toBe(false);
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(input.hasAttribute('aria-describedby')).toBe(false);
  });

  it('showSendModal alterna dataset.state entre success e error', () => {
    showSendModal('Email enviado com sucesso!', { offerNew: true });
    expect(DOM.sendModal.dataset.state).toBe('success');
    DOM.sendModalClose.click();

    showSendModal('erro');
    expect(DOM.sendModal.dataset.state).toBe('error');
    DOM.sendModalClose.click();
  });

  it('showConfirm resolve false com Escape e remove o listener', async () => {
    const addSpy = vi.spyOn(document, 'addEventListener');
    const removeSpy = vi.spyOn(document, 'removeEventListener');
    const countKeydown = calls => calls.filter(([type]) => type === 'keydown').length;

    const promise = showConfirm('Confirmar?');
    const keydownAdd = addSpy.mock.calls.find(([type]) => type === 'keydown');
    expect(keydownAdd).toBeTruthy();

    const removesBefore = countKeydown(removeSpy.mock.calls);
    keydown(document, 'Escape');

    await expect(promise).resolves.toBe(false);
    expect(DOM.confirmModal.classList.contains('hidden')).toBe(true);
    // { once: true } também limpa o listener, mas sem chamar removeEventListener
    if (!keydownAdd[2]?.once) {
      expect(countKeydown(removeSpy.mock.calls)).toBeGreaterThan(removesBefore);
    }
  });
});

describe('UI refinement — equipment.js', () => {
  beforeEach(() => {
    state.equipamentos = {
      instaladoEquip: 'NAO',
      retiradoEquip: 'NAO',
      instalados: createEmptyEquipmentValues(),
      retirados: createEmptyEquipmentValues(),
      checkboxes: {
        instalados: createEmptyCheckboxes(),
        retirados: createEmptyCheckboxes(),
      },
    };
  });

  it('input numérico gerado tem id e label htmlFor correspondente', () => {
    vi.useFakeTimers();
    renderEquipamentos();

    const checkbox = document.querySelector('#checkboxes-instalados input[data-equip="medidor"]');
    expect(checkbox).toBeTruthy();
    checkbox.checked = true;
    toggleFieldVisibility('instalados', 'medidor', true);

    const input = document.querySelector('#campos-instalados input[data-equip="medidor"]');
    expect(input).toBeTruthy();
    expect(input.id).toBeTruthy();

    const label = document.querySelector(`label[for="${input.id}"]`);
    expect(label).toBeTruthy();
    expect(label.htmlFor).toBe(input.id);
    expect(document.getElementById(input.id)).toBe(input);
  });
});

describe('UI refinement — foco dos seletores', () => {
  const appendOpener = () => {
    const opener = document.createElement('button');
    opener.type = 'button';
    opener.textContent = 'Abrir';
    document.body.appendChild(opener);
    opener.focus();
    expect(document.activeElement).toBe(opener);
    return opener;
  };

  it('datepicker devolve foco ao abridor e prende Tab no modal', async () => {
    const opener = appendOpener();
    const promise = openDatePicker({ value: '2024-03-15' });
    const picker = document.getElementById('date-picker');
    const save = picker.querySelector('[data-action="save"]');
    const focusables = Array.from(picker.querySelectorAll('button')).filter(
      el => !el.disabled && el.tabIndex !== -1
    );
    expect(document.activeElement).toBe(save);

    save.focus();
    keydown(document, 'Tab', { cancelable: true });
    expect(document.activeElement).toBe(focusables[0]);

    focusables[0].focus();
    keydown(document, 'Tab', { shiftKey: true, cancelable: true });
    expect(document.activeElement).toBe(save);

    picker.querySelector('[data-action="cancel"]').click();
    await expect(promise).resolves.toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('datepicker devolve foco ao abridor no Escape', async () => {
    const opener = appendOpener();
    const promise = openDatePicker({ value: '2024-03-15' });
    keydown(document, 'Escape');
    await expect(promise).resolves.toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('timepicker devolve foco ao abridor e prende Tab no modal', async () => {
    const opener = appendOpener();
    const promise = openTimePicker({ value: '08:30' });
    const picker = document.getElementById('time-picker');
    const save = picker.querySelector('[data-action="save"]');
    const focusables = Array.from(picker.querySelectorAll('button, [tabindex]')).filter(
      el => !el.disabled && el.tabIndex !== -1
    );
    expect(document.activeElement).toBe(save);

    save.focus();
    keydown(document, 'Tab', { cancelable: true });
    expect(document.activeElement).toBe(focusables[0]);

    focusables[0].focus();
    keydown(document, 'Tab', { shiftKey: true, cancelable: true });
    expect(document.activeElement).toBe(save);

    picker.querySelector('[data-action="cancel"]').click();
    await expect(promise).resolves.toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('timepicker devolve foco ao abridor no Escape', async () => {
    const opener = appendOpener();
    const promise = openTimePicker({ value: '08:30' });
    keydown(document, 'Escape');
    await expect(promise).resolves.toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});

describe('UI refinement — style.css', () => {
  it('respeita prefers-reduced-motion e define o token de sucesso', () => {
    const css = fs.readFileSync(path.join(root, 'style.css'), 'utf-8');
    expect(css).toMatch(/@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/);
    expect(css).toMatch(/--color-success\s*:/);
  });
});
