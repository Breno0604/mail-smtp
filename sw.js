const CACHE_NAME = 'retorno-v297';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/styles/tokens.css',
  '/styles/base.css',
  '/styles/components.css',
  '/styles/sidebar.css',
  '/styles/overlays.css',
  '/styles/attachments.css',
  '/styles/forms.css',
  '/styles/pickers.css',
  '/styles/login.css',
  '/styles/overrides.css',
  '/tailwind.css',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/fonts/inter-latin.woff2',
  '/scripts/app.js',
  '/scripts/attachment-identity.js',
  '/scripts/attachment-processing.js',
  '/scripts/attachment-types.js',
  '/scripts/attachments.js',
  '/scripts/auth.js',
  '/scripts/collectors.js',
  '/scripts/compress.js',
  '/scripts/db.js',
  '/scripts/dom.js',
  '/scripts/duplicate.js',
  '/scripts/email.js',
  '/scripts/equipment-keys.js',
  '/scripts/equipment.js',
  '/scripts/filled-state.js',
  '/scripts/fields.js',
  '/scripts/data/fields-data.js',
  '/scripts/datepicker.js',
  '/scripts/iniciais.js',
  '/scripts/limits.js',
  '/scripts/login.js',
  '/scripts/orientation.js',
  '/scripts/pdf-compress.js',
  '/scripts/pdf-render.js',
  '/scripts/pending-draft.js',
  '/scripts/persistence.js',
  '/scripts/reset.js',
  '/scripts/restore.js',
  '/scripts/data/retorno-templates.js',
  '/scripts/retornos.js',
  '/scripts/send-attachments.js',
  '/scripts/send-warmup.js',
  '/scripts/send.js',
  '/scripts/sidebar.js',
  '/scripts/state.js',
  '/scripts/sticky-headers.js',
  '/scripts/styles.js',
  '/scripts/sw-update.js',
  '/scripts/tecnicos.js',
  '/scripts/telemetry.js',
  '/scripts/timepicker.js',
  '/scripts/ui.js',
  '/scripts/uuid.js',
  '/scripts/utils.js',
  '/scripts/validation.js',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(cache => {
        return cache.addAll(STATIC_ASSETS).catch(err => {
          console.error('[SW] Falha ao cachear assets:', err.message);
          fetch('/api/report', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              code: 'SW_CACHE_FAILED',
              ua: String(navigator.userAgent).slice(0, 200),
              action: 'guardando os arquivos do aplicativo para uso offline',
              message: String(err?.message || err || '').slice(0, 200),
              errCode: err?.name,
            }),
            keepalive: true,
          }).catch(() => {});
        });
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(cacheNames => {
        return Promise.all(
          cacheNames
            .filter(name => name !== CACHE_NAME)
            .map(name => {
              return caches.delete(name);
            })
        );
      })
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (!event.request.url.startsWith('http')) return;

  if (event.request.method !== 'GET') return;

  if (event.request.url.includes('/api/')) {
    return;
  }

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then(response => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // Scripts e estilos: rede primeiro, cache só como fallback offline.
  // Com cache-first, uma versão antiga em cache continuava rodando a
  // validação antiga mesmo com a correção publicada, e o HTML novo podia
  // carregar com CSS antigo durante uma atualização (quebrando os modais).
  if (
    event.request.destination === 'script' ||
    event.request.destination === 'style' ||
    event.request.url.includes('/scripts/') ||
    event.request.url.endsWith('.css')
  ) {
    event.respondWith(
      fetch(event.request)
        .then(response => {
          if (response && response.status === 200 && response.type === 'basic') {
            const clone = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(cachedResponse => {
      if (cachedResponse) {
        return cachedResponse;
      }

      return fetch(event.request).then(response => {
        if (!response || response.status !== 200 || response.type !== 'basic') {
          return response;
        }

        const responseToCache = response.clone();

        caches.open(CACHE_NAME).then(cache => {
          cache.put(event.request, responseToCache);
        });

        return response;
      });
    })
  );
});
