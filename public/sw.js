const OFFLINE_CACHE = "offline-v2";
const PAGE_CACHE = "grades-page";
const ASSETS = "assets:";
const CALC_CACHE = "calculator";
const CALC = "/finalgradecalculator";
const OFFLINE = "/public/offline.html";
const CDNS = ["cdn.jsdelivr.net", "ajax.googleapis.com", "maxcdn.bootstrapcdn.com", "stackpath.bootstrapcdn.com",
    "cdnjs.cloudflare.com", "fonts.googleapis.com", "fonts.gstatic.com"];

self.addEventListener("install", event => {
    event.waitUntil(caches.open(OFFLINE_CACHE).then(cache => cache.addAll([OFFLINE, "/public/resources/common/pwa-icon-192.png"])));
    self.skipWaiting();
});

self.addEventListener("activate", event => {
    event.waitUntil((async () => {
        if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
        const keys = await caches.keys();
        await Promise.all(keys.filter(key => ![OFFLINE_CACHE, PAGE_CACHE, CALC_CACHE].includes(key) && !key.startsWith(ASSETS)).map(key => caches.delete(key)));
        await self.clients.claim();
    })());
});

self.addEventListener("fetch", event => {
    const request = event.request;
    if (request.method !== "GET") return;
    const url = new URL(request.url);

    if (request.mode === "navigate") {
        event.respondWith(navigate(event, url));
    } else if (url.origin === location.origin ? url.pathname.startsWith("/public/") || ["/socket.io/socket.io.js", "/theme/background.css"].includes(url.pathname)
        : CDNS.includes(url.hostname)) {
        event.respondWith(asset(event));
    }
});

self.addEventListener("message", event => {
    if (event.data === "loaded") event.waitUntil(dropAssets(event.source.id));
});

const savedClient = async () => (await caches.match("/client", {cacheName: PAGE_CACHE}))?.text();

async function dropAssets(keepClient) {
    if (keepClient && keepClient !== await savedClient()) return;
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(ASSETS) && key !== ASSETS + keepClient).map(key => caches.delete(key)));
}

async function clearSaved() {
    await caches.delete(PAGE_CACHE);
    await caches.delete(CALC_CACHE);
    await dropAssets();
}

async function navigate(event, url) {
    if (url.pathname === "/logout") await clearSaved();
    try {
        const response = (await event.preloadResponse) || await fetch(event.request);
        if (url.pathname === "/" && response.ok) {
            if (response.headers.get("X-Offline-Grades")) {
                const copy = response.clone();
                const cache = await caches.open(PAGE_CACHE);
                // Awaited so the page's first asset requests already match
                await cache.put("/client", new Response(event.resultingClientId));
                event.waitUntil(cache.put("/", copy));
            } else if (!url.search) {
                // Login page: signed out
                event.waitUntil(clearSaved());
            }
        } else if (url.pathname === CALC && response.ok) {
            const copy = response.clone();
            event.waitUntil(caches.open(CALC_CACHE).then(cache => cache.put(CALC, copy)));
        }
        return response;
    } catch {
        if (url.pathname === "/") {
            const saved = await caches.match("/", {cacheName: PAGE_CACHE});
            if (saved) return markOffline(saved);
        }
        if (url.pathname === CALC) {
            const saved = await caches.match(CALC, {cacheName: CALC_CACHE});
            if (saved) return markOffline(saved);
        }
        return caches.match(OFFLINE);
    }
}

async function markOffline(response) {
    const savedAt = JSON.stringify(response.headers.get("Date") || "");
    const html = (await response.text()).replace("<head>", `<head><script>window.__savedAt = ${savedAt};</script>`);
    return new Response(html, {headers: {"Content-Type": "text/html; charset=utf-8"}});
}

async function asset(event) {
    const request = event.request;
    try {
        const response = await fetch(request);
        if (response.ok || response.type === "opaque") {
            const copy = response.clone();
            event.waitUntil((async () => {
                const client = await savedClient();
                if (client && client === event.clientId) await (await caches.open(ASSETS + client)).put(request, copy.clone());
                if (new URL((await self.clients.get(event.clientId))?.url ?? location).pathname === CALC) {
                    await (await caches.open(CALC_CACHE)).put(request, copy);
                }
            })());
        }
        return response;
    } catch (e) {
        const cached = await caches.match(request);
        if (cached) return cached;
        throw e;
    }
}
