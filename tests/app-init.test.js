import { describe, it, expect, beforeAll } from 'vitest';
import { JSDOM } from 'jsdom';
import fs from 'fs';
import path from 'path';

describe('DOM readiness', () => {
  let dom;
  let html;

  beforeAll(() => {
    html = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf-8');
    dom = new JSDOM(html, {
      url: 'http://localhost',
      pretendToBeVisual: true,
      runScripts: 'outside-only',
    });
    global.document = dom.window.document;
    global.window = dom.window;
    global.navigator = dom.window.navigator;
    global.Element = dom.window.Element;
    global.HTMLElement = dom.window.HTMLElement;
    global.HTMLInputElement = dom.window.HTMLInputElement;
    global.HTMLSelectElement = dom.window.HTMLSelectElement;
    global.HTMLTextAreaElement = dom.window.HTMLTextAreaElement;
    global.HTMLButtonElement = dom.window.HTMLButtonElement;
  });

  it('should find in index.html every element that cacheDOM looks up', () => {
    const domSource = fs.readFileSync(path.resolve(__dirname, '../scripts/dom.js'), 'utf-8');
    // tipo-ordem é criado dinamicamente por renderIniciais, não existe no HTML estático.
    const ids = [
      ...new Set([...domSource.matchAll(/getElementById\('([^']+)'\)/g)].map(m => m[1])),
    ].filter(id => id !== 'tipo-ordem');
    expect(ids.length).toBeGreaterThan(0);
    ids.forEach(id => {
      expect(document.getElementById(id), `Element #${id} not found in HTML`).toBeTruthy();
    });
    expect(document.querySelectorAll('.sec-card')).toHaveLength(5);
  });
});
