/* MOVA · «service worker»: o programa de fundo que recebe os avisos (push) e os mostra no ecrã do telemóvel.
   Tem de estar na raiz do site. Não guarda nada em cache. v1 */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  // O iPhone exige que cada push mostre um aviso; por isso mostra sempre, mesmo sem texto.
  e.waitUntil(self.registration.showNotification(d.title || 'MOVA', {
    body: d.body || '',
    icon: d.icon || '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: d.tag || undefined,
    data: { url: d.url || '/' }
  }));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    var w = list[0];
    if (w && 'focus' in w) {
      return w.focus().then(function (c) { return (c || w).navigate(url); }).catch(function () { return self.clients.openWindow(url); });
    }
    return self.clients.openWindow(url);
  }));
});
