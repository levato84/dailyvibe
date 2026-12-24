// Daily Vibe — service worker (PWA instalável, shell offline).
// A data e o trio do dia são calculados no cliente a cada abertura;
// nada aqui guarda "o trio de hoje", então o cache nunca serve o dia
// errado como se fosse hoje. places.json é network-first: online,
// sempre a versão atual; offline, a última versão baixada.
const CACHE = 'daily-vibe-shell-v6';
const FONT_CACHE = 'daily-vibe-fonts-v1';
const SHELL = [
  './',
  'index.html',
  'css/styles.css',
  'js/app.js',
  'js/daily.js',
  'js/entries.js',
  'js/favorites.js',
  'js/globe.js',
  'js/spotify.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-192-maskable.png',
  'icons/icon-512-maskable.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== FONT_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Fontes do Google (Bebas Neue + Montserrat): cache-first em cache
  // próprio, para o offline manter a tipografia; sem cache e sem rede,
  // o CSS cai nos fallbacks do sistema.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request)
          .then((response) => {
            if (response.ok || response.type === 'opaque') {
              const copy = response.clone();
              event.waitUntil(caches.open(FONT_CACHE).then((cache) => cache.put(request, copy)));
            }
            return response;
          })
          .catch(() => cached);
        return cached || network;
      })
    );
    return;
  }
  // Fotos, texturas, Spotify e demais origens externas: direto da rede,
  // sem cache — conteúdo do dia nunca fica preso numa cópia antiga.
  if (url.origin !== self.location.origin) return;

  // Navegação: rede primeiro (HTML novo quando houver), shell em cache offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('index.html', { ignoreSearch: true }))
    );
    return;
  }

  // Dados (lugares e lista pública de faixas): network-first com fallback.
  if (url.pathname.endsWith('/data/places.json') || url.pathname.endsWith('/data/tracks-public.json') || url.pathname.endsWith('/data/quotes-public.json') || url.pathname.endsWith('/data/track-context.json')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Shell (CSS/JS/ícones/manifest): cache primeiro, atualiza em segundo plano.
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
