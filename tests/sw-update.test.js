import { describe, it, expect, afterEach, vi } from 'vitest';

const telemetryMock = vi.hoisted(() => vi.fn());
vi.mock('../scripts/telemetry.js', () => ({ logClientEvent: telemetryMock }));

function createServiceWorkerMock({ controlled = false, updateImpl = async () => {} } = {}) {
  const listeners = {};
  let updateCalls = 0;
  // Função comum (não vi.fn): o vi.fn do Vitest anexa handler ao retorno e mascararia
  // a rejeição não tratada de registration.update().
  const update = () => {
    updateCalls += 1;
    return updateImpl();
  };
  const serviceWorker = {
    controller: controlled ? {} : null,
    register: vi.fn(async () => ({ update })),
    addEventListener: vi.fn((type, handler) => {
      listeners[type] = handler;
    }),
  };
  return {
    serviceWorker,
    updateCalls: () => updateCalls,
    emit(type) {
      listeners[type]?.();
    },
  };
}

async function importModule(sw) {
  vi.resetModules();
  const { createTestDOM } = await import('./helpers/dom-fixture.js');
  createTestDOM();
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: sw.serviceWorker,
  });
  await import('../scripts/sw-update.js');
}

async function loadModule(sw) {
  await importModule(sw);
  await vi.waitFor(() => expect(sw.serviceWorker.addEventListener).toHaveBeenCalled());
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete navigator.serviceWorker;
  document.body.innerHTML = '';
  telemetryMock.mockReset();
});

describe('service worker — registro e atualização', () => {
  it('primeiro install: sem controller, controllerchange não abre o modal', async () => {
    const sw = createServiceWorkerMock({ controlled: false });
    await loadModule(sw);

    expect(sw.serviceWorker.register).toHaveBeenCalledWith('/sw.js');
    sw.emit('controllerchange');

    expect(document.getElementById('update-modal').classList.contains('hidden')).toBe(true);
    expect(telemetryMock).not.toHaveBeenCalled();
  });

  it('atualização disponível: abre o modal e o OK esconde e recarrega o app', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    const sw = createServiceWorkerMock({ controlled: true });
    await loadModule(sw);

    sw.emit('controllerchange');
    const modal = document.getElementById('update-modal');
    expect(modal.classList.contains('hidden')).toBe(false);

    document.getElementById('update-modal-ok').click();
    expect(modal.classList.contains('hidden')).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('não acumula listeners do OK: dois controllerchange e um clique recarrega uma vez', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    const sw = createServiceWorkerMock({ controlled: true });
    await loadModule(sw);

    sw.emit('controllerchange');
    sw.emit('controllerchange');

    document.getElementById('update-modal-ok').click();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('registration.update() rejeitando offline não gera unhandledrejection nem erro no console', async () => {
    const unhandled = [];
    const onUnhandled = reason => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const sw = createServiceWorkerMock({
      updateImpl: () => Promise.reject(new Error('offline')),
    });

    await loadModule(sw);
    await new Promise(resolve => setTimeout(resolve, 10));

    expect(sw.updateCalls()).toBe(1);
    expect(unhandled).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
    expect(telemetryMock).not.toHaveBeenCalled();

    process.off('unhandledRejection', onUnhandled);
  });

  it('falha ao registrar cai no SW_FAILED sem propagar erro', async () => {
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sw = createServiceWorkerMock();
    sw.serviceWorker.register.mockRejectedValueOnce(new Error('sem suporte'));

    await importModule(sw);
    await vi.waitFor(() => expect(telemetryMock).toHaveBeenCalled());

    expect(telemetryMock).toHaveBeenCalledWith('SW_FAILED', expect.objectContaining({}));
    expect(consoleWarn).toHaveBeenCalled();
  });
});
