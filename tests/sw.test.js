import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadServiceWorker({ cachedResponse = null, networkResponse } = {}) {
  const code = fs.readFileSync(path.resolve(__dirname, '../sw.js'), 'utf-8');
  let fetchHandler = null;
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

  return { fetchHandler, fetchMock, cachesMock, cacheMock };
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
});
