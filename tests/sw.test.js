import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadServiceWorker({
  cachedResponse = null,
  networkResponse,
  addAllError = null,
  cacheNames = [],
  missingAssets = [],
} = {}) {
  const code = fs.readFileSync(path.resolve(__dirname, '../sw.js'), 'utf-8');
  const cacheName = /const CACHE_NAME = '([^']+)'/.exec(code)[1];
  let fetchHandler = null;
  let installHandler = null;
  let activateHandler = null;
  const fetchMock = vi.fn(async () => networkResponse);

  const cacheMock = {
    addAll: vi.fn(async () => {
      if (addAllError) throw addAllError;
    }),
    put: vi.fn(async () => {}),
    match: vi.fn(async asset => (missingAssets.includes(asset) ? null : { ok: true })),
  };
  const cachesMock = {
    open: vi.fn(async () => cacheMock),
    match: vi.fn(async () => cachedResponse),
    keys: vi.fn(async () => cacheNames),
    delete: vi.fn(async () => true),
  };

  const selfMock = {
    addEventListener: vi.fn((type, handler) => {
      if (type === 'fetch') fetchHandler = handler;
      if (type === 'install') installHandler = handler;
      if (type === 'activate') activateHandler = handler;
    }),
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}) },
  };

  const context = {
    self: selfMock,
    caches: cachesMock,
    fetch: fetchMock,
    navigator: { userAgent: 'vitest' },
    console,
  };

  vm.createContext(context);
  vm.runInContext(code, context);

  const runInstall = async () => {
    let promise;
    installHandler({ waitUntil: p => (promise = p) });
    await promise;
  };

  const runActivate = async () => {
    let promise;
    activateHandler({ waitUntil: p => (promise = p) });
    await promise;
  };

  return {
    fetchHandler,
    fetchMock,
    cachesMock,
    cacheMock,
    selfMock,
    cacheName,
    runInstall,
    runActivate,
  };
}

describe('service worker — estratégia de cache', () => {
  const PROJECT_ROOT = path.resolve(__dirname, '..');

  async function getStaticAssets() {
    const { runInstall, cacheMock } = loadServiceWorker();
    await runInstall();
    return cacheMock.addAll.mock.calls[0][0];
  }

  it('busca o CSS na rede primeiro, mesmo com versão em cache, para não misturar HTML novo com CSS antigo', async () => {
    const networkResponse = {
      status: 200,
      type: 'basic',
      clone() {
        return this;
      },
    };
    const cachedCss = { status: 200, fromCache: true };
    const { fetchHandler, fetchMock, cachesMock } = loadServiceWorker({
      cachedResponse: cachedCss,
      networkResponse,
    });

    const request = {
      url: 'https://app.example/style.css',
      method: 'GET',
      mode: 'no-cors',
      destination: 'style',
    };
    let responsePromise;
    fetchHandler({ request, respondWith: p => (responsePromise = p) });

    const result = await responsePromise;
    expect(fetchMock).toHaveBeenCalledWith(request);
    expect(result).toBe(networkResponse);
    expect(cachesMock.match).not.toHaveBeenCalled();
  });

  it('pré-cacheia os módulos novos sem baixar as bibliotecas de PDF no install', async () => {
    const { runInstall, cacheMock } = loadServiceWorker();
    await runInstall();
    const assets = cacheMock.addAll.mock.calls[0][0];
    expect(assets).toEqual(
      expect.arrayContaining([
        '/scripts/attachment-types.js',
        '/scripts/pdf-render.js',
        '/scripts/pdf-compress.js',
        '/scripts/send-attachments.js',
        '/scripts/send-warmup.js',
      ])
    );
    expect(assets).not.toEqual(
      expect.arrayContaining([
        '/scripts/vendor/pdfjs/pdf.min.mjs',
        '/scripts/vendor/pdfjs/pdf.worker.min.mjs',
        '/scripts/vendor/pdf-lib/pdf-lib.esm.min.js',
      ])
    );
    for (const asset of assets.filter(a => a.startsWith('/scripts/'))) {
      expect(fs.existsSync(path.resolve(__dirname, '..', asset.slice(1)))).toBe(true);
    }
  });

  it('pré-cacheia todos os scripts do projeto fora de vendor', async () => {
    const { runInstall, cacheMock } = loadServiceWorker();
    await runInstall();
    const assets = cacheMock.addAll.mock.calls[0][0];

    const walk = dir =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return entry.name === 'vendor' ? [] : walk(full);
        return entry.name.endsWith('.js') ? [full] : [];
      });

    const root = path.resolve(__dirname, '..');
    const expected = walk(path.join(root, 'scripts'))
      .map(file => '/' + path.relative(root, file).split(path.sep).join('/'))
      .sort();

    expect(assets.filter(asset => asset.startsWith('/scripts/')).sort()).toEqual(expected);
  });

  it('todo asset pré-cacheado existe no disco, exceto a rota raiz', async () => {
    const assets = await getStaticAssets();
    const files = assets.filter(asset => asset !== '/');
    for (const asset of files) {
      expect(fs.existsSync(path.join(PROJECT_ROOT, asset.slice(1))), asset).toBe(true);
    }
  });

  it('pré-cacheia exatamente os CSS de styles/ e a fonte Inter', async () => {
    const assets = await getStaticAssets();
    const cssFiles = fs
      .readdirSync(path.join(PROJECT_ROOT, 'styles'))
      .filter(name => name.endsWith('.css'))
      .map(name => `/styles/${name}`)
      .sort();

    const cssAssets = assets.filter(
      asset => asset.startsWith('/styles/') && asset.endsWith('.css')
    );

    expect(cssAssets.sort()).toEqual(cssFiles);
    expect(assets).toContain('/fonts/inter-latin.woff2');
  });

  it('index.html referencia os CSS de styles/ na ordem do SW, antes do tailwind.css', async () => {
    const assets = await getStaticAssets();
    const cssAssets = assets.filter(asset => asset.startsWith('/styles/'));
    const html = fs.readFileSync(path.join(PROJECT_ROOT, 'index.html'), 'utf-8');
    const stylesheetLinks = [...html.matchAll(/<link\b[^>]*>/g)]
      .map(tag => tag[0])
      .filter(tag => tag.includes('rel="stylesheet"'))
      .map(tag => '/' + /href="([^"]+)"/.exec(tag)[1]);

    expect(stylesheetLinks.filter(href => href.startsWith('/styles/'))).toEqual(cssAssets);
    expect(stylesheetLinks.indexOf('/tailwind.css')).toBe(cssAssets.length);
  });

  it('cacheia as bibliotecas de PDF sob demanda quando são carregadas online', async () => {
    const networkResponse = {
      status: 200,
      type: 'basic',
      clone() {
        return this;
      },
    };
    const { fetchHandler, fetchMock, cacheMock } = loadServiceWorker({ networkResponse });

    for (const file of [
      '/scripts/vendor/pdfjs/pdf.min.mjs',
      '/scripts/vendor/pdfjs/pdf.worker.min.mjs',
      '/scripts/vendor/pdf-lib/pdf-lib.esm.min.js',
    ]) {
      const request = {
        url: `https://app.example${file}`,
        method: 'GET',
        mode: 'no-cors',
        destination: file.includes('worker') ? 'worker' : 'script',
      };
      let responsePromise;
      fetchHandler({ request, respondWith: p => (responsePromise = p) });
      const result = await responsePromise;
      expect(result).toBe(networkResponse);
      expect(fetchMock).toHaveBeenCalledWith(request);
    }
    await vi.waitFor(() => expect(cacheMock.put).toHaveBeenCalledTimes(3));
  });
});

