/* MOVA · Notificações no telemóvel (push) — lado do cliente. Push padrão (Web Push), sem serviços de terceiros.
   - Pede a permissão só quando o cliente toca em «Ativar» (o navegador exige um toque e o iPhone só deixa a partir da app
     adicionada ao Ecrã principal). O cartão bonito que antecede o pedido está em mova-ask.js.
   - Depois regista o telemóvel: pede ao Supabase a chave pública do servidor, instala o «worker» (sw.js), cria a subscrição
     e grava-a na conta do cliente (função save_push_subscription). O painel envia então os avisos pelo Supabase (notify-push).
   - A chave pública do servidor não é segredo. A privada fica só no Vault do Supabase.
   window.MovaPush: status() → 'on' | 'off' | 'blocked' | 'ios-install' | 'no';  enable();  warm();  sync();  relink();  reset();  logout(). */
(function () {
  'use strict';
  var WORKER_URL = '/sw.js';
  var KEY_CACHE = 'mova.push.key';
  var lastError = '';
  var trace = [];    // últimos passos feitos (para saber onde parou, se algo falhar)
  var allLog = [];   // histórico para o painel «Detalhes técnicos»
  var t0 = Date.now();
  function put(t) { allLog.push(t); if (allLog.length > 40) { allLog.shift(); } }
  function mark(t) { trace.push(t); if (trace.length > 14) { trace.shift(); } put(Math.round((Date.now() - t0) / 100) / 10 + 's ' + t); }
  function limit() { return Number(window.__MOVA_PUSH_TIMEOUT) || 90000; }
  function subLimit() { return Number(window.__MOVA_PUSH_SUB_TIMEOUT) || 60000; }   // na primeira vez o iPhone pode demorar mais de 30 s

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

  /* Estado do «worker» (o programa de fundo que recebe os avisos), para diagnóstico. */
  function workerInfo() {
    try {
      return window.navigator.serviceWorker.getRegistrations().then(function (list) {
        if (!list.length) { return 'worker: nenhum'; }
        return 'worker: ' + list.map(function (r) {
          var w = r.active || r.waiting || r.installing;
          return (r.active ? 'ativo' : (r.installing ? 'a instalar' : (r.waiting ? 'à espera' : '?'))) + ' ' + String((w && w.scriptURL) || r.scope).replace(/^https?:\/\/[^/]+/, '');
        }).join(', ');
      }, function () { return 'worker: erro'; });
    } catch (e) { return Promise.resolve('worker: n/d'); }
  }
  /* Linhas para o painel «Detalhes técnicos». */
  function details() {
    var env = 'permissão: ' + permission() + ' | instalada no ecrã principal: ' + (standalone() ? 'sim' : 'não') + ' | sessão: ' + (uid() ? 'sim' : 'não');
    return [env].concat(allLog.slice(-30));
  }

  /* Explica em português o que falhou (para o dono perceber o que corrigir). */
  function explain(e) {
    var m = String((e && e.message) || e || '');
    var name = String((e && e.name) || '');
    if (m === 'timeout:subscrição') { return 'o telemóvel ainda está a preparar as notificações (da primeira vez pode demorar), espera um minuto e toca em «Ligar»'; }
    if (/^timeout:/.test(m)) { return 'o telemóvel demorou a responder (' + m.slice(8) + '), tenta outra vez'; }
    if (m === 'timeout') { return 'o telemóvel demorou a responder, tenta outra vez'; }
    if (m === 'key') { return 'não consegui obter a chave de segurança do servidor, verifica a ligação e tenta outra vez'; }
    if (m === 'network') { return 'sem ligação à internet, tenta outra vez'; }
    if (/not_authenticated|jwt|401/i.test(m)) { return 'a sessão expirou, sai da conta e entra de novo'; }
    if (name === 'NotAllowedError') { return 'o telemóvel não deixou ativar as notificações (verifica as permissões da MOVA nas definições)'; }
    if (name === 'AbortError' || /push service/i.test(m)) { return 'o serviço de notificações do telemóvel não respondeu (no Android precisa dos Serviços Google ativos), tenta outra vez'; }
    return 'erro técnico: ' + (name && name !== 'Error' ? name + ': ' : '') + m.slice(0, 80);
  }
  /* Texto do erro + onde parou (só quando algo falha). */
  function probe(url, name) {
    var t = Date.now();
    return step(window.fetch(url, { mode: 'no-cors', cache: 'no-store' }), 4000, name).then(function () { put('rede ' + name + ': ok (' + (Date.now() - t) + ' ms)'); }, function (e) { put('rede ' + name + ': FALHOU (' + String((e && e.message) || e).slice(0, 30) + ')'); });
  }
  function failText(e) {
    return Promise.all([workerInfo(), probe('https://web.push.apple.com/', 'apple'), probe('https://fcm.googleapis.com/', 'google')]).then(function (r) { var w = r[0]; put(w); put('erro: ' + String((e && e.name) || '') + ' ' + String((e && e.message) || e).slice(0, 90)); return explain(e) + ' [parou em: ' + (trace[trace.length - 1] || 'início') + ' | ' + w + ']'; });
  }

  /* Nunca deixa um passo preso: desiste com o nome do passo. */
  function step(p, ms, name) {
    return new Promise(function (resolve, reject) {
      var t = window.setTimeout(function () { reject(new Error('timeout:' + name)); }, ms);
      Promise.resolve(p).then(function (v) { window.clearTimeout(t); resolve(v); }, function (e) { window.clearTimeout(t); reject(e); });
    });
  }
  function u8(b64u) {
    var t = String(b64u).replace(/-/g, '+').replace(/_/g, '/');
    var bin = window.atob(t + '='.repeat((4 - (t.length % 4)) % 4));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) { out[i] = bin.charCodeAt(i); }
    return out;
  }
  function b64u(buf) {
    var b = new Uint8Array(buf), s = '';
    for (var i = 0; i < b.length; i++) { s += String.fromCharCode(b[i]); }
    return window.btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /* 1) Chave pública do servidor (a função notify-push cria o par de chaves na primeira vez). */
  var keyPromise = null;
  function serverKey() {
    if (keyPromise) { return keyPromise; }
    var c = window.MOVA_CONFIG || {};
    keyPromise = window.fetch(c.supabaseUrl + '/functions/v1/notify-push', {
      method: 'POST',
      headers: { apikey: c.supabaseKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'key' })
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d || typeof d.publicKey !== 'string' || d.publicKey.length < 80) { throw new Error('key'); }
      try { window.localStorage.setItem(KEY_CACHE, d.publicKey); } catch (e) { /* sem armazenamento */ }
      return d.publicKey;
    }).catch(function (e) {
      keyPromise = null;
      var old = ''; try { old = window.localStorage.getItem(KEY_CACHE) || ''; } catch (x) { old = ''; }
      if (old) { return old; }   // sem rede agora: usa a última chave conhecida
      throw (e && e.message === 'key' ? e : new Error('network'));
    });
    return keyPromise;
  }

  /* 2) O «worker»: apaga o antigo do OneSignal (se ainda estiver) e instala o nosso. */
  function ours(w) { return !!(w && /\/sw\.js(\?|$)/.test(w.scriptURL)); }
  function worker() {
    var mine = null;
    return window.navigator.serviceWorker.getRegistrations().then(function (list) {
      return Promise.all(list.map(function (r) {
        var w = r.active || r.waiting || r.installing;
        if (ours(r.active)) { mine = r; return null; }
        return w && /OneSignal/i.test(w.scriptURL) ? r.unregister() : null;
      }));
    }).then(function () {
      if (mine) { put('worker nosso já ativo, a reutilizar'); return mine; }
      return window.navigator.serviceWorker.register(WORKER_URL, { scope: '/' });
    }).then(function (reg) {
      return new Promise(function (resolve, reject) {
        var n = 0;
        (function poll() {
          if (reg.active && ours(reg.active)) { resolve(reg); return; }
          if (++n > 60) { reject(new Error('timeout:worker')); return; }
          window.setTimeout(poll, 200);
        })();
      });
    });
  }

  /* 3) A subscrição deste telemóvel (se já houver uma com outra chave, recria-a). */
  function subscribe(reg, pub) {
    var pm = reg.pushManager;
    var make = function () { return pm.subscribe({ userVisibleOnly: true, applicationServerKey: u8(pub) }); };
    var state = pm.permissionState ? pm.permissionState({ userVisibleOnly: true }).then(function (x) { put('permissão do serviço de push: ' + x); }, function (e) { put('permissão do serviço de push: erro ' + String((e && e.name) || e)); }) : Promise.resolve();
    mark('a ler a subscrição atual');
    return state.then(function () { return pm.getSubscription(); }).then(function (sub) {
      mark(sub ? 'já existe uma subscrição' : 'sem subscrição, a pedir ao serviço de push');
      if (!sub) { return make(); }
      var same = true;
      try { var k = sub.options && sub.options.applicationServerKey; same = !k || b64u(k) === pub; } catch (e) { same = true; }
      return same ? sub : sub.unsubscribe().then(make);
    });
  }

  /* 4) Grava a subscrição na conta do cliente. */
  function save(sub) {
    var j = sub.toJSON ? sub.toJSON() : {};
    var k = j.keys || {};
    return window.MovaCustomer.rpc('save_push_subscription', {
      p_endpoint: sub.endpoint, p_p256dh: k.p256dh, p_auth: k.auth, p_user_agent: String(window.navigator.userAgent || '').slice(0, 250)
    }).then(function (r) {
      if (!r.ok) { throw new Error(r.error === 'network' ? 'network' : String(r.error || 'erro ' + r.status)); }
    });
  }

  /* Liga este telemóvel à conta (a permissão já tem de estar dada). */
  var connecting = null;
  function connect() {
    if (!uid()) { return Promise.resolve(false); }
    // Só uma ligação de cada vez: duas subscrições em simultâneo deixam o iPhone pendurado.
    if (connecting) { put('já há uma ligação em curso, a esperar por ela'); return connecting; }
    connecting = run().then(function (v) { connecting = null; return v; }, function (e) { connecting = null; throw e; });
    return connecting;
  }
  function run() {
    mark('a pedir a chave ao servidor');
    return step(serverKey(), 15000, 'chave').then(function (pub) {
      mark('a instalar o worker');
      return step(worker(), 20000, 'worker').then(function (reg) {
        mark('a criar a subscrição');
        var sp = subscribe(reg, pub);
        return step(sp, subLimit(), 'subscrição').catch(function (e) {
          // O telemóvel continua a trabalhar: quando acabar, grava sozinho (e o toque seguinte em «Ligar» já é imediato).
          if (e && e.message === 'timeout:subscrição') {
            sp.then(function (late) { put('subscrição concluída com atraso'); return save(late); }).then(function () { put('ligado (com atraso)'); }, function () { /* tenta no próximo toque */ });
          }
          throw e;
        });
      });
    }).then(function (sub) {
      mark('a guardar na tua conta');
      return step(save(sub), 15000, 'guardar');
    }).then(function () { mark('ligado'); return true; });
  }

  /* Prepara a chave em segundo plano, para o toque em «Ativar» ser rápido. */
  function warm() { if (supported() && status() !== 'blocked') { serverKey().catch(function () { /* sem rede: tenta no toque */ }); } }

  /* Liga o telemóvel à conta em segundo plano, sem incomodar o cliente: repete sozinho se falhar (a primeira vez no iPhone pode demorar).
     Se tudo falhar, o motivo fica em error() e a ligação é tentada de novo na próxima página. */
  var DELAYS = [0, 6000, 20000, 60000];
  function linkSoon() {
    (function attempt(i) {
      if (status() !== 'on' || !uid()) { return; }
      connect().then(function (ok) { if (ok) { lastError = ''; } }, function (e) {
        if (i + 1 < DELAYS.length) { window.setTimeout(function () { attempt(i + 1); }, DELAYS[i + 1] - DELAYS[i]); }
        else { failText(e).then(function (t) { lastError = t; }); }
      });
    })(0);
  }
  function sync() {
    if (status() !== 'on' || !uid()) { return Promise.resolve(); }
    linkSoon();
    return Promise.resolve();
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

  /* Toque em «Permitir»: pede a permissão e responde logo com o estado. O registo do telemóvel na conta corre em segundo plano. */
  function enable() {
    var st = status();
    lastError = '';
    if (st === 'no' || st === 'ios-install' || st === 'blocked') { return Promise.resolve(st); }
    // O pedido do navegador sai logo no toque, sempre (o iPhone ignora pedidos feitos depois de esperar por outra coisa).
    mark('a pedir a permissão ao telemóvel');
    return step(nativeAsk(), 120000, 'permissão').then(function () {
      mark('permissão: ' + permission());
      if (permission() === 'granted') { linkSoon(); }
      return status();
    }, function (e) {
      try { window.console.warn('MovaPush: não foi possível ativar', e); } catch (x) { /* sem consola */ }
      return failText(e).then(function (t) { lastError = t; return status(); });
    });
  }

  /* Volta a ligar este telemóvel à conta: serve quando a permissão já estava dada mas o registo tinha falhado.
     Responde true se ficou ligado; se falhar, error() diz porquê. */
  function relink() {
    lastError = '';
    if (status() !== 'on' || !uid()) { return Promise.resolve(false); }
    return step(connect(), limit(), 'ligar').then(function () { return true; }, function (e) {
      return failText(e).then(function (t) { lastError = t; return false; });
    });
  }

  /* Repõe a ligação: apaga os «workers» e dados antigos (incluindo os do OneSignal) neste telemóvel e recarrega a página. */
  function reset() {
    var jobs = [];
    try {
      jobs.push(window.navigator.serviceWorker.getRegistrations().then(function (l) {
        return Promise.all(l.map(function (r) { return r.pushManager.getSubscription().then(function (s) { return s ? s.unsubscribe() : null; }).catch(function () { return null; }).then(function () { return r.unregister(); }); }));
      }));
    } catch (e) { /* sem worker */ }
    try {
      jobs.push(new Promise(function (res) { var q = window.indexedDB.deleteDatabase('ONE_SIGNAL_SDK_DB'); q.onsuccess = q.onerror = q.onblocked = function () { res(); }; }));
    } catch (e) { /* sem base de dados */ }
    try { Object.keys(window.localStorage).forEach(function (k) { if (/^onesignal|^os[-_]|^mova\.push\.key$/i.test(k)) { window.localStorage.removeItem(k); } }); } catch (e) { /* sem armazenamento */ }
    return Promise.race([Promise.all(jobs), new Promise(function (r) { window.setTimeout(r, 4000); })]).then(function () { window.location.reload(); });
  }

  /* Ao terminar sessão: este telemóvel deixa de receber os avisos desta conta (tem de correr ANTES de a sessão ser apagada). */
  function logout() {
    if (!supported() || status() !== 'on') { return Promise.resolve(); }
    var job = window.navigator.serviceWorker.getRegistration('/').then(function (reg) {
      return reg && reg.pushManager.getSubscription();
    }).then(function (sub) {
      if (!sub) { return null; }
      return Promise.resolve(window.MovaCustomer.rpc('delete_push_subscription', { p_endpoint: sub.endpoint })).then(function () { return sub.unsubscribe(); });
    });
    return step(job, 2500, 'sair').catch(function () { /* o importante é sair */ });
  }

  window.MovaPush = { status: status, error: function () { return lastError; }, trace: function () { return trace.slice(); }, details: details, relink: relink, reset: reset, enable: enable, warm: warm, sync: sync, logout: logout };

  function boot() {
    if (status() === 'on' && uid()) { window.setTimeout(sync, 2500); }
    // O mesmo worker também guarda os ficheiros que nunca mudam (páginas mais leves em Android). Instala-se sem pressa, depois de a página estar pronta.
    else if ('serviceWorker' in window.navigator) {
      window.setTimeout(function () { try { window.navigator.serviceWorker.register(WORKER_URL, { scope: '/' }).catch(function () { /* sem worker: tudo continua a funcionar */ }); } catch (e) { /* idem */ } }, 4000);
    }
  }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', boot); } else { boot(); }
})();
