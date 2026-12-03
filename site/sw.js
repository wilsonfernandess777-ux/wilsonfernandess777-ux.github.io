/* MOVA · «service worker»: o programa de fundo que recebe os avisos (push) e os mostra no ecrã do telemóvel.
   Tem de estar na raiz do site. Não guarda nada em cache. v3 */
var STATIC = 'mova-static-v1';
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(self.caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('mova-static-') === 0 && k !== STATIC; }).map(function (k) { return self.caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

/* Menos pedidos à rede (mais leve em Android e em redes lentas). Só mexe em ficheiros do próprio site que não são páginas:
   - ficheiros com «impressão digital» no nome (/a/…, /c/…: o nome muda quando o conteúdo muda) ficam guardados para sempre;
   - imagens fixas (/brand, /art, /media, /icons) vêm do guardado e atualizam-se por trás.
   Páginas, dados (Supabase) e tudo o resto passam direto. */
self.addEventListener('fetch', function (e) {
  var r = e.request;
  if (r.method !== 'GET') { return; }
  var u = new URL(r.url), p = u.pathname;
  if (u.origin !== self.location.origin) { return; }
  var hashed = /^\/[ac]\/[A-Za-z0-9_-]+\.[0-9a-f]{10}\.[a-z.]+$/.test(p);
  var image = /^\/(brand|art|media|icons)\/[^?]+\.(webp|png|jpe?g|svg|ico)$/i.test(p);
  if (!hashed && !image) { return; }
  e.respondWith(self.caches.open(STATIC).then(function (cache) {
    return cache.match(r).then(function (hit) {
      var net = function () { return fetch(r).then(function (res) { if (res && res.ok && res.type === 'basic') { cache.put(r, res.clone()); } return res; }); };
      if (hit) { if (!hashed) { net().catch(function () { /* sem rede: fica o que já havia */ }); } return hit; }
      return net();
    });
  }));
});

self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  // O iPhone exige que cada push mostre um aviso; por isso mostra sempre, mesmo sem texto.
  e.waitUntil(self.registration.showNotification(d.title || 'MOVA', {
    body: d.body || '',
    icon: d.icon || '/icons/icon-192.png',
    badge: '/icons/badge-96.png',   // ícone pequeno da barra de estado do Android: só a silhueta do logo (branco sobre transparente)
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
