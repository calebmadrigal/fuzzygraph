const scope = self.registration.scope;
const scopedURL = path => new URL(path, scope).href;
const cachePrefix = `fuzzygraph-pwa:${scope}:`;
const cacheName = `${cachePrefix}__BUILD_REVISION__`;
const appShell = scopedURL('index.html');
const appPages = new Set([scope, appShell, scopedURL('v5.html')]);
const installAssets = new Set([
    appShell,
    scopedURL('manifest.webmanifest'),
    scopedURL('android-chrome-192x192.png'),
    scopedURL('android-chrome-512x512.png'),
    scopedURL('apple-touch-icon.png'),
]);

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(cacheName);
        await cache.addAll([...installAssets].map(url => new Request(url, { cache: 'reload' })));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const cacheNames = await caches.keys();
        await Promise.all(cacheNames
            .filter(name => name.startsWith(cachePrefix) && name !== cacheName)
            .map(name => caches.delete(name)));
        await self.clients.claim();
    })());
});

async function loadApp(request) {
    try {
        return await fetch(request);
    } catch (error) {
        const cache = await caches.open(cacheName);
        const offlineApp = await cache.match(appShell);
        if (offlineApp) return offlineApp;
        throw error;
    }
}

self.addEventListener('fetch', event => {
    const { request } = event;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    url.search = '';
    if (request.mode === 'navigate' && appPages.has(url.href)) {
        // Both entry pages contain the same app, and share settings are read from the current URL.
        event.respondWith(loadApp(request));
    } else if (installAssets.has(url.href)) {
        event.respondWith((async () => {
            const cache = await caches.open(cacheName);
            return (await cache.match(url.href)) ?? fetch(request);
        })());
    }
});
