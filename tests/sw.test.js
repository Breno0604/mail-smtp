import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadServiceWorker({ cachedResponse = null, networkResponse } = {}) {
  const code = fs.readFileSync(path.resolve(__dirname, '../sw.js'), 'utf-8');
  let fetchHandler = null;
  let installHandler = null;
  const fetchMock = vi.fn(async () => networkResponse);

  const cacheMock = {
    addAll: vi.fn(async () => {}),
    put: vi.fn(async () => {}),
  };
  const cachesMock = {
    open: vi.fn(async () => cacheMock),
    match: vi.fn(async () => cachedResponse),
    keys: vi.fn(async () => []),
    delete: vi.fn(async () => true),
  };

  const selfMock = {
    addEventListener: vi.fn((type, handler) => {
      if (type === 'fetch') fetchHandler = handler;
      if (type === 'install') installHandler = handler;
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

  return { fetchHandler, fetchMock, cachesMock, cacheMock, runInstall };
}

describe('service worker — estratégia de cache', () => {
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
