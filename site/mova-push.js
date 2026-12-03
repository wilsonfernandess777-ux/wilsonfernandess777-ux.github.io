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
  var SAFARI_WEB_ID = 'web.onesignal.auto.4a2f472e-2de1-469e-8f55-0b3384f6ae6c';   // público, vem do painel do OneSignal
  var SDK_URL ='https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
  var loading = null;
  var lastError = '';
  var trace = [];   // últimos passos feitos (para saber onde parou, se algo falhar)
  function mark(t) { trace.push(t); if (trace.length > 14) { trace.shift(); } }
  var sdkLog = [];   // últimas linhas que o próprio OneSignal escreveu
  var allLog = [];   // histórico maior (painel «Detalhes técnicos») com os pedidos de rede ao OneSignal
  var pending = {};  // pedidos ao OneSignal que ainda não responderam
  var seq = 0;
  function put(t) { allLog.push(t); if (allLog.length > 40) { allLog.shift(); } }
  function hookNet() {
    var f = window.fetch;
    if (typeof f !== 'function' || hookNet.done) { return; }
    hookNet.done = true;
    window.fetch = function (input, init) {
      var u = '';
      try { u = typeof input === 'string' ? input : String((input && input.url) || ''); } catch (e) { u = ''; }
      if (!/onesignal\.com/i.test(u)) { return f.apply(this, arguments); }
      var id = ++seq, t0 = Date.now();
      var m = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      var label = m + ' ' + u.replace(/^https?:\/\//, '').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '…').slice(0, 70);
      pending[id] = { label: label, t0: t0 };
      return f.apply(this, arguments).then(function (r) {
        delete pending[id]; put('rede: ' + label + ' → ' + r.status + ' (' + (Date.now() - t0) + ' ms)'); return r;
      }, function (e) {
        delete pending[id]; put('rede: ' + label + ' → FALHOU: ' + String((e && e.message) || e).slice(0, 50)); throw e;
      });
    };
  }
  /* Linhas para o painel «Detalhes técnicos». */
  function details() {
    var out = allLog.slice(), now = Date.now();
    Object.keys(pending).forEach(function (k) { out.push('rede: ' + pending[k].label + ' → SEM RESPOSTA há ' + Math.round((now - pending[k].t0) / 1000) + ' s'); });
    return out.slice(-30);
  }
  function hookLogs() {
    if (hookLogs.done) { return; }
    hookLogs.done = true;
    hookNet();
    ['log', 'info', 'debug', 'warn', 'error'].forEach(function (k) {
      var orig = window.console && window.console[k];
      if (typeof orig !== 'function') { return; }
      window.console[k] = function () {
        try {
          var t = Array.prototype.slice.call(arguments).map(function (x) { return typeof x === 'string' ? x : ((x && x.message) || ''); }).join(' ');
          if (/onesignal/i.test(t)) { var one = t.replace(/\s+/g, ' ').slice(0, 110); sdkLog.push(one.slice(0, 90)); if (sdkLog.length > 8) { sdkLog.shift(); } put('sdk: ' + one); }
        } catch (e) { /* não atrapalha */ }
        return orig.apply(this, arguments);
      };
    });
  }
  function limit() { return Number(window.__MOVA_PUSH_TIMEOUT) || 45000; }
  /* Estado do «worker» (o programa de fundo que recebe os avisos), para diagnóstico. */
  function workerInfo() {
    try {
      return window.navigator.serviceWorker.getRegistrations().then(function (list) {
        if (!list.length) { return 'worker: nenhum'; }
        return 'worker: ' + list.map(function (r) { return (r.active ? 'ativo' : (r.installing ? 'a instalar' : (r.waiting ? 'à espera' : '?'))) + ' ' + String(r.scope).replace(/^https?:\/\/[^/]+/, ''); }).join(', ');
      }, function () { return 'worker: erro'; });
    } catch (e) { return Promise.resolve('worker: n/d'); }
  }
  /* Texto do erro + onde parou (só quando algo falha). */
  function failText(e) {
    return workerInfo().then(function (w) { return explain(e) + ' [parou em: ' + (trace[trace.length - 1] || 'início') + ' | ' + w + (sdkLog.length ? ' | OneSignal disse: ' + sdkLog.slice(-3).join(' › ') : '') + ']'; });
  }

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
      mark('a descarregar o OneSignal');
      window.OneSignalDeferred = window.OneSignalDeferred || [];
      hookLogs();
      window.OneSignalDeferred.push(function (OneSignal) {
        mark('a iniciar o OneSignal');
        try { OneSignal.Debug.setLogLevel('trace'); } catch (e) { /* versão sem registo */ }
        Promise.resolve(OneSignal.init({
          // Igual ao código oficial que o OneSignal gera para esta app (worker e âmbito por defeito: OneSignalSDKWorker.js na raiz).
          appId: APP_ID,
          safari_web_id: SAFARI_WEB_ID,
          notifyButton: { enable: false },
          allowLocalhostAsSecureOrigin: true
        })).then(function () { mark('OneSignal iniciado'); resolve(OneSignal); }, function (e) {
          if (/already initialized/i.test(String((e && e.message) || e))) { mark('OneSignal iniciado'); resolve(OneSignal); } else { mark('erro ao iniciar o OneSignal'); reject(e); }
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
    return load().then(connect).catch(function () { /* sem rede: volta a tentar na próxima página */ });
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
    mark('a pedir a permissão ao telemóvel');
    var chain = nativeAsk().then(function () {
      mark('permissão: ' + permission());
      if (permission() === 'denied') { return; }
      return load().then(function (OS) {
        var ask = permission() === 'granted' ? null : OS.Notifications.requestPermission();
        return Promise.resolve(ask).then(function () {
          if (permission() !== 'granted') { return; }
          return connect(OS);
        });
      });
    });
    return withTimeout(chain, limit()).then(status, function (e) {
      try { window.console.warn('MovaPush: não foi possível ativar', e); } catch (x) { /* sem consola */ }
      return failText(e).then(function (t) { lastError = t; return status(); });
    });
  }

  /* Cria a subscrição deste telemóvel e liga-a à conta (external_id). A subscrição vem primeiro: não depende da rede da conta. */
  function connect(OS) {
    var u = uid(), sub = OS.User && OS.User.PushSubscription;
    mark('a criar a subscrição');
    return Promise.resolve(sub && sub.optedIn === false ? sub.optIn() : null).then(function () {
      mark('subscrição criada');
      if (!u) { return; }
      mark('a ligar à conta');
      return Promise.resolve(OS.login(u)).then(function () { mark('ligado à conta'); });
    });
  }

  /* Volta a ligar este telemóvel à conta: serve quando a permissão já estava dada mas a ligação ao OneSignal tinha falhado.
     Responde true se ficou ligado; se falhar, error() diz porquê. */
  function relink() {
    lastError = '';
    var u = uid();
    if (status() !== 'on' || !u) { return Promise.resolve(false); }
    return withTimeout(load().then(connect), limit() - 15000 > 5000 ? limit() - 15000 : limit()).then(function () { return true; }, function (e) {
      return failText(e).then(function (t) { lastError = t; return false; });
    });
  }

  /* Repõe a ligação: apaga o «worker» e os dados guardados do OneSignal neste telemóvel e recarrega a página.
     Resolve o caso de um worker antigo preso que deixa o OneSignal sem resposta. */
  function reset() {
    var jobs = [];
    try { jobs.push(window.navigator.serviceWorker.getRegistrations().then(function (l) { return Promise.all(l.map(function (r) { return r.unregister(); })); })); } catch (e) { /* sem worker */ }
    try {
      jobs.push(new Promise(function (res) { var q = window.indexedDB.deleteDatabase('ONE_SIGNAL_SDK_DB'); q.onsuccess = q.onerror = q.onblocked = function () { res(); }; }));
    } catch (e) { /* sem base de dados */ }
    try { Object.keys(window.localStorage).forEach(function (k) { if (/^onesignal|^os[-_]/i.test(k)) { window.localStorage.removeItem(k); } }); } catch (e) { /* sem armazenamento */ }
    return Promise.race([Promise.all(jobs), new Promise(function (r) { window.setTimeout(r, 4000); })]).then(function () { window.location.reload(); });
  }

  /* Ao terminar sessão: este telemóvel deixa de receber os avisos desta conta. */
  function logout() {
    if (!loading || status() !== 'on') { return Promise.resolve(); }
    return loading.then(function (OS) { return OS.logout(); }).catch(function () { /* o importante é sair */ });
  }

  window.MovaPush = { status: status, error: function () { return lastError; }, trace: function () { return trace.slice(); }, details: details, relink: relink, reset: reset, enable: enable, warm: warm, sync: sync, logout: logout };

  function boot() {
    if (status() === 'on' && uid()) { window.setTimeout(sync, 2500); }
  }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', boot); } else { boot(); }
})();
