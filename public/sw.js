/* eslint-disable no-restricted-globals */
/**
 * Altivance service worker.
 * ============================================================================
 * Scope: the whole origin. Registered by `ServiceWorkerRegistrar`, and ONLY in
 * production — see the long note in that file for why registering this on
 * localhost is actively harmful on this machine.
 *
 * WHAT IT IS FOR
 * Offline and flaky-network resilience, which on Nigerian mobile data is the
 * common case rather than the edge case. A reader who opens an article on the
 * bus and loses signal mid-scroll keeps the page; a reader who taps the
 * installed icon with no connection gets the offline screen rather than the
 * browser's dinosaur.
 *
 * WHAT IT IS DELIBERATELY NOT FOR
 * Caching anything that is personal, transactional or authenticated. See
 * `NEVER_CACHE` — payments, the admin area, the affiliate dashboard and every
 * API route are passed straight through to the network. A cached payment
 * confirmation or a cached admin page served to the next person on a shared
 * phone is a far worse outcome than a slow page.
 *
 * STRATEGY, BY REQUEST TYPE
 *   navigations          network-first with a timeout, then cache, then /offline
 *   /_next/static/*      cache-first (content-hashed: the URL changes on change)
 *   images, fonts, icons cache-first with a background refresh
 *   everything else      network-first, cache as backup
 *
 * CACHE NAMING: every cache this file opens is prefixed `altivance-`, and
 * `activate` deletes only caches carrying that prefix. Other localhost
 * projects' caches are left alone — they are not ours to delete — but see the
 * registrar, which warns about them in development.
 */

/**
 * Bump on every meaningful change to this file.
 *
 * The version is part of the cache name, so a bump is what retires the old
 * caches in `activate`. Forgetting to bump means returning visitors keep being
 * served the previous strategy's entries indefinitely.
 */
const VERSION = "v1";

const SHELL_CACHE = `altivance-shell-${VERSION}`;
const ASSET_CACHE = `altivance-assets-${VERSION}`;
const PAGE_CACHE = `altivance-pages-${VERSION}`;

const OFFLINE_URL = "/offline";

/**
 * Precached at install.
 *
 * Kept to the irreducible minimum: the offline fallback and the icons it and
 * the app window need. Precaching marketing pages would mean every visitor
 * downloads pages they may never open, and they would then be served stale
 * until the next version bump.
 */
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png", "/icons/icon-512.png", "/logo.png"];

/**
 * Paths this worker must never touch.
 *
 * `/api/` covers the payment, affiliate, booking and newsletter endpoints.
 * `/r/` is the affiliate referral landing, which MUST hit the network so the
 * click is attributed — a cached response would silently stop crediting
 * affiliates, and nothing would surface it.
 *
 * `/api/media/` is the ONE exception, handled before this list is consulted:
 * it serves blog cover images, which are public, immutable and exactly the
 * kind of thing this worker exists to keep. See `CACHEABLE_API`.
 */
const NEVER_CACHE = [
  /^\/api\//,
  /^\/admin(\/|$)/,
  /^\/affiliate(\/|$)/,
  /^\/pay(\/|$)/,
  /^\/r\//,
];

/**
 * Uploaded blog thumbnails. Under `/api/` by routing accident, not by nature.
 *
 * Each URL contains a uuid and its bytes never change — replacing a post's
 * cover inserts a new row with a new id — so this is as safe to cache hard as
 * a content-hashed build asset.
 */
const CACHEABLE_API = /^\/api\/media\/[0-9a-f-]{36}$/i;

/** Network-first timeout for navigations, in ms. */
const NAVIGATION_TIMEOUT = 4000;

function isNeverCached(pathname) {
  return NEVER_CACHE.some((pattern) => pattern.test(pathname));
}

/** Only opaque-free, successful, basic responses are worth storing. */
function isCacheable(response) {
  return Boolean(
    response &&
      response.status === 200 &&
      response.type === "basic" &&
      !(response.headers.get("Cache-Control") || "").includes("no-store")
  );
}

/* ── Install ──────────────────────────────────────────────────────────────── */

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // `addAll` is atomic — one 404 fails the whole install and leaves the
      // old worker in place. Precache individually so a single missing asset
      // cannot block an update from shipping.
      await Promise.all(
        PRECACHE.map((url) =>
          cache.add(new Request(url, { cache: "reload" })).catch(() => {})
        )
      );
      // Take over as soon as possible. Paired with `clients.claim()` below and
      // with the registrar's reload-on-controllerchange, this is what stops a
      // fixed worker from sitting in "waiting" until every tab is closed.
      await self.skipWaiting();
    })()
  );
});

