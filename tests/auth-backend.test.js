import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { handler } = require('../netlify/functions/auth.cjs');
const {
  LOGIN_COOKIE,
  parseLoginConfig,
  createSessionToken,
} = require('../netlify/functions/auth-session.cjs');

let ipCounter = 0;

beforeAll(() => {
  process.env.TECNICOS_MATRICULAS = 'Ana Souza=001234\nBruno Lima=654321';
});

beforeEach(() => {
  delete process.env.MATRICULA_ADMIN;
});

function nextIp() {
  ipCounter += 1;
  return `198.51.100.${ipCounter}`;
}

function call(method, { body, cookie, ip } = {}) {
  const headers = { 'x-nf-client-connection-ip': ip || nextIp() };
  if (cookie) headers.cookie = cookie;
  return handler({
    httpMethod: method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function cookieFromLoginResponse(res) {
  const setCookie = res.headers['Set-Cookie'];
  return setCookie.split(';')[0];
}

describe('netlify/functions/auth.cjs', () => {
  it('faz login com matrícula válida e emite cookie seguro com o nome do técnico', async () => {
    process.env.TECNICOS_MATRICULAS = 'Ana Souza=001234\nBruno Lima=654321';
    const res = await call('POST', { body: { matricula: '001234' } });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ tecnico: 'Ana Souza' });
    expect(res.body).not.toContain('001234');
    const setCookie = res.headers['Set-Cookie'];
    expect(setCookie).toContain(`${LOGIN_COOKIE}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Lax');
  });

  it('recusa matrícula errada, curta ou inexistente com erro genérico', async () => {
    for (const matricula of ['999999', '123', 'abcdef', '1234567', undefined]) {
      const res = await call('POST', { body: matricula === undefined ? {} : { matricula } });
      expect(res.statusCode).toBe(401);
      expect(JSON.parse(res.body)).toEqual({ error: 'Matrícula inválida.' });
      expect(res.headers['Set-Cookie']).toBeUndefined();
    }
  });

  it('recusa JSON inválido ou body grande demais', async () => {
    const bad = await call('POST', { body: '{nope' });
    expect(bad.statusCode).toBe(400);
    const big = await call('POST', { body: { matricula: '1'.repeat(2000) } });
    expect(big.statusCode).toBe(400);
  });

  it('responde erro em JSON sem lançar quando SESSION_SECRET não está configurado', async () => {
    process.env.TECNICOS_MATRICULAS = 'Ana Souza=001234\nBruno Lima=654321';
    const anterior = process.env.SESSION_SECRET;
    delete process.env.SESSION_SECRET;
    try {
      const res = await call('POST', { body: { matricula: '001234' } });
      expect(res.statusCode).toBe(500);
      expect(JSON.parse(res.body)).toEqual({ error: 'Não foi possível iniciar a sessão.' });
      expect(res.headers['Set-Cookie']).toBeUndefined();
    } finally {
      if (anterior === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = anterior;
    }
  });

  it('não limpa o limitador de tentativas quando a sessão não é criada', async () => {
    process.env.TECNICOS_MATRICULAS = 'Ana Souza=001234\nBruno Lima=654321';
    const ip = '203.0.113.210';
    for (let i = 0; i < 4; i++) {
      expect((await call('POST', { body: { matricula: '111111' }, ip })).statusCode).toBe(401);
    }
    const anterior = process.env.SESSION_SECRET;
    delete process.env.SESSION_SECRET;
    try {
      expect((await call('POST', { body: { matricula: '001234' }, ip })).statusCode).toBe(500);
    } finally {
      if (anterior === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = anterior;
    }
    expect((await call('POST', { body: { matricula: '111111' }, ip })).statusCode).toBe(401);
    expect((await call('POST', { body: { matricula: '001234' }, ip })).statusCode).toBe(429);
  });

  it('usa o último segmento do x-forwarded-for como origem do limitador', async () => {
    const forwarded = value =>
      handler({
        httpMethod: 'POST',
        headers: { 'x-forwarded-for': value },
        body: JSON.stringify({ matricula: '111111' }),
      });
    for (let i = 0; i < 5; i++) {
      expect((await forwarded('203.0.113.1, 198.51.100.77')).statusCode).toBe(401);
    }
    // O primeiro segmento é controlável pelo cliente; a origem é o último hop.
    expect((await forwarded('198.51.100.77')).statusCode).toBe(429);
    expect((await forwarded('198.51.100.77, 198.51.100.88')).statusCode).toBe(401);
  });

  it('avisa no boot quando a matrícula admin não está em TECNICOS_MATRICULAS', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const authPath = require.resolve('../netlify/functions/auth.cjs');
    const cached = require.cache[authPath];
    const previousAdmin = process.env.MATRICULA_ADMIN;
    const previousMatriculas = process.env.TECNICOS_MATRICULAS;
    try {
      process.env.TECNICOS_MATRICULAS = 'Ana Souza=001234';
      process.env.MATRICULA_ADMIN = '654321';
      delete require.cache[authPath];
      require(authPath);
      const warned = logSpy.mock.calls
        .map(call => JSON.parse(call[0]))
        .filter(entry => entry.code === 'ADMIN_MATRICULA_NOT_REGISTERED');
      expect(warned).toHaveLength(1);
      expect(warned[0]).toMatchObject({ level: 'warn', code: 'ADMIN_MATRICULA_NOT_REGISTERED' });
      expect(JSON.stringify(warned[0])).not.toContain('654321');

      logSpy.mockClear();
      process.env.TECNICOS_MATRICULAS = 'Ana Souza=654321';
      delete require.cache[authPath];
      require(authPath);
      expect(logSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      if (cached) require.cache[authPath] = cached;
      else delete require.cache[authPath];
      if (previousAdmin === undefined) delete process.env.MATRICULA_ADMIN;
      else process.env.MATRICULA_ADMIN = previousAdmin;
      if (previousMatriculas === undefined) delete process.env.TECNICOS_MATRICULAS;
      else process.env.TECNICOS_MATRICULAS = previousMatriculas;
    }
  });

  it('bloqueia temporariamente após 5 tentativas erradas da mesma origem', async () => {
    const ip = '203.0.113.200';
    for (let i = 0; i < 5; i++) {
      const res = await call('POST', { body: { matricula: '111111' }, ip });
      expect(res.statusCode).toBe(401);
    }
    const blocked = await call('POST', { body: { matricula: '001234' }, ip });
    expect(blocked.statusCode).toBe(429);
    expect(JSON.parse(blocked.body).error).toMatch(/Muitas tentativas/);
  });

  it('valida o cookie na verificação e renova a sessão', async () => {
    process.env.TECNICOS_MATRICULAS = 'Ana Souza=001234\nBruno Lima=654321';
    const login = await call('POST', { body: { matricula: '001234' } });
    const cookie = cookieFromLoginResponse(login);
    const res = await call('GET', { cookie });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ tecnico: 'Ana Souza' });
    expect(res.headers['Set-Cookie']).toContain(`${LOGIN_COOKIE}=`);
  });

  it('recusa verificação sem cookie ou com cookie alterado', async () => {
    expect((await call('GET')).statusCode).toBe(401);
    expect((await call('GET', { cookie: `${LOGIN_COOKIE}=v1.abc.def` })).statusCode).toBe(401);
  });

  it('invalida a sessão quando a matrícula do técnico muda', async () => {
    process.env.TECNICOS_MATRICULAS = 'Ana Souza=001234\nBruno Lima=654321';
    const login = await call('POST', { body: { matricula: '001234' } });
    const cookie = cookieFromLoginResponse(login);
    process.env.TECNICOS_MATRICULAS = 'Ana Souza=009999\nBruno Lima=654321';
    const res = await call('GET', { cookie });
    expect(res.statusCode).toBe(401);
  });

  it('sai limpando o cookie', async () => {
    const res = await call('DELETE');
    expect(res.statusCode).toBe(204);
    expect(res.headers['Set-Cookie']).toContain('Max-Age=0');
  });

  it('aceita a variável em uma linha só separada por ponto e vírgula', async () => {
    const anterior = process.env.TECNICOS_MATRICULAS;
    process.env.TECNICOS_MATRICULAS = 'Ana Souza=001234; Bruno Lima=654321';
    try {
      const res = await call('POST', { body: { matricula: '001234' } });
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ tecnico: 'Ana Souza' });
    } finally {
      process.env.TECNICOS_MATRICULAS = anterior;
    }
  });

  it('rejeita método não permitido', async () => {
    const res = await call('PUT');
    expect(res.statusCode).toBe(405);
  });

  it('reconhece sessão de conta admin sem expor a matrícula', async () => {
    process.env.TECNICOS_MATRICULAS = 'Ana Souza=001234\nBruno Lima=654321';
    process.env.MATRICULA_ADMIN = '654321';
    const account = parseLoginConfig(process.env.TECNICOS_MATRICULAS).find(
      a => a.nome === 'Bruno Lima'
    );
    const token = createSessionToken(account);
    const res = await call('GET', { cookie: `${LOGIN_COOKIE}=${token}` });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ tecnico: 'Bruno Lima' });
  });
});
