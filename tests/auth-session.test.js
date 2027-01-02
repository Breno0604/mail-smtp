import { describe, it, expect, afterEach } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  LOGIN_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  parseLoginConfig,
  findAccountByMatricula,
  createSessionToken,
  verifySessionToken,
  getSessionAccount,
  isAdminMatricula,
  buildSessionCookie,
  buildClearCookie,
  createLoginThrottle,
} = require('../netlify/functions/auth-session.cjs');

const originalMatriculas = process.env.TECNICOS_MATRICULAS;
const originalAdmin = process.env.MATRICULA_ADMIN;
const originalAdminLower = process.env.matricula_admin;

afterEach(() => {
  if (originalMatriculas === undefined) delete process.env.TECNICOS_MATRICULAS;
  else process.env.TECNICOS_MATRICULAS = originalMatriculas;
  if (originalAdmin === undefined) delete process.env.MATRICULA_ADMIN;
  else process.env.MATRICULA_ADMIN = originalAdmin;
  if (originalAdminLower === undefined) delete process.env.matricula_admin;
  else process.env.matricula_admin = originalAdminLower;
});

describe('auth-session — cadastro de matrículas', () => {
  it('lê uma conta por linha e preserva zeros à esquerda', () => {
    const contas = parseLoginConfig(' Ana Souza = 001234 \r\nBruno Lima=98765\n\n');
    expect(contas).toEqual([
      { nome: 'Ana Souza', matricula: '001234' },
      { nome: 'Bruno Lima', matricula: '98765' },
    ]);
  });

  it('aceita formatos de uma linha só: ponto e vírgula, vírgula, espaço, pares colados e \\n literal', () => {
    const esperado = [
      { nome: 'Ana', matricula: '1234' },
      { nome: 'Bruno', matricula: '654321' },
      { nome: 'Carla', matricula: '98765' },
    ];
    expect(parseLoginConfig('Ana=1234; Bruno=654321, Carla=98765')).toEqual(esperado);
    expect(parseLoginConfig('Ana=1234 Bruno=654321 Carla=98765')).toEqual(esperado);
    expect(parseLoginConfig('Ana=1234Bruno=654321Carla=98765')).toEqual(esperado);
    expect(parseLoginConfig('Ana=1234\\nBruno=654321\\nCarla=98765')).toEqual(esperado);
  });

  it('tolera aspas em volta do valor ou de cada entrada', () => {
    const esperado = [
      { nome: 'Ana', matricula: '1234' },
      { nome: 'Bruno', matricula: '654321' },
    ];
    expect(parseLoginConfig('"Ana=1234; Bruno=654321"')).toEqual(esperado);
    expect(parseLoginConfig('"Ana=1234","Bruno=654321"')).toEqual(esperado);
    expect(parseLoginConfig("'Ana=1234','Bruno=654321'")).toEqual(esperado);
    expect(parseLoginConfig('"Ana=1234"\n"Bruno=654321"')).toEqual(esperado);
  });

  it('descarta linhas inválidas, matrículas fora de 4–6 dígitos e duplicados', () => {
    const raw = [
      'sem igual',
      '=1234',
      'Nome sem matricula=',
      'Curta=123',
      'Longa=1234567',
      'Letras=12a45',
      'Válida=1234',
      'válida=9999',
      'Outra=1234',
    ].join('\n');
    expect(parseLoginConfig(raw)).toEqual([{ nome: 'Válida', matricula: '1234' }]);
    expect(parseLoginConfig(undefined)).toEqual([]);
  });

  it('encontra a conta apenas pela matrícula exata e válida', () => {
    const contas = parseLoginConfig('Ana=001234\nBruno=654321');
    expect(findAccountByMatricula(contas, '001234')?.nome).toBe('Ana');
    expect(findAccountByMatricula(contas, '1234')).toBeNull();
    expect(findAccountByMatricula(contas, '654322')).toBeNull();
    expect(findAccountByMatricula(contas, '')).toBeNull();
    expect(findAccountByMatricula([], '1234')).toBeNull();
  });
});

