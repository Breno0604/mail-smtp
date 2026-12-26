import { describe, it, expect } from 'vitest';
import { createTestDOM } from './helpers/dom-fixture.js';
import { renderIniciais } from '../scripts/iniciais.js';
import { iniciaisFields } from '../scripts/fields.js';

describe('layout — Líder e Parceiro na mesma linha', () => {
  it('campos compartilham a mesma linha da grade de duas colunas', () => {
    const liderField = iniciaisFields.find(field => field.nome === 'lider');
    const parceiroField = iniciaisFields.find(field => field.nome === 'parceiro');
    expect(liderField.linha).toBe(parceiroField.linha);

    createTestDOM();
    renderIniciais();
    const lider = document.getElementById('lider');
    const parceiro = document.getElementById('parceiro');
    const linha = lider.closest('.linha-lider-parceiro');

    expect(linha).toBeTruthy();
    expect(parceiro.closest('.linha-lider-parceiro')).toBe(linha);
    expect(linha.classList.contains('grid')).toBe(true);
    expect(linha.classList.contains('grid-cols-2')).toBe(true);
    expect(linha.children).toHaveLength(2);
    expect(linha.children[0].contains(lider)).toBe(true);
    expect(linha.children[1].contains(parceiro)).toBe(true);
  });
});
