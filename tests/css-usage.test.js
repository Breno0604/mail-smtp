import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import { INPUT_CLASS, SELECT_CLASS } from '../scripts/styles.js';

const ROOT = path.resolve(__dirname, '..');

// Classes sem regra própria no CSS: o estilo vem do id do elemento ou a classe é só gancho de script.
const CLASSES_SEM_CSS = new Set([
  'email-preview', // estilo por #email-preview (forms.css)
  'preview-grid', // estilo por #preview-grid (attachments.css)
  'file-count', // estilo por .anexos-count no mesmo elemento
  'preview-value', // estilo por #preview-corpo (forms.css)
  'btn-label', // usado só por querySelector em send.js para trocar o texto do botão
]);

function readCssFiles() {
  const stylesDir = path.join(ROOT, 'styles');
  const styleFiles = fs
    .readdirSync(stylesDir)
    .filter(name => name.endsWith('.css'))
    .map(name => path.join(stylesDir, name));
  return [path.join(ROOT, 'tailwind.css'), ...styleFiles];
}

function definedClassNames() {
  const names = new Set();
  for (const file of readCssFiles()) {
    const ast = postcss.parse(fs.readFileSync(file, 'utf-8'));
    ast.walkRules(rule => {
      // Desfaz os escapes do Tailwind (`focus\:ring-primary\/10` → `focus:ring-primary/10`).
      for (const match of rule.selector.matchAll(/\.((?:\\.|[\w-])+)/g)) {
        names.add(match[1].replace(/\\(.)/g, '$1'));
      }
    });
  }
  return names;
}

function htmlClassNames() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf-8');
  return [...html.matchAll(/class="([^"]*)"/g)]
    .flatMap(match => match[1].split(/\s+/))
    .filter(Boolean);
}

describe('acoplamento — classes usadas existem no CSS compilado', () => {
  it('toda classe do index.html e das constantes de styles.js tem regra em tailwind.css ou styles/*.css', () => {
    const used = [
      ...new Set([...htmlClassNames(), ...INPUT_CLASS.split(/\s+/), ...SELECT_CLASS.split(/\s+/)]),
    ];
    const defined = definedClassNames();
    const missing = used.filter(name => !defined.has(name) && !CLASSES_SEM_CSS.has(name)).sort();

    expect(missing).toEqual([]);
  });

  it('compara pelos nomes lógicos, tratando os escapes dos seletores do Tailwind', () => {
    const defined = definedClassNames();

    expect(defined.has('focus:ring-primary/10')).toBe(true);
    expect(defined.has('z-[1001]')).toBe(true);
    expect(htmlClassNames()).toContain('focus:ring-primary/10');
  });
});
