import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('modo retrato', () => {
  it('manifest declara orientação retrato', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf-8'));
    expect(manifest.orientation).toBe('portrait');
  });

  it('solicita a trava em retrato quando a API está disponível', async () => {
    const { lockPortraitOrientation } = await import('../scripts/orientation.js');
    const lock = vi.fn(() => Promise.resolve());

    expect(lockPortraitOrientation({ lock })).toBe(true);
    expect(lock).toHaveBeenCalledWith('portrait');
  });

  it('não lança quando a API não existe ou não suporta trava', async () => {
    const { lockPortraitOrientation } = await import('../scripts/orientation.js');

    expect(lockPortraitOrientation(null)).toBe(false);
    expect(lockPortraitOrientation({})).toBe(false);
  });

  it('engole rejeição e exceção da API sem gerar erro', async () => {
    const { lockPortraitOrientation } = await import('../scripts/orientation.js');
    const rejectingLock = vi.fn(() => Promise.reject(new Error('not fullscreen')));
    const throwingLock = vi.fn(() => {
      throw new Error('lock boom');
    });

    expect(lockPortraitOrientation({ lock: rejectingLock })).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(lockPortraitOrientation({ lock: throwingLock })).toBe(false);
  });
});
