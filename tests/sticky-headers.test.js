import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestDOM } from './helpers/dom-fixture.js';
import { updateStuckHeaders } from '../scripts/sticky-headers.js';

function mockRect(el, top, bottom) {
  el.getBoundingClientRect = () => ({
    top,
    bottom,
    left: 0,
    right: 0,
    width: 0,
    height: bottom - top,
    x: 0,
    y: top,
    toJSON: () => {},
  });
}

function mockAllHeads(headTop, cardBottom) {
  const heads = document.querySelectorAll('.sec-head');
  heads.forEach(head => {
    mockRect(head, headTop, headTop + 40);
    const card = head.closest('.sec-card');
    if (card) mockRect(card, 0, cardBottom);
  });
  return heads;
}

describe('sticky-headers', () => {
  beforeEach(() => {
    createTestDOM();
  });

  afterEach(() => {
    document
      .querySelectorAll('.sec-head.is-stuck')
      .forEach(head => head.classList.remove('is-stuck'));
  });

  it('adds is-stuck when the head reaches the top and the card is still visible', () => {
    const heads = mockAllHeads(69, 400);

    updateStuckHeaders();

    expect(heads.length).toBeGreaterThan(0);
    heads.forEach(head => {
      expect(head.closest('.sec-card')).toBeTruthy();
      expect(head.classList.contains('is-stuck')).toBe(true);
    });
  });

  it('does not add is-stuck while the head has not reached the top yet', () => {
    const heads = mockAllHeads(200, 600);

    updateStuckHeaders();

    heads.forEach(head => {
      expect(head.classList.contains('is-stuck')).toBe(false);
    });
  });

  it('removes is-stuck when the card bottom passes the top offset', () => {
    const heads = mockAllHeads(69, 69);
    heads.forEach(head => head.classList.add('is-stuck'));

    updateStuckHeaders();

    heads.forEach(head => {
      expect(head.classList.contains('is-stuck')).toBe(false);
    });
  });
});
