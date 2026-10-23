/*
 * Callback's service worker.
 *
 * Two jobs: receive push notifications (and make the app installable, which is
 * the only way iOS allows web push at all), and keep the shell loading on a bad
 * connection. It never touches API or Supabase requests: those are cross-origin
 * and always go to the network, because a stale board is worse than none.
 */
const VERSION = 'callback-v1';
const SHELL = '/';

self.addEventListener('install', () => {
  // A new worker takes over rather than waiting for every tab to close.
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;   // the API and Supabase: never cached

  // Navigations: network first, so a deploy shows up at once; the cached
  // shell is only for when the network is gone.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        const cache = await caches.open(VERSION);
        cache.put(SHELL, fresh.clone());
        return fresh;
      } catch {
        const cached = await (await caches.open(VERSION)).match(SHELL);
        return cached ?? Response.error();
      }
    })());
    return;
  }

  // Production build assets carry a content hash, so a cache hit is always the
  // right file. (The dev server serves nothing under /assets/, so this is inert
  // in development and never serves yesterday's code.)
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const hit = await cache.match(request);
      if (hit) return hit;
      const fresh = await fetch(request);
      if (fresh.ok) cache.put(request, fresh.clone());
      return fresh;
    })());
  }
});

/* --------------------------------------------------------------------------
 * Push: sent by backend/scripts/send-notifications.js.
 * -------------------------------------------------------------------------- */
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : undefined };
  }

  event.waitUntil(
    self.registration.showNotification(data.title ?? 'Callback', {
      body: data.body ?? 'You have an update on your job search.',
      icon: '/icon-192.png',
      // Android paints a badge's alpha channel as a flat white shape, so this
      // is a transparent cut-out, not the (opaque, square) app icon.
      badge: '/badge-96.png',
      // Same tag replaces rather than stacks.
      tag: data.tag ?? 'callback',
      data: { url: data.url ?? '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url ?? '/', self.location.origin);

  event.waitUntil((async () => {
    // Reuse an open window, and take it to the page the notification is about.
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = open.find((c) => new URL(c.url).origin === self.location.origin);
    if (existing) {
      await existing.focus();
      if ('navigate' in existing && target.origin === self.location.origin) {
        await existing.navigate(target.href).catch(() => {});
      }
      return;
    }
    await self.clients.openWindow(target.href);
  })());
});
