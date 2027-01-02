import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import { hashTecnicos as hashTecnicosCliente } from '../scripts/tecnicos.js';

const require = createRequire(import.meta.url);
const {
  handler,
  parseTecnicos,
  hashTecnicos,
  mergeTecnicos,
} = require('../netlify/functions/tecnicos.cjs');

const originalEnv = process.env.TECNICOS;
const originalMatriculasEnv = process.env.TECNICOS_MATRICULAS;

beforeEach(() => {
  delete process.env.TECNICOS;
  delete process.env.TECNICOS_MATRICULAS;
});

afterEach(() => {
  if (originalEnv === undefined) delete process.env.TECNICOS;
  else process.env.TECNICOS = originalEnv;
  if (originalMatriculasEnv === undefined) delete process.env.TECNICOS_MATRICULAS;
  else process.env.TECNICOS_MATRICULAS = originalMatriculasEnv;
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

  it('tolera aspas em volta do valor ou de cada entrada', () => {
    expect(parseTecnicos('"Ana, BRUNO"')).toEqual(['Ana', 'BRUNO']);
    expect(parseTecnicos('"Ana", "BRUNO"')).toEqual(['Ana', 'BRUNO']);
    expect(parseTecnicos("'Ana, BRUNO'")).toEqual(['Ana', 'BRUNO']);
  });

  it('calcula o mesmo hash que o cliente para a mesma lista', () => {
    const listas = [[], ['Ana'], ['Ana', 'BRUNO', 'Carla Dias'], ['NOME DO TECNICO', 'OUTRO NOME']];
    listas.forEach(nomes => {
      expect(hashTecnicos(nomes)).toBe(hashTecnicosCliente(nomes));
    });
  });

  it('inclui os nomes cadastrados no login sem duplicar e sem expor matrículas', async () => {
    process.env.TECNICOS = 'BRUNO, Ana';
    process.env.TECNICOS_MATRICULAS =
      'Ana Souza=001234\nCarla Dias=98765\ninválido=12\nSemNumero=abc';
    const res = await handler({ httpMethod: 'GET' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.tecnicos).toEqual(['BRUNO', 'Ana', 'Ana Souza', 'Carla Dias']);
    expect(res.body).not.toContain('001234');
    expect(res.body).not.toContain('98765');
    expect(body.hash).toBe(hashTecnicos(body.tecnicos));
  });

  it('mantém a grafia do cadastro de login quando o nome já existe em TECNICOS', () => {
    expect(mergeTecnicos(['ANA', 'BRUNO'], ['Ana'])).toEqual(['Ana', 'BRUNO']);
  });
});
