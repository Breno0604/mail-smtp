import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import { JSDOM } from 'jsdom';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state } from '../scripts/state.js';
import {
  handleUploadClick,
  handleFileChange,
  updateFileCount,
  removeFile,
  initAnexosInfoPopover,
  openAnexosInfoPopover,
  closeAnexosInfoPopover,
} from '../scripts/attachments.js';
import { resetForm } from '../scripts/reset.js';
import { validateSection } from '../scripts/validation.js';

const root = path.resolve(__dirname, '..');
const makeFile = (name, type = 'image/jpeg') => new File(['x'], name, { type });

function mockRect(el, rect) {
  el.getBoundingClientRect = () => ({
    x: rect.left,
    y: rect.top,
    toJSON: () => {},
    ...rect,
  });
}

function setViewport(width, height) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
}

describe('Setor 4 — Anexos (cabeçalho, popover e estados)', () => {
  let innerWidthDescriptor;
  let innerHeightDescriptor;

  beforeEach(() => {
    innerWidthDescriptor = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    innerHeightDescriptor = Object.getOwnPropertyDescriptor(window, 'innerHeight');
    createTestDOM();
    initAnexosInfoPopover();
    state.attachments = [];
    state.iniciais = {};
    state.retorno = {};
    state.iniciaisValido = false;
    localStorage.clear();
  });

  afterEach(() => {
    closeAnexosInfoPopover();
    if (innerWidthDescriptor) Object.defineProperty(window, 'innerWidth', innerWidthDescriptor);
    if (innerHeightDescriptor) Object.defineProperty(window, 'innerHeight', innerHeightDescriptor);
    vi.restoreAllMocks();
  });

  it('mantém badge, título, info e ações na mesma linha e remove a caixa pontilhada', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf-8');
    const doc = new JSDOM(html).window.document;
    const head = doc.getElementById('anexos-header');
    expect(head).toBeTruthy();

    const titleGroup = head.querySelector('.anexos-head-title');
    expect(titleGroup.classList.contains('min-w-0')).toBe(true);
    expect(titleGroup.querySelector('.sec-num').textContent.trim()).toBe('4');
    expect(titleGroup.querySelector('.anexos-title').textContent.trim().toLowerCase()).toBe(
      'anexos'
    );

    const infoBtn = doc.getElementById('anexos-info-btn');
    expect(titleGroup.contains(infoBtn)).toBe(true);
    expect(infoBtn.getAttribute('aria-label')).toBeTruthy();
    expect(infoBtn.getAttribute('title')).toBeTruthy();
    expect(infoBtn.getAttribute('aria-expanded')).toBe('false');
    expect(infoBtn.getAttribute('aria-controls')).toBe('anexos-info-popover');
    expect(infoBtn.textContent.trim().toLowerCase()).toBe('i');

    const actions = head.querySelector('.anexos-head-actions');
    expect(actions.classList.contains('shrink-0')).toBe(true);
    expect(actions.classList.contains('whitespace-nowrap')).toBe(true);
    expect(actions.contains(doc.getElementById('file-count'))).toBe(true);
    expect(actions.contains(doc.getElementById('file-upload-btn'))).toBe(true);
    expect(doc.getElementById('file-count').textContent.trim()).toBe('0/12');

    const uploadBtn = doc.getElementById('file-upload-btn');
    expect(uploadBtn.tagName).toBe('BUTTON');
    expect(uploadBtn.getAttribute('type')).toBe('button');

    const input = doc.getElementById('file-input');
    expect(input.type).toBe('file');
    expect(input.multiple).toBe(true);
    expect(input.getAttribute('accept')).toContain('image/*');
    expect(input.getAttribute('accept')).toContain('application/pdf');
    expect(input.classList.contains('hidden')).toBe(true);

    expect(doc.getElementById('file-upload-area')).toBeNull();
    expect(doc.querySelector('.upload-warning')).toBeNull();

    const popover = doc.getElementById('anexos-info-popover');
    expect(popover.getAttribute('role')).toBe('dialog');
    expect(popover.classList.contains('hidden')).toBe(true);
    expect(popover.textContent).toContain('Mínimo 2 anexos (imagens ou PDFs)');
    expect(popover.textContent).toMatch(/12/);
  });

  it('abre e fecha pelo botão, clique fora e Esc', () => {
    const btn = DOM.anexosInfoBtn;
    const popover = DOM.anexosInfoPopover;

    btn.click();
    expect(popover.classList.contains('hidden')).toBe(false);
    expect(btn.getAttribute('aria-expanded')).toBe('true');

    btn.click();
    expect(popover.classList.contains('hidden')).toBe(true);
    expect(btn.getAttribute('aria-expanded')).toBe('false');

    btn.click();
    document.body.click();
    expect(popover.classList.contains('hidden')).toBe(true);

    btn.click();
    popover.click();
    expect(popover.classList.contains('hidden')).toBe(false);

    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(popover.classList.contains('hidden')).toBe(true);
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(btn);
  });

  it('posiciona o popover abaixo do cabeçalho e dentro da viewport no mobile', () => {
    setViewport(360, 640);
    mockRect(DOM.anexosHeader, {
      top: 80,
      bottom: 128,
      left: 8,
      right: 352,
      width: 344,
      height: 48,
    });
    mockRect(DOM.anexosInfoBtn, {
      top: 90,
      bottom: 118,
      left: 250,
      right: 278,
      width: 28,
      height: 28,
    });
    mockRect(DOM.anexosInfoPopover, {
      top: 0,
      bottom: 64,
      left: 0,
      right: 240,
      width: 240,
      height: 64,
    });

    DOM.anexosInfoBtn.click();

    const left = parseFloat(DOM.anexosInfoPopover.style.left);
    const top = parseFloat(DOM.anexosInfoPopover.style.top);
    expect(top).toBe(134);
    expect(left).toBe(112);
    expect(left).toBeGreaterThanOrEqual(8);
    expect(left + 240).toBeLessThanOrEqual(360 - 8);
    expect(top).toBeGreaterThanOrEqual(128);

    closeAnexosInfoPopover();
    mockRect(DOM.anexosInfoBtn, {
      top: 90,
      bottom: 118,
      left: 2,
      right: 30,
      width: 28,
      height: 28,
    });
    openAnexosInfoPopover();
    expect(parseFloat(DOM.anexosInfoPopover.style.left)).toBe(8);
  });

  it('abre acima do cabeçalho quando não há espaço abaixo', () => {
    setViewport(320, 200);
    mockRect(DOM.anexosHeader, {
      top: 100,
      bottom: 148,
      left: 8,
      right: 312,
      width: 304,
      height: 48,
    });
    mockRect(DOM.anexosInfoBtn, {
      top: 110,
      bottom: 138,
      left: 40,
      right: 68,
      width: 28,
      height: 28,
    });
    mockRect(DOM.anexosInfoPopover, {
      top: 0,
      bottom: 60,
      left: 0,
      right: 200,
      width: 200,
      height: 60,
    });

    openAnexosInfoPopover();

    const top = parseFloat(DOM.anexosInfoPopover.style.top);
    expect(top).toBe(34);
    expect(top + 60).toBeLessThanOrEqual(100);
  });

  it('mostra estado vazio compacto apenas com 0 anexos', () => {
    updateFileCount();
    expect(DOM.anexosEmpty.classList.contains('hidden')).toBe(false);

    state.attachments = [makeFile('a.jpg'), makeFile('b.jpg')];
    updateFileCount();
    expect(DOM.anexosEmpty.classList.contains('hidden')).toBe(true);
    expect(DOM.fileCount.textContent).toBe('2/12');
  });

  it('permite chegar a 12/12 sem aviso e bloqueia novas adições só a partir de 13', () => {
    state.attachments = Array.from({ length: 12 }, (_, i) => makeFile(`f-${i}.jpg`));
    updateFileCount();

    expect(DOM.fileCount.textContent).toBe('12/12');
    expect(DOM.fileCount.classList.contains('is-full')).toBe(true);
    expect(DOM.fileUploadBtn.disabled).toBe(false);
    expect(DOM.anexosLimitWarning.classList.contains('hidden')).toBe(true);

    const clickSpy = vi.spyOn(DOM.fileInput, 'click');
    handleUploadClick();
    expect(clickSpy).toHaveBeenCalledOnce();

    handleFileChange({ target: { files: [makeFile('extra.jpg')] } });
    expect(state.attachments).toHaveLength(13);
    expect(DOM.fileCount.textContent).toBe('13/12');
    expect(DOM.anexosLimitWarning.classList.contains('hidden')).toBe(false);
    expect(DOM.anexosLimitWarning.textContent).toContain(
      'Limite de 12 anexos excedido. Remova 1 anexo para enviar.'
    );
    expect(DOM.errorMsg.style.display).toBe('none');
    expect(DOM.fileUploadBtn.disabled).toBe(true);

    handleUploadClick();
    expect(clickSpy).toHaveBeenCalledOnce();

    removeFile(0);
    expect(state.attachments).toHaveLength(12);
    expect(DOM.fileCount.textContent).toBe('12/12');
    expect(DOM.fileUploadBtn.disabled).toBe(false);
    expect(DOM.anexosLimitWarning.classList.contains('hidden')).toBe(true);
  });

  it('destaca o contador quando a validação de mínimo falha e limpa ao atingir 2', () => {
    state.attachments = [];
    expect(validateSection(4)).toBe(false);
    expect(DOM.anexosModal.classList.contains('hidden')).toBe(false);
    expect(DOM.fileCount.classList.contains('is-warning')).toBe(true);

    state.attachments = [makeFile('a.jpg'), makeFile('b.jpg')];
    updateFileCount();
    expect(DOM.fileCount.classList.contains('is-warning')).toBe(false);
  });

  it('resetForm limpa input, contador, aviso e fecha o popover', () => {
    state.attachments = [makeFile('a.jpg'), makeFile('b.jpg')];
    DOM.fileCount.classList.add('is-warning');
    Object.defineProperty(DOM.fileInput, 'value', {
      configurable: true,
      writable: true,
      value: 'C:\\fakepath\\a.jpg',
    });
    DOM.anexosInfoBtn.click();
    expect(DOM.anexosInfoPopover.classList.contains('hidden')).toBe(false);

    resetForm();

    expect(state.attachments).toEqual([]);
    expect(DOM.fileCount.textContent).toBe('0/12');
    expect(DOM.fileInput.value).toBe('');
    expect(DOM.anexosInfoPopover.classList.contains('hidden')).toBe(true);
    expect(DOM.anexosInfoBtn.getAttribute('aria-expanded')).toBe('false');
    expect(DOM.anexosEmpty.classList.contains('hidden')).toBe(false);
    expect(DOM.anexosLimitWarning.classList.contains('hidden')).toBe(true);
    expect(DOM.fileUploadBtn.disabled).toBe(false);
    expect(DOM.fileCount.classList.contains('is-warning')).toBe(false);
    expect(DOM.previewGrid.innerHTML).toBe('');
  });
});
