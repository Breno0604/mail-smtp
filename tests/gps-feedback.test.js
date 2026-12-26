import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDOM } from './helpers/dom-fixture.js';
import { renderIniciais } from '../scripts/iniciais.js';
import { DOM } from '../scripts/dom.js';
import { state } from '../scripts/state.js';

function mockGeolocation(impl) {
  const getCurrentPosition = vi.fn(impl);
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition },
  });
  return getCurrentPosition;
}

describe('coordenadas — feedback da captura de GPS', () => {
  beforeEach(() => {
    createTestDOM();
    state.iniciais = {};
  });

  afterEach(() => {
    delete navigator.geolocation;
    vi.useRealTimers();
  });

  it('mostra spinner/status imediato e bloqueia clique duplo', async () => {
    renderIniciais();
    const input = document.getElementById('coordenadas');
    const btn = document.querySelector('.coord-refresh');
    const status = document.querySelector('.coord-status');
    let resolvePosition;
    const getCurrentPosition = mockGeolocation((success, _error, options) => {
      resolvePosition = () => success({ coords: { latitude: -3.1, longitude: -38.4 } });
    });

    btn.click();
    btn.click();

    expect(btn.disabled).toBe(true);
    expect(btn.classList.contains('is-loading')).toBe(true);
    expect(btn.getAttribute('aria-busy')).toBe('true');
    expect(status.textContent).toBe('Capturando GPS...');
    expect(getCurrentPosition).toHaveBeenCalledOnce();
    const options = getCurrentPosition.mock.calls[0][2];
    expect(options.enableHighAccuracy).toBe(true);
    expect(options.maximumAge).toBe(0);
    expect(options.timeout).toBeGreaterThan(0);

    resolvePosition();
    await vi.waitFor(() => expect(input.value).toBe('-3.1000,-38.4000'));
    await vi.waitFor(() => expect(btn.disabled).toBe(false));

    expect(btn.classList.contains('is-loading')).toBe(false);
    expect(btn.hasAttribute('aria-busy')).toBe(false);
    expect(status.textContent).toBe('Coordenadas atualizadas');
    expect(DOM.toast.textContent).toContain('Coordenadas atualizadas');
  });

  it.each([
    [{ code: 1 }, /permissão negada/i],
    [{ code: 2 }, /indisponível/i],
    [{ code: 3 }, /tempo esgotado/i],
  ])('trata falha explícita (%o) e restaura o botão', async (geoError, pattern) => {
    renderIniciais();
    const input = document.getElementById('coordenadas');
    input.value = '-1.0000,-2.0000';
    const btn = document.querySelector('.coord-refresh');
    mockGeolocation((_success, error) => error(geoError));

    btn.click();
    await vi.waitFor(() => expect(DOM.confirmModal.classList.contains('hidden')).toBe(false));
    DOM.confirmModalOk.click();

    await vi.waitFor(() => expect(DOM.toast.textContent).toMatch(pattern));
    await vi.waitFor(() => expect(btn.disabled).toBe(false));
    expect(btn.classList.contains('is-loading')).toBe(false);
    expect(btn.hasAttribute('aria-busy')).toBe(false);
    expect(input.value).toBe('-1.0000,-2.0000');
  });

  it('não captura quando o usuário cancela a substituição', async () => {
    renderIniciais();
    const input = document.getElementById('coordenadas');
    input.value = '-1.0000,-2.0000';
    const btn = document.querySelector('.coord-refresh');
    const getCurrentPosition = mockGeolocation(() => {});

    btn.click();
    await vi.waitFor(() => expect(DOM.confirmModal.classList.contains('hidden')).toBe(false));
    expect(btn.disabled).toBe(true);
    DOM.confirmModalCancel.click();

    await vi.waitFor(() => expect(btn.disabled).toBe(false));
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(input.value).toBe('-1.0000,-2.0000');
  });
});
