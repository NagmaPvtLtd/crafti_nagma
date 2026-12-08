/* Bump the version whenever the offline shell changes: `activate` deletes every
 * cache that is not this one, so a cached /offline page can never keep pointing
 * at chunks a later build no longer serves (which leaves the page unhydrated and
 * its buttons dead). */
const OFFLINE_CACHE = "crafti-nagma-offline-v2";
const OFFLINE_PAGES = ["/offline", "/hi/offline"];
const DEFAULT_OFFLINE_PAGE = "/offline";
const HINDI_PREFIX = "/hi";
const REFRESH_AFTER_MS = 30 * 60 * 1000;
const WARM_TIMEOUT_MS = 8000;
const ASSET_PATTERN = /["'(](\/_next\/static\/[^"')\s]+|\/_next\/image\?[^"'\s)]+|(?:\/assets\/|\/icons\/)[^"')\s]+)["')]/g;

let warming = false;
let lastWarmAt = 0;

self.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.race([
      warmOfflinePages().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, WARM_TIMEOUT_MS)),
    ]).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([cleanupCaches(), self.clients.claim()]).then(() => undefined),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (isStaticAsset(url.pathname)) {
    event.respondWith(handleAsset(request));
  }
});

async function handleNavigation(request) {
  try {
    const response = await fetch(request);
    refreshInBackground();
    return response;
  } catch {
    const cached = await matchOfflinePage(request.url);
    if (cached) return cached;
    return offlineFallback();
  }
}

async function handleAsset(request) {
  try {
    const response = await fetch(request);

    if (response.ok && response.type === "basic") {
      const cache = await caches.open(OFFLINE_CACHE);
      await cache.put(request, response.clone());
    }

    return response;
  } catch (error) {
    const cached = await caches.match(request);
    if (cached) return cached;
    throw error;
  }
}

function isStaticAsset(pathname) {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/assets/") ||
    pathname.startsWith("/icons/")
  );
}

async function matchOfflinePage(rawUrl) {
  const { pathname } = new URL(rawUrl);
  const isHindi =
    pathname === HINDI_PREFIX || pathname.startsWith(HINDI_PREFIX + "/");
  const cache = await caches.open(OFFLINE_CACHE);
  const preferred = await cache.match(isHindi ? OFFLINE_PAGES[1] : OFFLINE_PAGES[0]);

  if (preferred) return preferred;

  return (await cache.match(DEFAULT_OFFLINE_PAGE)) || undefined;
}

function refreshInBackground() {
  if (warming || Date.now() - lastWarmAt < REFRESH_AFTER_MS) return;

  warming = true;
  lastWarmAt = Date.now();

  warmOfflinePages()
    .catch(() => undefined)
    .then(() => {
      warming = false;
    });
}

async function warmOfflinePages() {
  await Promise.allSettled(OFFLINE_PAGES.map((page) => cacheOfflinePage(page)));
}

async function cacheOfflinePage(page) {
  const cache = await caches.open(OFFLINE_CACHE);
  const response = await fetch(page, {
    credentials: "same-origin",
    cache: "reload",
  });

  if (!response.ok) return;

  const html = await response.clone().text();
  await cache.put(page, response);

  const assets = collectAssets(html);
  await Promise.allSettled(assets.map((asset) => cacheAsset(cache, asset)));
}

function collectAssets(html) {
  const urls = new Set();

  for (const match of html.matchAll(ASSET_PATTERN)) {
    urls.add(match[1].replace(/&amp;/g, "&"));
    if (urls.size >= 80) break;
  }

  return Array.from(urls);
}

async function cacheAsset(cache, url) {
  const response = await fetch(url, { credentials: "same-origin" });

  if (response.ok) await cache.put(url, response);
}

async function cleanupCaches() {
  const names = await caches.keys();
  await Promise.all(
    names
      .filter((name) => name !== OFFLINE_CACHE)
      .map((name) => caches.delete(name)),
  );
}

function offlineFallback() {
  return new Response(FALLBACK_HTML, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

const FALLBACK_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Offline</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#fff;color:#1c1917;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.card{width:100%;max-width:340px;padding:28px 20px;border:1px solid #fecdd3;border-radius:20px;text-align:center;box-shadow:0 10px 30px rgba(244,63,94,.08)}
h1{margin:0 0 6px;font-size:20px}
h2{margin:0 0 16px;font-size:15px;font-weight:500;color:#78716c}
p{margin:0 0 20px;font-size:13px;line-height:1.7;color:#78716c}
a{display:inline-block;padding:10px 18px;border-radius:12px;background:#f43f5e;color:#fff;font-size:14px;font-weight:600;text-decoration:none}
</style>
</head>
<body>
<div class="card">
<h1>You’re offline</h1>
<h2>आप ऑफ़लाइन हैं</h2>
<p>Check your connection and try again.<br>अपना कनेक्शन जांचें और फिर से कोशिश करें।</p>
<a href="/">Home · होम</a>
</div>
</body>
</html>`;