describe('service worker — install/activate só com cache completo', () => {
  it('rejeita o install quando addAll falha: não ativa e não apaga o cache antigo', async () => {
    const error = new Error('rede instável');
    const { runInstall, runActivate, selfMock, cachesMock, fetchMock } = loadServiceWorker({
      addAllError: error,
      cacheNames: ['retorno-v1'],
      missingAssets: ['/scripts/app.js'],
    });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(runInstall()).rejects.toThrow('rede instável');
    expect(selfMock.skipWaiting).not.toHaveBeenCalled();

    const reportCall = fetchMock.mock.calls.find(call => call[0] === '/api/report');
    expect(reportCall).toBeTruthy();
    expect(JSON.parse(reportCall[1].body).code).toBe('SW_CACHE_FAILED');

    await runActivate();
    expect(cachesMock.delete).not.toHaveBeenCalled();
    expect(selfMock.clients.claim).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalled();

    consoleError.mockRestore();
  });

  it('preserva os caches antigos no activate quando falta algum asset no cache atual', async () => {
    const { runInstall, runActivate, selfMock, cachesMock } = loadServiceWorker({
      cacheNames: ['retorno-v1'],
      missingAssets: ['/styles/base.css'],
    });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    await runInstall();
    expect(selfMock.skipWaiting).toHaveBeenCalled();

    await runActivate();
    expect(cachesMock.delete).not.toHaveBeenCalled();
    expect(selfMock.clients.claim).not.toHaveBeenCalled();

    consoleError.mockRestore();
  });

  it('fluxo de sucesso: ativa o SW, apaga só caches antigos e assume os clientes', async () => {
    const { runInstall, runActivate, selfMock, cachesMock, cacheName } = loadServiceWorker({
      cacheNames: ['retorno-v1', 'retorno-v2'],
    });

    await runInstall();
    expect(selfMock.skipWaiting).toHaveBeenCalledTimes(1);

    await runActivate();
    expect(cachesMock.delete.mock.calls.map(call => call[0])).toEqual(['retorno-v1', 'retorno-v2']);
    expect(cachesMock.delete).not.toHaveBeenCalledWith(cacheName);
    expect(selfMock.clients.claim).toHaveBeenCalledTimes(1);
    expect(cachesMock.delete.mock.invocationCallOrder[0]).toBeLessThan(
      selfMock.clients.claim.mock.invocationCallOrder[0]
    );
  });
});
