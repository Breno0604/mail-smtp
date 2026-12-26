import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { handler, parseTecnicos, hashTecnicos } = require('../netlify/functions/tecnicos.cjs');

const originalEnv = process.env.TECNICOS;

beforeEach(() => {
  delete process.env.TECNICOS;
});

afterEach(() => {
  if (originalEnv === undefined) delete process.env.TECNICOS;
  else process.env.TECNICOS = originalEnv;
});

describe('netlify/functions/tecnicos.cjs', () => {
  it('retorna a lista da variável TECNICOS normalizada com hash e timestamp', async () => {
    process.env.TECNICOS = ' Ana , BRUNO, ana, , CARLOS ';

    const res = await handler({ httpMethod: 'GET' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['Content-Type']).toContain('application/json');
    expect(res.headers['Cache-Control']).toBe('no-store');

    const body = JSON.parse(res.body);
    expect(body.tecnicos).toEqual(['Ana', 'BRUNO', 'CARLOS']);
    expect(body.hash).toBe(hashTecnicos(body.tecnicos));
    expect(body.hash).toMatch(/^[0-9a-f]{8}$/);
    expect(body.version).toBe(body.hash);
    expect(Number.isNaN(Date.parse(body.updatedAt))).toBe(false);
  });

  it('retorna lista vazia sem expor erro quando TECNICOS não está configurada', async () => {
    const res = await handler({ httpMethod: 'GET' });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).tecnicos).toEqual([]);
  });

  it('rejeita métodos diferentes de GET/HEAD', async () => {
    const res = await handler({ httpMethod: 'POST' });
    expect(res.statusCode).toBe(405);
  });

  it('normaliza entradas separadas por vírgula', () => {
    expect(parseTecnicos('A, B ,, a, C')).toEqual(['A', 'B', 'C']);
    expect(parseTecnicos(undefined)).toEqual([]);
  });
});
