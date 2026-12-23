import { describe, it, expect } from 'vitest';
import {
  isImageFile,
  isPdfFile,
  isSupportedAttachment,
  attachmentContentType,
} from '../scripts/attachment-types.js';

const makeFile = (name, type = '') => new File(['x'], name, { type });

describe('attachment types', () => {
  it('identifica PDF por MIME e por extensão sem diferenciar maiúsculas', () => {
    expect(isPdfFile(makeFile('doc.pdf', 'application/pdf'))).toBe(true);
    expect(isPdfFile(makeFile('doc.pdf', ''))).toBe(true);
    expect(isPdfFile(makeFile('FOTO.PDF', ''))).toBe(true);
    expect(isPdfFile(makeFile('foto.jpg', 'image/jpeg'))).toBe(false);
    expect(isPdfFile(null)).toBe(false);
  });

  it('identifica imagens e anexos suportados', () => {
    expect(isImageFile(makeFile('foto.jpg', 'image/jpeg'))).toBe(true);
    expect(isImageFile(makeFile('doc.pdf', 'application/pdf'))).toBe(false);
    expect(isSupportedAttachment(makeFile('foto.png', 'image/png'))).toBe(true);
    expect(isSupportedAttachment(makeFile('doc.pdf', 'application/pdf'))).toBe(true);
    expect(isSupportedAttachment(makeFile('nota.txt', 'text/plain'))).toBe(false);
  });

  it('resolve contentType com fallback seguro', () => {
    expect(attachmentContentType(makeFile('doc.pdf', 'application/pdf'))).toBe('application/pdf');
    expect(attachmentContentType(makeFile('doc.pdf', ''))).toBe('application/pdf');
    expect(attachmentContentType(makeFile('foto.jpg', 'image/jpeg'))).toBe('image/jpeg');
    expect(attachmentContentType(makeFile('nota.txt', 'text/plain'))).toBe('text/plain');
    expect(attachmentContentType(makeFile('sem-tipo', ''))).toBe('application/octet-stream');
  });
});
