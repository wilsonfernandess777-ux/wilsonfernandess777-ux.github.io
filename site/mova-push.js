/* MOVA · Notificações no telemóvel (push) — lado do cliente.
   - Só carrega o OneSignal (de cdn.onesignal.com) quando o cliente quer ativar ou já tem as notificações ativas.
   - Liga o telemóvel à conta do cliente (external_id = id da conta), é assim que o painel sabe a quem enviar.
   - Pede a permissão só quando o cliente toca em «Ativar» (o navegador exige um toque e o iPhone só deixa a partir da app
     adicionada ao Ecrã principal). O cartão bonito que antecede o pedido está em mova-ask.js.
   - O identificador da app (APP_ID) é público. A chave de envio do OneSignal nunca está aqui: fica no Supabase.
   window.MovaPush: status() → 'on' | 'off' | 'blocked' | 'ios-install' | 'no';  enable();  warm();  sync();  logout(). */
(function () {
  'use strict';
  var APP_ID = '2b7bb45e-f5f6-4f62-a7c0-897cd90d036d';
  var SDK_URL = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
  var loading = null;
  var lastError = '';

  function standalone() {
    try { return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true; } catch (e) { return false; }
  }
  function isIOS() {
    var ua = window.navigator.userAgent || '';
    return /iPhone|iPad|iPod/i.test(ua) || (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  }
  function supported() { return 'serviceWorker' in window.navigator && 'Notification' in window && 'PushManager' in window; }
  function permission() { try { return 'Notification' in window ? window.Notification.permission : 'denied'; } catch (e) { return 'denied'; } }
  function uid() {
    var s = window.MovaCustomer && window.MovaCustomer.session && window.MovaCustomer.session();
    return (s && s.user && s.user.id) || '';
  }
  function status() {
    if (!supported()) { return isIOS() && !standalone() ? 'ios-install' : 'no'; }
    var p = permission();
    return p === 'granted' ? 'on' : (p === 'denied' ? 'blocked' : 'off');
  }

  /* Explica em português porque é que o OneSignal não arrancou (para o dono perceber o que corrigir). */
  function explain(e) {
    var m = String((e && e.message) || e || '');
    if (/can only be used on|origin|domain/i.test(m)) { return 'o endereço deste site não está autorizado no OneSignal (Site URL); depois de corrigir, fecha a app e abre-a de novo'; }
    if (m === 'sdk') { return 'sem ligação ao serviço de notificações, tenta outra vez'; }
    if (m === 'timeout') { return 'o telemóvel demorou a responder, tenta outra vez'; }
    return 'erro técnico: ' + m.slice(0, 80);
  }

  /* Carrega e inicia o OneSignal uma só vez por página. Quem pedir depois recebe a mesma promessa (ou o mesmo erro, até recarregar).
     Só uma falha de rede ao descarregar o SDK deixa tentar de novo. O tempo limite está em quem chama (enable/relink). */
  function load() {
    if (loading) { return loading; }
    loading = new Promise(function (resolve, reject) {
      window.OneSignalDeferred = window.OneSignalDeferred || [];
      window.OneSignalDeferred.push(function (OneSignal) {
        Promise.resolve(OneSignal.init({
          appId: APP_ID,
          serviceWorkerPath: 'OneSignalSDKWorker.js',
          serviceWorkerParam: { scope: '/' },
          notifyButton: { enable: false },
          allowLocalhostAsSecureOrigin: true
        })).then(function () { resolve(OneSignal); }, function (e) {
          if (/already initialized/i.test(String((e && e.message) || e))) { resolve(OneSignal); } else { reject(e); }
        });
      });
      var s = document.createElement('script');
      s.src = SDK_URL; s.defer = true;
      s.onerror = function () {
        if (s.parentNode) { s.parentNode.removeChild(s); }
        window.OneSignalDeferred = [];   // a tentativa seguinte volta a pôr o seu pedido
        loading = null;
        reject(new Error('sdk'));
      };
      document.head.appendChild(s);
    });
    return loading;
  }
  /* Prepara o OneSignal em segundo plano, para o toque em «Ativar» ser imediato. */
  function warm() { if (supported() && status() !== 'blocked') { load().catch(function () { /* sem rede: tenta no toque */ }); } }

  /* Liga o telemóvel à conta (quando as notificações já estão permitidas). */
  function sync() {
    var u = uid();
    if (status() !== 'on' || !u) { return Promise.resolve(); }
    return load().then(function (OS) {
      return Promise.resolve(OS.login(u)).then(function () {
        var sub = OS.User && OS.User.PushSubscription;
        if (sub && sub.optedIn === false) { return sub.optIn(); }
      });
    }).catch(function () { /* sem rede: volta a tentar na próxima página */ });
  }

  /* Nunca deixa o botão preso: se o telemóvel não responder a tempo, desiste com um aviso. */
  function withTimeout(p, ms) {
    return new Promise(function (resolve, reject) {
      var t = window.setTimeout(function () { reject(new Error('timeout')); }, ms);
      p.then(function (v) { window.clearTimeout(t); resolve(v); }, function (e) { window.clearTimeout(t); reject(e); });
    });
  }

  /* Pedido nativo de permissão (aceita as duas formas do navegador: promessa ou função de retorno). */
  function nativeAsk() {
    return new Promise(function (resolve) {
      try {
        var r = window.Notification.requestPermission(resolve);
        if (r && r.then) { r.then(resolve, resolve); }
      } catch (e) { resolve(permission()); }
    });
  }

  /* Toque em «Ativar»: pede a permissão e liga o telemóvel à conta. Responde com o estado final. */
  function enable() {
    var st = status();
    lastError = '';
    if (st === 'no' || st === 'ios-install' || st === 'blocked') { return Promise.resolve(st); }
    // O pedido do navegador sai logo no toque, sempre (o iPhone ignora pedidos feitos depois de esperar por outra coisa,
    // e o pedido do próprio OneSignal pode ficar pendurado). O OneSignal só entra depois, para ligar o telemóvel à conta.
    var chain = nativeAsk().then(function () {
      if (permission() === 'denied') { return; }
      return load().then(function (OS) {
        var ask = permission() === 'granted' ? null : OS.Notifications.requestPermission();
        return Promise.resolve(ask).then(function () {
          if (permission() !== 'granted') { return; }
          var u = uid();
          return Promise.resolve(u ? OS.login(u) : null).then(function () { return OS.User.PushSubscription.optIn(); });
        });
      });
    });
    return withTimeout(chain, 45000).then(status, function (e) {
      lastError = explain(e);
      try { window.console.warn('MovaPush: não foi possível ativar', e); } catch (x) { /* sem consola */ }
      return status();
    });
  }

  /* Volta a ligar este telemóvel à conta: serve quando a permissão já estava dada mas a ligação ao OneSignal tinha falhado.
     Responde true se ficou ligado; se falhar, error() diz porquê. */
  function relink() {
    lastError = '';
    var u = uid();
    if (status() !== 'on' || !u) { return Promise.resolve(false); }
    return withTimeout(load().then(function (OS) {
      return Promise.resolve(OS.login(u)).then(function () {
        var sub = OS.User && OS.User.PushSubscription;
        if (sub && sub.optedIn === false) { return sub.optIn(); }
      });
    }), 30000).then(function () { return true; }, function (e) { lastError = explain(e); return false; });
  }

  /* Ao terminar sessão: este telemóvel deixa de receber os avisos desta conta. */
  function logout() {
    if (!loading || status() !== 'on') { return Promise.resolve(); }
    return loading.then(function (OS) { return OS.logout(); }).catch(function () { /* o importante é sair */ });
  }

  window.MovaPush = { status: status, error: function () { return lastError; }, relink: relink, enable: enable, warm: warm, sync: sync, logout: logout };

  function boot() {
    if (status() === 'on' && uid()) { window.setTimeout(sync, 2500); }
  }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', boot); } else { boot(); }
})();