describe('auth-session — token e cookie', () => {
  const contas = parseLoginConfig('Ana=001234\nBruno=654321');
  const ana = contas[0];

  it('recusa criar ou verificar token quando SESSION_SECRET está ausente', () => {
    const previous = process.env.SESSION_SECRET;
    const validToken = createSessionToken(ana);
    delete process.env.SESSION_SECRET;
    try {
      expect(() => createSessionToken(ana)).toThrow(/SESSION_SECRET/);
      expect(verifySessionToken(validToken, contas)).toBeNull();
    } finally {
      if (previous === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = previous;
    }
  });

  it('cria token verificável e rejeita payload ou assinatura adulterados', () => {
    const now = 1_800_000_000_000;
    const token = createSessionToken(ana, now);
    expect(verifySessionToken(token, contas, now + 1000)?.nome).toBe('Ana');

    const [version, payload, signature] = token.split('.');
    expect(verifySessionToken(`${version}.${payload}x.${signature}`, contas, now)).toBeNull();
    expect(
      verifySessionToken(`${version}.${payload}.${signature.slice(0, -1)}a`, contas, now)
    ).toBeNull();
    expect(verifySessionToken('lixo', contas, now)).toBeNull();
    expect(verifySessionToken('', contas, now)).toBeNull();
  });

  it('expira depois de 1 ano', () => {
    const now = 1_800_000_000_000;
    const token = createSessionToken(ana, now);
    expect(
      verifySessionToken(token, contas, now + SESSION_MAX_AGE_SECONDS * 1000 - 1000)?.nome
    ).toBe('Ana');
    expect(
      verifySessionToken(token, contas, now + SESSION_MAX_AGE_SECONDS * 1000 + 1000)
    ).toBeNull();
  });

  it('trocar a matrícula ou remover a conta invalida as sessões daquela pessoa', () => {
    const token = createSessionToken(ana);
    const outraMatricula = parseLoginConfig('Ana=999999\nBruno=654321');
    expect(verifySessionToken(token, outraMatricula)).toBeNull();
    expect(verifySessionToken(token, [contas[1]])).toBeNull();
  });

  it('lê o cookie do evento e ignora cookies parecidos', () => {
    process.env.TECNICOS_MATRICULAS = 'Ana=001234\nBruno=654321';
    const token = createSessionToken(ana);
    const event = { headers: { Cookie: `outro=1; ${LOGIN_COOKIE}=${token}; mais=2` } };
    expect(getSessionAccount(event)?.nome).toBe('Ana');
    expect(getSessionAccount({ headers: { cookie: 'outro=1' } })).toBeNull();
    expect(getSessionAccount({})).toBeNull();
  });

  it('monta cookie HttpOnly, Secure e SameSite=Lax e o cookie de limpeza', () => {
    const cookie = buildSessionCookie('abc');
    expect(cookie).toContain(`${LOGIN_COOKIE}=abc`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain(`Max-Age=${SESSION_MAX_AGE_SECONDS}`);
    expect(buildClearCookie()).toContain('Max-Age=0');
  });

  it('identifica a matrícula admin pela variável MATRICULA_ADMIN', () => {
    delete process.env.MATRICULA_ADMIN;
    delete process.env.matricula_admin;
    expect(isAdminMatricula('654321')).toBe(false);
    process.env.MATRICULA_ADMIN = '654321';
    expect(isAdminMatricula('654321')).toBe(true);
    expect(isAdminMatricula('123456')).toBe(false);
    expect(isAdminMatricula('')).toBe(false);
  });
});

describe('auth-session — limite de tentativas', () => {
  it('bloqueia após 5 falhas na janela e libera depois do bloqueio', () => {
    let now = 1000;
    const throttle = createLoginThrottle({ now: () => now });
    for (let i = 0; i < 5; i++) {
      expect(throttle.isBlocked('ip')).toBe(false);
      throttle.registerFailure('ip');
    }
    expect(throttle.isBlocked('ip')).toBe(true);
    now += 60 * 1000 + 1;
    expect(throttle.isBlocked('ip')).toBe(false);
  });

  it('sucesso limpa as falhas e outro IP não é afetado', () => {
    const now = 1000;
    const throttle = createLoginThrottle({ now: () => now });
    for (let i = 0; i < 4; i++) throttle.registerFailure('a');
    throttle.registerSuccess('a');
    throttle.registerFailure('a');
    expect(throttle.isBlocked('a')).toBe(false);
    expect(throttle.isBlocked('b')).toBe(false);
  });
});
