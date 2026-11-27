/* MOVA · Notificações no telemóvel (push) — lado do cliente.
   - Só carrega o OneSignal (de cdn.onesignal.com) quando o cliente quer ativar ou já tem as notificações ativas.
   - Liga o telemóvel à conta do cliente (external_id = id da conta), é assim que o painel sabe a quem enviar.
   - Pede a permissão só quando o cliente toca em «Ativar» (o navegador exige um toque e o iPhone só deixa a partir da app
     adicionada ao Ecrã principal).
   - O identificador da app (APP_ID) é público. A chave de envio do OneSignal nunca está aqui: fica no Supabase.
   window.MovaPush: status() → 'on' | 'off' | 'blocked' | 'ios-install' | 'no';  enable();  warm();  sync();  logout(). */
(function () {
  'use strict';
  var APP_ID = '2b7bb45e-f5f6-4f62-a7c0-897cd90d036d';
  var SDK_URL = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
  var DISMISS_KEY = 'mova.push.dismissed';
  var DISMISS_MS = 14 * 24 * 3600 * 1000;
  var loading = null;
  var scriptEl = document.currentScript;
  var wantsPrompt = !!(scriptEl && scriptEl.getAttribute('data-prompt'));

  function store(op, k, v) {
    try { if (op === 'set') { window.localStorage.setItem(k, v); return null; } return window.localStorage.getItem(k); } catch (e) { return null; }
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

  /* Carrega e inicia o OneSignal uma só vez. */
  function load() {
    if (loading) { return loading; }
    loading = new Promise(function (resolve, reject) {
      var timer = window.setTimeout(function () { reject(new Error('timeout')); }, 20000);
      window.OneSignalDeferred = window.OneSignalDeferred || [];
      window.OneSignalDeferred.push(function (OneSignal) {
        Promise.resolve(OneSignal.init({
          appId: APP_ID,
          serviceWorkerPath: 'OneSignalSDKWorker.js',
          serviceWorkerParam: { scope: '/' },
          notifyButton: { enable: false },
          allowLocalhostAsSecureOrigin: true
        })).then(function () { window.clearTimeout(timer); resolve(OneSignal); }, function (e) { window.clearTimeout(timer); reject(e); });
      });
      var s = document.createElement('script');
      s.src = SDK_URL; s.defer = true;
      s.onerror = function () { window.clearTimeout(timer); reject(new Error('sdk')); };
      document.head.appendChild(s);
    });
    loading.catch(function () { loading = null; }); // deixa tentar de novo mais tarde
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

  /* Toque em «Ativar»: pede a permissão e liga o telemóvel à conta. Responde com o estado final. */
  function enable() {
    var st = status();
    if (st === 'no' || st === 'ios-install' || st === 'blocked') { return Promise.resolve(st); }
    return load().then(function (OS) {
      return Promise.resolve(OS.Notifications.requestPermission()).then(function () {
        if (permission() !== 'granted') { return; }
        var u = uid();
        return Promise.resolve(u ? OS.login(u) : null).then(function () { return OS.User.PushSubscription.optIn(); });
      });
    }).then(status, status);
  }

  /* Ao terminar sessão: este telemóvel deixa de receber os avisos desta conta. */
  function logout() {
    if (!loading || status() !== 'on') { return Promise.resolve(); }
    return loading.then(function (OS) { return OS.logout(); }).catch(function () { /* o importante é sair */ });
  }

  /* ---------------------------------------------------------------- convite (só no ecrã Início) */
  function css() {
    var st = document.createElement('style');
    st.textContent =
      '#mv-push{position:fixed;left:12px;right:12px;bottom:calc(88px + env(safe-area-inset-bottom,0px));z-index:2147482000;max-width:520px;margin:0 auto;box-sizing:border-box;display:flex;flex-wrap:wrap;align-items:center;gap:12px 14px;padding:14px 16px;border-radius:22px;background:#FFFFFF;box-shadow:0 14px 40px rgba(24,13,50,.28),0 0 0 1px rgba(84,21,217,.08);font-family:"Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#211A2D;animation:mvpushin .35s ease-out}' +
      '@keyframes mvpushin{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}' +
      '#mv-push .ico{width:44px;height:44px;flex:none;border-radius:15px;background:linear-gradient(135deg,#8B6BFF,#5415D9);display:flex;align-items:center;justify-content:center}' +
      '#mv-push .tx{flex:1;min-width:150px;display:grid;gap:2px}#mv-push .tx strong{font-size:14.5px;font-weight:800;letter-spacing:-.01em}#mv-push .tx span{font-size:12.5px;line-height:1.4;font-weight:500;color:#6B6578}' +
      '#mv-push .bt{display:flex;gap:8px;width:100%;justify-content:flex-end}' +
      '#mv-push button{min-height:44px;padding:0 20px;border-radius:999px;border:0;font:800 13.5px inherit;font-family:inherit;cursor:pointer}' +
      '#mv-push .y{background:linear-gradient(135deg,#FF4D5E,#E5233D 55%,#C3162F);color:#FFFFFF}#mv-push .n{background:#F1EEF6;color:#4A4457}' +
      '#mv-push button:focus-visible{outline:3px solid #8B6BFF;outline-offset:2px}' +
      '#mv-push-toast{position:fixed;left:50%;bottom:calc(96px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:2147482001;max-width:calc(100% - 32px);padding:12px 18px;border-radius:999px;background:#180D32;color:#FFFFFF;font:700 13.5px "Plus Jakarta Sans",system-ui,sans-serif;box-shadow:0 10px 30px rgba(24,13,50,.35)}';
    document.head.appendChild(st);
  }
  function say(msg) {
    var t = document.getElementById('mv-push-toast');
    if (t) { t.remove(); }
    t = document.createElement('div'); t.id = 'mv-push-toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t);
    window.setTimeout(function () { if (t.parentNode) { t.remove(); } }, 3200);
  }
  function showPrompt() {
    if (document.getElementById('mv-push') || status() !== 'off' || !uid()) { return; }
    var last = parseInt(store('get', DISMISS_KEY) || '0', 10);
    if (last && Date.now() - last < DISMISS_MS) { return; }
    warm(); css();
    var d = document.createElement('div');
    d.id = 'mv-push'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Ativar notificações');
    d.innerHTML = '<div class="ico" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15L6 16.5Z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg></div>' +
      '<div class="tx"><strong>Não percas as ofertas</strong><span>Ativa as notificações e avisamos-te das novidades e ofertas da MOVA.</span></div>' +
      '<div class="bt"><button type="button" class="n">Agora não</button><button type="button" class="y">Ativar</button></div>';
    document.body.appendChild(d);
    d.querySelector('.n').onclick = function () { store('set', DISMISS_KEY, String(Date.now())); d.remove(); };
    d.querySelector('.y').onclick = function () {
      var b = this; b.disabled = true; b.textContent = 'A ativar…';
      enable().then(function (st) {
        d.remove();
        if (st === 'on') { say('Notificações ativadas.'); if (window.MovaSound) { window.MovaSound.play('success'); } }
        else if (st === 'blocked') { store('set', DISMISS_KEY, String(Date.now())); }
      });
    };
  }

  window.MovaPush = { status: status, enable: enable, warm: warm, sync: sync, logout: logout };

  function boot() {
    if (status() === 'on' && uid()) { window.setTimeout(sync, 2500); }
    if (wantsPrompt && status() === 'off' && uid()) { window.setTimeout(function () { if (!document.hidden) { showPrompt(); } }, 6000); }
  }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', boot); } else { boot(); }
})();
