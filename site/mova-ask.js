/* MOVA · Pedidos de autorização (notificações e localização) e GPS do cliente.
   - Cartão bonito antes do pedido do telemóvel: o navegador só mostra a sua caixa de permissão depois de o cliente tocar em «Permitir».
   - Ordem no ecrã Início (só com conta): 1.º notificações, 2.º localização. Nunca dois cartões ao mesmo tempo.
     «Agora não» não volta a perguntar durante 14 dias; se o cliente bloqueou no telemóvel, deixamos de perguntar.
   - A localização serve só para a entrega: guardamos UMA coordenada na conta (sem seguimento contínuo).
     O administrador vê-a na ficha do cliente. O cliente muda-a ou remove-a em Perfil > Onde entregamos.
   window.MovaGeo: supported() · permission() → 'granted'|'prompt'|'denied'|'unsupported' · locate() · save(pos) · clear() · mapUrl(lat,lng) · say(msg).
   Atributo data-queue="1" no <script> liga os cartões (só no ecrã Início). */
(function () {
  'use strict';
  var PUSH_DISMISS = 'mova.push.dismissed', GEO_DISMISS = 'mova.geo.dismissed', INSTALL_DISMISS = 'mova.install.dismissed';
  var DISMISS_MS = 14 * 24 * 3600 * 1000;
  var scriptEl = document.currentScript;
  var wantsQueue = !!(scriptEl && scriptEl.getAttribute('data-queue'));

  function store(op, k, v) {
    try { if (op === 'set') { window.localStorage.setItem(k, v); return null; } return window.localStorage.getItem(k); } catch (e) { return null; }
  }
  function uid() {
    var s = window.MovaCustomer && window.MovaCustomer.session && window.MovaCustomer.session();
    return (s && s.user && s.user.id) || '';
  }
  function recentlyDismissed(key) {
    var last = parseInt(store('get', key) || '0', 10);
    return !!(last && Date.now() - last < DISMISS_MS);
  }

  /* ------------------------------------------------------------------ GPS */
  function supported() { return !!(window.navigator && window.navigator.geolocation); }
  function permission() {
    return new Promise(function (resolve) {
      if (!supported()) { resolve('unsupported'); return; }
      try {
        if (window.navigator.permissions && window.navigator.permissions.query) {
          window.navigator.permissions.query({ name: 'geolocation' }).then(function (s) { resolve(s.state); }, function () { resolve('prompt'); });
          return;
        }
      } catch (e) { /* sem a API de permissões: tratamos como «por perguntar» */ }
      resolve('prompt');
    });
  }
  /* Pede a posição ao telemóvel (é aqui que aparece a caixa do navegador). */
  function locate() {
    return new Promise(function (resolve) {
      if (!supported()) { resolve({ error: 'unsupported' }); return; }
      window.navigator.geolocation.getCurrentPosition(function (p) {
        var lat = Number(p.coords.latitude), lng = Number(p.coords.longitude);
        if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) { resolve({ error: 'unavailable' }); return; }
        resolve({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), accuracy: Math.max(0, Math.min(100000, Math.round(p.coords.accuracy || 0))) });
      }, function (e) {
        resolve({ error: e && e.code === 1 ? 'denied' : (e && e.code === 3 ? 'timeout' : 'unavailable') });
      }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    });
  }
  function patchMe(body) {
    var u = uid(), G = window.MovaCustomer;
    if (!u || !G) { return Promise.resolve({ ok: false }); }
    return G.api('PATCH', '/rest/v1/customers?id=eq.' + encodeURIComponent(u), { body: body, prefer: 'return=minimal' });
  }
  function save(pos) {
    return patchMe({ delivery_lat: pos.lat, delivery_lng: pos.lng, delivery_accuracy_m: pos.accuracy }).then(function (r) {
      if (r.ok && window.MOVA && window.MOVA.user) { window.MOVA.user.lat = pos.lat; window.MOVA.user.lng = pos.lng; window.MOVA.user.accuracy = pos.accuracy; }
      return r;
    });
  }
  function clear() {
    return patchMe({ delivery_lat: null, delivery_lng: null, delivery_accuracy_m: null }).then(function (r) {
      if (r.ok && window.MOVA && window.MOVA.user) { window.MOVA.user.lat = null; window.MOVA.user.lng = null; window.MOVA.user.accuracy = null; }
      return r;
    });
  }
  function mapUrl(lat, lng) { return 'https://www.openstreetmap.org/?mlat=' + lat + '&mlon=' + lng + '#map=17/' + lat + '/' + lng; }

  /* ------------------------------------------------------------------ interface */
  function say(msg) {
    var t = document.getElementById('mv-ask-toast');
    if (t) { t.remove(); }
    t = document.createElement('div'); t.id = 'mv-ask-toast'; t.className = 'mv-ask-toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t);
    window.setTimeout(function () { if (t.parentNode) { t.remove(); } }, 3600);
  }
  var ICON = {
    bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15L6 16.5Z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.400-6.500 11-6.500 11Z"/><circle cx="12" cy="10" r="2.400"/>'
  };
  /* Cartão por cima da barra de baixo. Devolve uma promessa que termina quando o cartão fecha. */
  function card(o) {
    return new Promise(function (resolve) {
      var d = document.createElement('div');
      d.id = o.id; d.className = 'mv-ask'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', o.label);
      d.innerHTML = '<div class="ico" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICON[o.icon] + '</svg></div>' +
        '<div class="tx"><strong></strong><span></span></div>' +
        '<div class="bt"><button type="button" class="n">Agora não</button><button type="button" class="y"></button></div>';
      d.querySelector('strong').textContent = o.title;
      d.querySelector('.tx span').textContent = o.text;
      d.querySelector('.y').textContent = o.yes;
      document.body.appendChild(d);
      function close() { if (d.parentNode) { d.remove(); } resolve(); }
      d.querySelector('.n').onclick = function () { store('set', o.dismissKey, String(Date.now())); close(); };
      d.querySelector('.y').onclick = function () {
        var b = this; b.disabled = true; b.textContent = 'A pedir…';
        Promise.resolve(o.accept()).then(close, close);
      };
    });
  }

  function pushCard() {
    var P = window.MovaPush;
    if (!P || P.status() !== 'off' || recentlyDismissed(PUSH_DISMISS)) { return Promise.resolve(); }
    P.warm();
    return card({
      id: 'mv-push', icon: 'bell', label: 'Permitir notificações', dismissKey: PUSH_DISMISS, yes: 'Permitir',
      title: 'Não percas as ofertas', text: 'Permite as notificações e avisamos-te das novidades e ofertas da MOVA.',
      accept: function () {
        return P.enable().then(function (st) {
          if (P.error && P.error()) { say('Não foi possível ligar as notificações: ' + P.error() + '.'); }
          else if (st === 'on') { say('Notificações ativadas.'); if (window.MovaSound) { window.MovaSound.play('success'); } }
          else if (st === 'blocked') { store('set', PUSH_DISMISS, String(Date.now())); }
        });
      }
    });
  }
  /* iPhone no Safari normal: a Apple só deixa receber avisos a uma app adicionada ao Ecrã principal. Explicamos como. */
  function installCard() {
    var P = window.MovaPush;
    if (!P || P.status() !== 'ios-install' || recentlyDismissed(INSTALL_DISMISS)) { return Promise.resolve(); }
    return card({
      id: 'mv-install', icon: 'bell', label: 'Instalar a MOVA no iPhone', dismissKey: INSTALL_DISMISS, yes: 'Percebi',
      title: 'Instala a MOVA para receber avisos',
      text: 'No iPhone, os avisos só funcionam com a MOVA no Ecrã principal: toca em Partilhar (o quadrado com a seta), escolhe «Adicionar ao Ecrã principal» e abre a MOVA pelo novo ícone.',
      accept: function () { store('set', INSTALL_DISMISS, String(Date.now())); return Promise.resolve(); }
    });
  }
  function geoCard() {
    return permission().then(function (st) {
      if (st !== 'prompt' || recentlyDismissed(GEO_DISMISS)) { return st === 'granted' ? silentSave() : undefined; }
      return hasSavedLocation().then(function (has) {
        if (has) { return; }
        return card({
          id: 'mv-geo', icon: 'pin', label: 'Permitir a localização', dismissKey: GEO_DISMISS, yes: 'Permitir',
          title: 'Onde entregamos', text: 'Permite a tua localização para entregarmos no sítio certo. Só a usamos na entrega, nunca para te seguir.',
          accept: function () {
            return locate().then(function (pos) {
              if (pos.error === 'denied') { store('set', GEO_DISMISS, String(Date.now())); say('Localização bloqueada. Podes indicar o sítio em Perfil > Onde entregamos.'); return; }
              if (pos.error) { say('Não conseguimos obter a localização agora. Tenta em Perfil > Onde entregamos.'); return; }
              return save(pos).then(function (r) {
                if (r.ok) { say('Localização guardada. Podes mudá-la em Perfil > Onde entregamos.'); if (window.MovaSound) { window.MovaSound.play('success'); } }
                else { say('Não foi possível guardar a localização. Tenta em Perfil > Onde entregamos.'); }
              });
            });
          }
        });
      });
    });
  }
  function hasSavedLocation() {
    var G = window.MovaCustomer, u = uid();
    if (!G || !u) { return Promise.resolve(true); }
    return G.api('GET', '/rest/v1/customers?select=delivery_lat&id=eq.' + encodeURIComponent(u)).then(function (r) {
      return !!(r.ok && r.data && r.data[0] && r.data[0].delivery_lat != null) || !r.ok;   // se não deu para ver, não incomoda
    });
  }
  /* O telemóvel já tinha dado permissão e a conta ainda não tem localização: guarda sem perguntar de novo. */
  function silentSave() {
    return hasSavedLocation().then(function (has) {
      if (has) { return; }
      return locate().then(function (pos) { if (!pos.error) { return save(pos); } });
    });
  }

  window.MovaGeo = { supported: supported, permission: permission, locate: locate, save: save, clear: clear, mapUrl: mapUrl, say: say };

  function boot() {
    if (!wantsQueue || !uid()) { return; }
    window.setTimeout(function () {
      if (document.hidden) { return; }
      pushCard().then(installCard).then(function () { return new Promise(function (r) { window.setTimeout(r, 1200); }); }).then(geoCard).catch(function () { /* nunca estraga o ecrã */ });
    }, 4000);
  }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', boot); } else { boot(); }
})();
