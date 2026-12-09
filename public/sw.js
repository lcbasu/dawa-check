// Dawa Check service worker: shows medicine alerts. It caches nothing.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let d = {}
  try { d = event.data ? event.data.json() : {} } catch { d = { title: 'Dawa Check', body: event.data && event.data.text() } }
  event.waitUntil(
    self.registration.showNotification(d.title || 'Dawa Check', {
      body: d.body || '',
      tag: d.tag || 'dawa',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: d.url || '/#cabinet' },
      requireInteraction: true,
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL((event.notification.data && event.notification.data.url) || '/#cabinet', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) if (w.url.startsWith(self.location.origin)) { w.navigate(url); return w.focus() }
      return self.clients.openWindow(url)
    }),
  )
})
