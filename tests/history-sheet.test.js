import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import { iniciaisFields } from '../scripts/fields.js';

const require = createRequire(import.meta.url);
const {
  HISTORY_HEADERS,
  HISTORY_SHEET_TIMEOUT_MS,
  buildHistoryRow,
  appendHistoryRow,
} = require('../netlify/functions/history-sheet.cjs');

const SHEET_URL = 'https://script.google.com/macros/s/abc123/exec';
const SHEET_TOKEN = 'segredo-super-longo';

describe('netlify/functions/history-sheet.cjs', () => {
  const originalUrl = process.env.HISTORY_SHEET_URL;
  const originalToken = process.env.HISTORY_SHEET_TOKEN;
  let logSpy;

  beforeEach(() => {
    process.env.HISTORY_SHEET_URL = SHEET_URL;
    process.env.HISTORY_SHEET_TOKEN = SHEET_TOKEN;
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    logSpy.mockRestore();
    if (originalUrl === undefined) delete process.env.HISTORY_SHEET_URL;
    else process.env.HISTORY_SHEET_URL = originalUrl;
    if (originalToken === undefined) delete process.env.HISTORY_SHEET_TOKEN;
    else process.env.HISTORY_SHEET_TOKEN = originalToken;
  });

  it('define as colunas do Setor 1 e a coluna Retorno na ordem exata', () => {
    expect(HISTORY_HEADERS).toEqual([
      'Líder',
      'Parceiro',
      'Município',
      'Coordenadas',
      'UC',
      'OS',
      'Notificado',
      'Placa',
      'Data',
      'Início',
      'Fim',
      'Tipo de Ordem',
      'Retorno',
    ]);
  });

  it('mantém as colunas sincronizadas com os campos reais do Setor 1', () => {
    expect(HISTORY_HEADERS).toEqual([...iniciaisFields.map(field => field.label), 'Retorno']);
    const iniciais = Object.fromEntries(
      iniciaisFields.map((field, index) => [field.nome, `valor-${index}`])
    );
    const row = buildHistoryRow(iniciais, '');
    expect(row).toEqual([...iniciaisFields.map((_, index) => `valor-${index}`), '-']);
  });

  it('monta a linha na ordem e preenche campos vazios ou ausentes com "-"', () => {
    const row = buildHistoryRow(
      {
        lider: 'Ana',
        parceiro: '',
        municipio: '   ',
        coordenadas: null,
        uc: '12345',
        os: undefined,
        notificado: 'SIM',
        placa: 'RIE0D84',
        data: '2026-12-26',
        hora_inicio: '08:00',
        hora_fim: '09:00',
        'tipo-ordem': 'VISTORIA DA UC',
      },
      'TEXTO FINAL'
    );

    expect(row).toEqual([
      'Ana',
      '-',
      '-',
      '-',
      '12345',
      '-',
      'SIM',
      'RIE0D84',
      '26/12/2026',
      '08:00',
      '09:00',
      'VISTORIA DA UC',
      'TEXTO FINAL',
    ]);
  });

  it('remove quebras de linha e espaços repetidos das células', () => {
    const row = buildHistoryRow(
      { lider: 'Ana\n\nSouza', municipio: 'FORTALEZA   CE' },
      'UC: 12345\r\n\r\nRETORNO   FINAL\t\nFIM'
    );

    expect(row[0]).toBe('Ana Souza');
    expect(row[2]).toBe('FORTALEZA CE');
    expect(row[12]).toBe('UC: 12345 RETORNO FINAL FIM');
  });

  it('neutraliza formula injection sem alterar coordenadas negativas nem "-"', () => {
    const row = buildHistoryRow(
      {
        lider: '=CMD|calc!A0',
        parceiro: '+1+1',
        municipio: '@SUM(A1:A2)',
        coordenadas: '-3.12345678,-38.41567890',
        os: '-SUM(A1:A2)',
      },
      '=HYPERLINK("https://evil.example","clique")'
    );

    expect(row[0]).toBe("'=CMD|calc!A0");
    expect(row[1]).toBe("'+1+1");
    expect(row[2]).toBe("'@SUM(A1:A2)");
    expect(row[3]).toBe('-3.12345678,-38.41567890');
    expect(row[4]).toBe('-');
    expect(row[5]).toBe("'-SUM(A1:A2)");
    expect(row[12]).toBe('\'=HYPERLINK("https://evil.example","clique")');
  });

  it('neutraliza valores iniciados por "-" que tentam se passar por número ou coordenada', () => {
    const row = buildHistoryRow(
      {
        lider: '-2+3+cmd|calc',
        parceiro: '-2+3+SUM(A1)',
        municipio: '-.5+cmd',
        coordenadas: '-3.12345678,-38.41567890|x',
        uc: '-1-1',
        os: '-SUM(A1:A2)',
      },
      '-2+3+cmd|calc'
    );

    expect(row[0]).toBe("'-2+3+cmd|calc");
    expect(row[1]).toBe("'-2+3+SUM(A1)");
    expect(row[2]).toBe("'-.5+cmd");
    expect(row[3]).toBe("'-3.12345678,-38.41567890|x");
    expect(row[4]).toBe("'-1-1");
    expect(row[5]).toBe("'-SUM(A1:A2)");
    expect(row[12]).toBe("'-2+3+cmd|calc");
  });

  it('preserva números negativos puros, coordenadas negativas e o placeholder "-"', () => {
    const row = buildHistoryRow(
      {
        lider: '-42',
        parceiro: '-3.5',
        municipio: '-',
        coordenadas: '-3.12345678,-38.41567890',
        uc: '-0',
        os: '-',
      },
      '-7'
    );

    expect(row[0]).toBe('-42');
    expect(row[1]).toBe('-3.5');
    expect(row[2]).toBe('-');
    expect(row[3]).toBe('-3.12345678,-38.41567890');
    expect(row[4]).toBe('-0');
    expect(row[5]).toBe('-');
    expect(row[12]).toBe('-7');
  });

  it('trata campos ausentes e revisão vazia como "-"', () => {
    const row = buildHistoryRow({}, '  \n ');
    expect(row).toEqual(Array(13).fill('-'));
  });

  it('converte a data do formulário para dd/mm/yyyy e preserva valor fora do padrão', () => {
    expect(buildHistoryRow({ data: '2026-12-25' }, '')[8]).toBe('25/12/2026');
    expect(buildHistoryRow({ data: '25/12/2026' }, '')[8]).toBe('25/12/2026');
    expect(buildHistoryRow({ data: '' }, '')[8]).toBe('-');
  });

  it('envia token e linha ao webhook configurado com timeout de 20s', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve('ok'),
    });
    vi.stubGlobal('fetch', fetchSpy);

    const ok = await appendHistoryRow({
      iniciais: { lider: 'Ana', uc: '12345' },
      review: 'TEXTO\nFINAL',
      requestId: 'req-1',
    });

    expect(ok).toBe(true);
    expect(HISTORY_SHEET_TIMEOUT_MS).toBe(20000);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, options] = fetchSpy.mock.calls[0];
    expect(url).toBe(SHEET_URL);
    expect(options.method).toBe('POST');
    expect(options.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(options.signal).toBeDefined();
    expect(JSON.parse(options.body)).toEqual({
      token: SHEET_TOKEN,
      row: ['Ana', '-', '-', '-', '12345', '-', '-', '-', '-', '-', '-', '-', 'TEXTO FINAL'],
    });
  });

  it('não chama o webhook quando a URL não está configurada e loga missing_config sem vazar o token', async () => {
    delete process.env.HISTORY_SHEET_URL;
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const ok = await appendHistoryRow({
      iniciais: {},
      review: 'texto',
      requestId: 'req-missing-url',
    });

    expect(ok).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledTimes(1);
    const logLine = logSpy.mock.calls[0][0];
    expect(JSON.parse(logLine)).toMatchObject({
      level: 'warn',
      code: 'HISTORY_SHEET_FAILED',
      requestId: 'req-missing-url',
      reason: 'missing_config',
      field: 'HISTORY_SHEET_URL',
    });
    expect(logLine).not.toContain(SHEET_TOKEN);
    expect(logLine).not.toContain(SHEET_URL);
  });

  it('não chama o webhook quando o token não está configurado e loga missing_config sem vazar a URL', async () => {
    delete process.env.HISTORY_SHEET_TOKEN;
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const ok = await appendHistoryRow({
      iniciais: {},
      review: 'texto',
      requestId: 'req-missing-token',
    });

    expect(ok).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledTimes(1);
    const logLine = logSpy.mock.calls[0][0];
    expect(JSON.parse(logLine)).toMatchObject({
      level: 'warn',
      code: 'HISTORY_SHEET_FAILED',
      requestId: 'req-missing-token',
      reason: 'missing_config',
      field: 'HISTORY_SHEET_TOKEN',
    });
    expect(logLine).not.toContain(SHEET_TOKEN);
    expect(logLine).not.toContain(SHEET_URL);
  });

  it('ignora resposta de erro do webhook e registra apenas log sem dados sensíveis', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: () => Promise.resolve('erro interno'),
    });
    vi.stubGlobal('fetch', fetchSpy);

    const ok = await appendHistoryRow({
      iniciais: { uc: '12345' },
      review: 'texto',
      requestId: 'req-2',
    });

    expect(ok).toBe(false);
    expect(logSpy).toHaveBeenCalledTimes(1);
    const logLine = logSpy.mock.calls[0][0];
    expect(JSON.parse(logLine)).toMatchObject({
      level: 'warn',
      code: 'HISTORY_SHEET_FAILED',
      requestId: 'req-2',
      status: 500,
    });
    expect(logLine).not.toContain(SHEET_URL);
    expect(logLine).not.toContain(SHEET_TOKEN);
  });

  it('trata resposta HTTP 200 com recusa do script como falha', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve('unauthorized'),
    });
    vi.stubGlobal('fetch', fetchSpy);

    const ok = await appendHistoryRow({
      iniciais: { uc: '12345' },
      review: 'texto',
      requestId: 'req-4',
    });

    expect(ok).toBe(false);
    expect(JSON.parse(logSpy.mock.calls[0][0])).toMatchObject({
      level: 'warn',
      code: 'HISTORY_SHEET_FAILED',
      requestId: 'req-4',
      status: 200,
      reason: 'unauthorized',
    });
  });

  it('não expõe resposta desconhecida do script no log', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve('<html>falha inesperada</html>'),
    });
    vi.stubGlobal('fetch', fetchSpy);

    const ok = await appendHistoryRow({
      iniciais: { uc: '12345' },
      review: 'texto',
      requestId: 'req-5',
    });

    expect(ok).toBe(false);
    const logLine = logSpy.mock.calls[0][0];
    expect(JSON.parse(logLine)).not.toHaveProperty('reason');
    expect(logLine).not.toContain('falha inesperada');
  });

  it('ignora falha de rede ou timeout sem lançar exceção nem vazar URL ou token', async () => {
    const networkError = new Error(`Falha ao conectar em ${SHEET_URL}`);
    networkError.name = 'TimeoutError';
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(networkError));

    await expect(
      appendHistoryRow({ iniciais: { uc: '12345' }, review: 'texto', requestId: 'req-3' })
    ).resolves.toBe(false);

    expect(logSpy).toHaveBeenCalledTimes(1);
    const logLine = logSpy.mock.calls[0][0];
    expect(JSON.parse(logLine)).toMatchObject({
      level: 'warn',
      code: 'HISTORY_SHEET_FAILED',
      requestId: 'req-3',
      errCode: 'TimeoutError',
    });
    expect(logLine).not.toContain(SHEET_URL);
    expect(logLine).not.toContain(SHEET_TOKEN);
    expect(logLine).not.toContain('Falha ao conectar');
  });
});
