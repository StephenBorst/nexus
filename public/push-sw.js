// Phone alerts only. This worker shows pushes and opens the app when one is tapped. Nothing else.
//
// ⚠️ It must never get a fetch handler or touch the Cache API. The app's old service worker cached
// pages and crashed wallet in-app browsers after deploys (see sw.js). This one is registered with
// scope "/push/", a path with no pages, so it controls no page at all; push events reach it anyway.
// It is only registered when someone switches alerts on (app/lib/pushAlerts.ts).

self.addEventListener('install', () => { self.skipWaiting(); });

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'Nexus';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/push-badge.png',
    tag: data.tag || undefined,
    data: { url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/' },
  }));
});

// On Android a plain Chrome tab of the site is a window too, and focusing it would open the alert in Chrome
// instead of the app. The worker can't see how a window is displayed, so it asks the page (app/lib/pushTaps.ts).
// No answer in time (old page, frozen tab) counts as "not the app".
function isAppWindow(win) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const done = (app) => { clearTimeout(timer); channel.port1.close(); resolve(app); };
    const timer = setTimeout(() => done(false), 400);
    channel.port1.onmessage = (e) => done(!!(e.data && e.data.app));
    try { win.postMessage({ type: 'nexus-who' }, [channel.port2]); } catch (e) { done(false); }
  });
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const android = /Android/i.test((self.navigator && self.navigator.userAgent) || '');
    const ours = wins.filter((w) => new URL(w.url).origin === self.location.origin && 'focus' in w);
    // Asked all at once: the tap only allows opening a window for a few seconds.
    const isApp = android ? await Promise.all(ours.map(isAppWindow)) : ours.map(() => true);
    for (const [i, w] of ours.entries()) {
      if (isApp[i]) {
        // This worker controls no page, so it can't navigate one; the page routes itself on this
        // message (listenForPushTaps in app/lib/pushAlerts.ts).
        try { w.postMessage({ type: 'nexus-open', url }); } catch (e) { /* ignore */ }
        return w.focus();
      }
    }
    return self.clients.openWindow(url);
  })());
});
