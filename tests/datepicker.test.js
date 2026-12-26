import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { openDatePicker } from '../scripts/datepicker.js';
import { createTestDOM } from './helpers/dom-fixture.js';

describe('datepicker', () => {
  beforeEach(() => {
    createTestDOM();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const picker = () => document.getElementById('date-picker');
  const monthTitle = () => picker().querySelector('.date-picker-month').textContent;
  const dayButton = iso => picker().querySelector(`[data-date="${iso}"]`);
  const action = name => picker().querySelector(`[data-action="${name}"]`);

  const cancel = async promise => {
    action('cancel').click();
    await expect(promise).resolves.toBeNull();
  };

  it('abre com o valor existente selecionado e no mês dele', async () => {
    const promise = openDatePicker({ value: '2024-03-15' });

    expect(picker().classList.contains('hidden')).toBe(false);
    expect(document.getElementById('date-picker-title').textContent).toBe('Data');
    expect(monthTitle()).toBe('Março de 2024');
    expect(dayButton('2024-03-15').classList.contains('selected')).toBe(true);
    expect(dayButton('2024-03-15').getAttribute('aria-label')).toBe('15/03/2024');

    await cancel(promise);
  });

  it('usa o título informado', async () => {
    const promise = openDatePicker({ title: 'Vencimento', value: '2024-03-15' });
    expect(document.getElementById('date-picker-title').textContent).toBe('Vencimento');
    await cancel(promise);
  });

  it('abre em hoje quando o campo está vazio', async () => {
    const promise = openDatePicker({ now: new Date(2026, 0, 15, 12, 0) });

    expect(monthTitle()).toBe('Janeiro de 2026');
    expect(dayButton('2026-01-15').classList.contains('selected')).toBe(true);

    action('save').click();
    await expect(promise).resolves.toBe('2026-01-15');
  });

  it('abre em hoje quando o valor é inválido', async () => {
    const promise = openDatePicker({ value: '2024-02-30', now: new Date(2026, 0, 15, 12, 0) });

    expect(monthTitle()).toBe('Janeiro de 2026');
    expect(dayButton('2026-01-15').classList.contains('selected')).toBe(true);

    await cancel(promise);
  });

  it('navegação next/prev muda o título e a grade', async () => {
    const promise = openDatePicker({ value: '2026-01-15' });
    expect(monthTitle()).toBe('Janeiro de 2026');

    action('next').click();
    expect(monthTitle()).toBe('Fevereiro de 2026');
    expect(dayButton('2026-02-01')).toBeTruthy();

    action('prev').click();
    action('prev').click();
    expect(monthTitle()).toBe('Dezembro de 2025');
    expect(dayButton('2025-12-01')).toBeTruthy();

    await cancel(promise);
  });

  it('limpa a seleção ao navegar para outro mês sem escolher', async () => {
    const promise = openDatePicker({ value: '2026-01-15' });
    expect(dayButton('2026-01-15').classList.contains('selected')).toBe(true);

    action('next').click();
    expect(picker().querySelector('.selected')).toBeNull();

    action('save').click();
    await expect(promise).resolves.toBeNull();
  });

  it('clique em um dia seleciona sem fechar e Salvar resolve o ISO', async () => {
    const promise = openDatePicker({ value: '2024-03-15' });

    dayButton('2024-03-20').click();
    expect(picker().classList.contains('hidden')).toBe(false);
    expect(dayButton('2024-03-20').classList.contains('selected')).toBe(true);
    expect(dayButton('2024-03-20').getAttribute('aria-pressed')).toBe('true');
    expect(dayButton('2024-03-20').getAttribute('aria-selected')).toBe('true');
    expect(dayButton('2024-03-15').classList.contains('selected')).toBe(false);

    action('save').click();
    await expect(promise).resolves.toBe('2024-03-20');
    expect(picker().classList.contains('hidden')).toBe(true);
  });

  it('Cancelar resolve null sem aplicar', async () => {
    const promise = openDatePicker({ value: '2024-03-15' });
    dayButton('2024-03-20').click();

    await cancel(promise);
    expect(picker().classList.contains('hidden')).toBe(true);
  });

  it('Esc resolve null sem aplicar', async () => {
    const promise = openDatePicker({ value: '2024-03-15' });
    dayButton('2024-03-20').click();

    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await expect(promise).resolves.toBeNull();
    expect(picker().classList.contains('hidden')).toBe(true);
  });

  it('clique no backdrop resolve null sem aplicar', async () => {
    const promise = openDatePicker({ value: '2024-03-15' });
    dayButton('2024-03-20').click();

    picker().click();
    await expect(promise).resolves.toBeNull();
    expect(picker().classList.contains('hidden')).toBe(true);
  });

  it('foca o botão Salvar ao abrir', async () => {
    const promise = openDatePicker({ value: '2024-03-15' });
    expect(document.activeElement).toBe(action('save'));
    await cancel(promise);
  });

  it('chamada duplicada enquanto aberto retorna a mesma promise', async () => {
    const first = openDatePicker({ value: '2024-03-15' });
    const second = openDatePicker({ value: '2025-01-01' });
    expect(second).toBe(first);
    await cancel(first);
  });

  it('recria o overlay quando ele saiu do DOM', async () => {
    const first = openDatePicker({ value: '2024-03-15' });
    const firstOverlay = picker();
    await cancel(first);

    firstOverlay.remove();
    const second = openDatePicker({ value: '2026-05-10' });
    expect(picker()).toBeTruthy();
    expect(picker()).not.toBe(firstOverlay);
    expect(monthTitle()).toBe('Maio de 2026');
    expect(dayButton('2026-05-10').classList.contains('selected')).toBe(true);
    await cancel(second);
  });

  it('trava a rolagem do fundo ao abrir e libera ao Salvar', async () => {
    const promise = openDatePicker({ value: '2024-03-15' });
    expect(document.body.classList.contains('date-picker-open')).toBe(true);

    action('save').click();
    await expect(promise).resolves.toBe('2024-03-15');
    expect(document.body.classList.contains('date-picker-open')).toBe(false);
  });

  it('trava a rolagem do fundo ao abrir e libera ao Cancelar', async () => {
    const promise = openDatePicker({ value: '2024-03-15' });
    expect(document.body.classList.contains('date-picker-open')).toBe(true);

    await cancel(promise);
    expect(document.body.classList.contains('date-picker-open')).toBe(false);
  });

  it('trava a rolagem do fundo ao abrir e libera no Esc', async () => {
    const promise = openDatePicker({ value: '2024-03-15' });
    expect(document.body.classList.contains('date-picker-open')).toBe(true);

    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await expect(promise).resolves.toBeNull();
    expect(document.body.classList.contains('date-picker-open')).toBe(false);
  });

  it('usa a data atual do sistema quando now não é informado', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 15, 12, 0));
    const promise = openDatePicker({});
    vi.useRealTimers();

    expect(monthTitle()).toBe('Janeiro de 2026');
    expect(dayButton('2026-01-15').classList.contains('selected')).toBe(true);
    await cancel(promise);
  });

  const appendOpener = () => {
    const opener = document.createElement('button');
    opener.type = 'button';
    document.body.appendChild(opener);
    opener.focus();
    expect(document.activeElement).toBe(opener);
    return opener;
  };

  const keydown = (key, options = {}) =>
    document.dispatchEvent(
      new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
    );

  it('devolve foco ao abridor e prende Tab no modal', async () => {
    const opener = appendOpener();
    const promise = openDatePicker({ value: '2024-03-15' });
    const save = action('save');
    const focusables = Array.from(picker().querySelectorAll('button')).filter(
      el => !el.disabled && el.tabIndex !== -1
    );
    expect(document.activeElement).toBe(save);

    save.focus();
    keydown('Tab');
    expect(document.activeElement).toBe(focusables[0]);

    focusables[0].focus();
    keydown('Tab', { shiftKey: true });
    expect(document.activeElement).toBe(save);

    action('cancel').click();
    await expect(promise).resolves.toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('devolve foco ao abridor no Escape', async () => {
    const opener = appendOpener();
    const promise = openDatePicker({ value: '2024-03-15' });
    keydown('Escape');
    await expect(promise).resolves.toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});
