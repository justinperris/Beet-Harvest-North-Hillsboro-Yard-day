/* Field Report - offline + update service worker.
   Keep this file in the same folder as the app's HTML file.
   Behavior: open instantly from the saved copy (works with no signal); whenever
   there is internet, quietly fetch the newest copy and, if it differs, tell the
   page to show an "update available" banner. Saved reports/history live in the
   browser's own storage and are never touched by updates. */
const CACHE = 'dave-diy-report-v1';

self.addEventListener('install', () => { self.skipWaiting(); });

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        for (const k of await caches.keys()) { if (k.startsWith('dave-diy-report-') && k !== CACHE) await caches.delete(k); }
        await self.clients.claim();
    })());
});

async function sameBytes(a, b) {
    const [x, y] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]);
    if (x.byteLength !== y.byteLength) return false;
    const p = new Uint8Array(x), q = new Uint8Array(y);
    for (let i = 0; i < p.length; i++) { if (p[i] !== q[i]) return false; }
    return true;
}

// Fetch the newest copy of the page; store it; tell open pages if it changed.
async function revalidate(url) {
    const cache = await caches.open(CACHE);
    const key = new Request(url);
    const cached = await cache.match(key, { ignoreSearch: true });
    const net = await fetch(url, { cache: 'no-store' });
    if (!net || !net.ok) return net;
    const fresh = net.clone();
    if (cached && !(await sameBytes(cached.clone(), net.clone()))) {
        await cache.put(key, fresh);
        const pages = await self.clients.matchAll({ type: 'window' });
        pages.forEach((c) => c.postMessage({ type: 'UPDATE_READY' }));
    } else if (!cached) {
        await cache.put(key, fresh);
    }
    return net;
}

self.addEventListener('message', (event) => {
    const d = event.data;
    if (d && d.type === 'CHECK' && d.url) {
        event.waitUntil(revalidate(d.url).catch(() => {}));
    }
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET' || req.mode !== 'navigate') return;
    if (new URL(req.url).origin !== self.location.origin) return;
    event.respondWith((async () => {
        const cache = await caches.open(CACHE);
        const cached = await cache.match(req, { ignoreSearch: true });
        if (cached) {
            // Show the saved copy right away; look for a newer one in the background.
            event.waitUntil(revalidate(req.url.split('#')[0]).catch(() => {}));
            return cached;
        }
        try {
            const net = await revalidate(req.url.split('#')[0]);
            return net;
        } catch (e) {
            return new Response('You are offline and this page has not been saved yet. Open it once while online.',
                { status: 503, headers: { 'Content-Type': 'text/plain' } });
        }
    })());
});
