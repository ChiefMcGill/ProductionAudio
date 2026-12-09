const APP_CACHE = 'production-audio-app-v10';
const AUDIO_CACHE = 'production-audio-files-v1';

const APP_FILES = [
  './',
  './index.html',
  './manifest.json',
  './audio-library.json',
  './css/style.css',
  './css/layout.css',
  './css/responsive.css',
  './js/app.js',
  './js/audio-engine.js',
  './js/audio-library.js',
  './js/local-media-store.js',
  './js/offline-manager.js',
  './js/settings.js',
  './assets/icons/icon.svg'
];
const APP_FILE_URLS = new Set(
  APP_FILES.filter(file => file !== './').map(file => new URL(file, self.location.href).href)
);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(APP_CACHE).then(cache => cache.addAll(APP_FILES)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key !== APP_CACHE && key !== AUDIO_CACHE).map(key => caches.delete(key))
    ))
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  event.respondWith((async () => {
    const appCache = await caches.open(APP_CACHE);
    const audioCache = await caches.open(AUDIO_CACHE);

    const audioMatch = await audioCache.match(event.request);
    if (audioMatch) return audioMatch;

    try {
      const response = await fetch(event.request);
      if (response.ok && APP_FILE_URLS.has(event.request.url)) {
        await appCache.put(event.request, response.clone());
      }
      return response;
    } catch (error) {
      const appMatch = await appCache.match(event.request);
      if (appMatch) return appMatch;
      if (event.request.mode === 'navigate') {
        return appCache.match('./index.html');
      }
      throw error;
    }
  })());
});
