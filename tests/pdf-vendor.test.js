import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const vendorFiles = [
  'scripts/vendor/pdfjs/pdf.min.mjs',
  'scripts/vendor/pdfjs/pdf.worker.min.mjs',
  'scripts/vendor/pdfjs/LICENSE',
  'scripts/vendor/pdf-lib/pdf-lib.esm.min.js',
  'scripts/vendor/pdf-lib/LICENSE.md',
];

describe('pdf vendor files', () => {
  it('todos os arquivos vendorizados existem e não estão vazios', () => {
    vendorFiles.forEach(file => {
      const fullPath = path.resolve(__dirname, '..', file);
      expect(fs.existsSync(fullPath), file).toBe(true);
      expect(fs.statSync(fullPath).size, file).toBeGreaterThan(0);
    });
  });
});
