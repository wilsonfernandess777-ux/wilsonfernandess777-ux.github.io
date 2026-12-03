/* Antigo «worker» do OneSignal. A MOVA já não usa o OneSignal (o push é próprio, ver sw.js).
   Este ficheiro só existe para que os telemóveis que ainda o têm instalado o apaguem sozinhos. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.registration.unregister()); });