/* ── Activate ─────────────────────────────────────────────────────────────── */

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(
            (key) =>
              key.startsWith("altivance-") &&
              key !== SHELL_CACHE &&
              key !== ASSET_CACHE &&
              key !== PAGE_CACHE
          )
          .map((key) => caches.delete(key))
      );

      // Navigation preload lets the browser start the network request for a
      // navigation in parallel with booting this worker, which removes the
      // worker's start-up latency from the critical path entirely.
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable().catch(() => {});
      }

      await self.clients.claim();
    })()
  );
});

/* ── Strategies ───────────────────────────────────────────────────────────── */

/** Cache-first, with a silent background refresh. For immutable-ish assets. */
async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  if (cached) {
    // Revalidate out of band. The reader is never blocked on it, and a failure
    // is irrelevant because they already have a usable response.
    void fetch(request)
      .then((response) => {
        if (isCacheable(response)) void cache.put(request, response.clone());
      })
      .catch(() => {});
    return cached;
  }

  const response = await fetch(request);
  if (isCacheable(response)) void cache.put(request, response.clone());
  return response;
}

/** Network-first with a cache backup. For same-origin data-ish GETs. */
async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);

  try {
    const response = await fetch(request);
    if (isCacheable(response)) void cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw error;
  }
}

/**
 * Navigations: fresh if the network answers quickly, cached if it does not.
 *
 * The timeout is the point of this. Plain network-first on a stalled
 * connection leaves the reader on a blank screen for however long the radio
 * takes to give up — which on a weak mobile signal can be thirty seconds or
 * more. Four seconds, then serve what we have.
 */
async function handleNavigation(event) {
  const cache = await caches.open(PAGE_CACHE);

  try {
    const preloaded = await event.preloadResponse;
    if (preloaded) {
      if (isCacheable(preloaded)) void cache.put(event.request, preloaded.clone());
      return preloaded;
    }

    const response = await Promise.race([
      fetch(event.request),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("navigation timeout")), NAVIGATION_TIMEOUT)
      ),
    ]);

    if (isCacheable(response)) void cache.put(event.request, response.clone());
    return response;
  } catch {
    const cached = await cache.match(event.request);
    if (cached) return cached;

    const offline = await caches.match(OFFLINE_URL);
    if (offline) return offline;

    return new Response("You are offline.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

/* ── Fetch ────────────────────────────────────────────────────────────────── */

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Only GET. A cached POST is meaningless, and intercepting one risks
  // replaying a booking or a payment.
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Same-origin only. Cross-origin responses are opaque, so caching them
  // stores an unreadable blob of unknown size against our quota.
  if (url.origin !== self.location.origin) return;

  /* ── Immutable assets, checked FIRST ──────────────────────────────────
     All three of these carry a query string or sit under /api/, so they must
     be matched before the two general exclusions below or they would be
     dropped — and dropping them is not a small loss. Every blog cover on the
     site is served through /_next/image, so excluding query strings wholesale
     would mean the offline cache held the articles and none of their
     pictures.

     Each is safe to cache hard because its URL fully determines its bytes:
       /_next/static/  content-hashed filename
       /_next/image    source path + width + quality, all in the query
       /api/media/     a uuid naming a row that is never updated in place */
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/_next/image") ||
    CACHEABLE_API.test(url.pathname)
  ) {
    event.respondWith(cacheFirst(request, ASSET_CACHE));
    return;
  }

  if (isNeverCached(url.pathname)) return;

  // A request carrying a query string is usually a filtered or personalised
  // view. The blog index with `?q=` is the obvious one: caching it would serve
  // the next reader somebody else's search results.
  if (url.search && request.mode !== "navigate") return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(event));
    return;
  }

  if (
    url.pathname.startsWith("/images/") ||
    url.pathname.startsWith("/icons/") ||
    request.destination === "image" ||
    request.destination === "font"
  ) {
    event.respondWith(cacheFirst(request, ASSET_CACHE));
    return;
  }

  event.respondWith(networkFirst(request, PAGE_CACHE));
});

/* ── Messages ─────────────────────────────────────────────────────────────── */

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") void self.skipWaiting();

  // Lets the page clear everything this worker owns without the reader having
  // to open developer tools — used by the registrar in development.
  if (event.data === "CLEAR_CACHES") {
    event.waitUntil(
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys.filter((key) => key.startsWith("altivance-")).map((key) => caches.delete(key))
          )
        )
    );
  }
});
