import { vi } from 'vitest';

/**
 * Faz a próxima escrita que casar com o predicado falhar com QuotaExceededError
 * no nível de requisição do IndexedDB (como o navegador faz ao encher o disco).
 * O erro chega ao evento de abort da transação com tx.error preenchido.
 */
export function failNextPutWithQuota(match = value => Boolean(value?.id)) {
  const storePrototype = globalThis.IDBObjectStore.prototype;
  const originalPut = storePrototype.put;
  const spy = vi.spyOn(storePrototype, 'put').mockImplementation(function (value, key) {
    if (match(value, this)) {
      spy.mockRestore();
      return this.transaction._execRequestAsync({
        operation: () => {
          throw new globalThis.DOMException('Quota exceeded', 'QuotaExceededError');
        },
        source: this,
      });
    }
    return originalPut.call(this, value, key);
  });
  return spy;
}
