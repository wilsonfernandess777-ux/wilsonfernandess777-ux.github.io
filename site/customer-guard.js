/* MOVA · guarda da app do cliente.
   Corre no topo de cada ecrã do cliente. Qualquer pessoa pode ver lojas, produtos e o carrinho sem conta (visitante).
   Os ecrãs que precisam de conta (finalizar a compra, pedidos, perfil, favoritos, notificações, onde entregamos, avaliar um pedido) levam o visitante ao ecrã
   "Entrar / Criar conta" (/entrar) e, depois de entrar, voltam ao sítio onde ele estava. A sessão fica guardada
   no navegador até o cliente terminar a sessão.
   Isto é só experiência de utilização: a proteção real dos dados está nas políticas RLS do Supabase. */
(function () {
  'use strict';
  var KEY = 'mova.customer.session';

  /* Ecrãs que precisam de conta e o motivo mostrado no ecrã de entrar. Todos os outros são públicos. */
  var NEEDS_ACCOUNT = [['finalizar', 'compra'], ['pedidos', 'pedidos'], ['perfil', 'perfil'], ['favoritos', 'favoritos'], ['notificacoes', 'notificacoes'], ['entrega', 'entrega'], ['avaliar', 'avaliar']];
  function whyFor(path) {
    var p = String(path || '').toLowerCase();
    for (var i = 0; i < NEEDS_ACCOUNT.length; i++) { if (p.indexOf(NEEDS_ACCOUNT[i][0]) > -1) { return NEEDS_ACCOUNT[i][1]; } }
    return '';
  }
  function loginUrl(why, next) {
    var n = next || (window.location.pathname + window.location.search);
    return '/entrar?next=' + encodeURIComponent(n) + (why ? '&why=' + encodeURIComponent(why) : '');
  }

  function load() {
    try {
      var raw = window.localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function save(s) {
    try { window.localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* sem armazenamento: a sessão dura só nesta página */ }
  }
  function expired() {
    try { window.localStorage.removeItem(KEY); } catch (e) { /* nada a limpar */ }
    var why = whyFor(window.location.pathname);
    if (why) { window.location.replace(loginUrl(why)); }   // ecrã com conta: pede para entrar de novo; nos públicos continua como visitante
  }

  /* Devolve (como Promise) um token de acesso válido. Renova-o com o refresh_token quando está a acabar
     (dura 1 hora). Se o servidor disser que a sessão já não é válida, leva o cliente a entrar de novo. */
  var refreshing = null;
  function token() {
    var s = load();
    if (!(s && s.refresh_token)) { return Promise.resolve(null); }
    if (s.expires_at && s.expires_at - 60 > Date.now() / 1000) { return Promise.resolve(s.access_token); }
    var c = window.MOVA_CONFIG;
    if (!c) { return Promise.resolve(s.access_token); }
    if (refreshing) { return refreshing; }
    refreshing = window.fetch(c.supabaseUrl + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: c.supabaseKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: s.refresh_token })
    }).then(function (r) {
      return r.json().then(function (d) { return { status: r.status, ok: r.ok, d: d }; }, function () { return { status: r.status, ok: false, d: null }; });
    }, function () { return { net: true }; }).then(function (res) {
      refreshing = null;
      if (res.net) { return s.access_token; }
      if (!res.ok || !res.d || !res.d.access_token) {
        if (res.status === 400 || res.status === 401 || res.status === 403) { expired(); return null; }
        return s.access_token;
      }
      var ns = {
        access_token: res.d.access_token,
        refresh_token: res.d.refresh_token || s.refresh_token,
        expires_at: Math.floor(Date.now() / 1000) + (res.d.expires_in || 3600),
        user: s.user
      };
      save(ns);
      return ns.access_token;
    });
    return refreshing;
  }

  /* Chamada à API do Supabase. opts: { body, prefer, anon: true (sem sessão), headers, raw: true (corpo já pronto) }.
     Devolve sempre { ok, status, data, count, error } e nunca rejeita. */
  function api(method, path, opts) {
    opts = opts || {};
    var c = window.MOVA_CONFIG;
    if (!c) { return Promise.resolve({ ok: false, status: 0, data: null, error: 'config' }); }
    var getTok = opts.anon ? Promise.resolve(null) : token();
    return getTok.then(function (tok) {
      var h = { apikey: c.supabaseKey, Authorization: 'Bearer ' + (tok || c.supabaseKey) };
      if (opts.body !== undefined && !opts.raw) { h['Content-Type'] = 'application/json'; }
      if (opts.prefer) { h.Prefer = opts.prefer; }
      if (opts.headers) { for (var k in opts.headers) { if (Object.prototype.hasOwnProperty.call(opts.headers, k)) { h[k] = opts.headers[k]; } } }
      return window.fetch(c.supabaseUrl + path, {
        method: method,
        headers: h,
        body: opts.body === undefined ? undefined : (opts.raw ? opts.body : JSON.stringify(opts.body))
      }).then(function (r) {
        var range = r.headers.get('content-range');
        var count = range && range.indexOf('/') > -1 ? parseInt(range.split('/')[1], 10) : null;
        return r.text().then(function (t) {
          var d = null;
          try { d = t ? JSON.parse(t) : null; } catch (e) { d = t; }
          var err = null;
          if (!r.ok) { err = (d && (d.message || d.error_description || d.msg || d.error)) || ('Erro ' + r.status); }
          return { ok: r.ok, status: r.status, data: d, count: isNaN(count) ? null : count, error: err };
        });
      }, function () { return { ok: false, status: 0, data: null, error: 'network' }; });
    });
  }

  window.MovaCustomer = {
    key: KEY,
    /* true se este navegador tem uma conta com sessão iniciada */
    loggedIn: function () { var s = load(); return !!(s && s.refresh_token && s.user && s.user.id); },
    /* Leva o visitante a entrar / criar conta e depois volta aqui (ou a «next»). `why`: compra | favoritos | pedidos | perfil */
    requireLogin: function (why, next) { window.location.assign(loginUrl(why, next)); },
    /* { access_token, refresh_token, expires_at, user: { id, email, phone } } ou null */
    session: load,
    token: token,
    api: api,
    rpc: function (name, args) { return api('POST', '/rest/v1/rpc/' + name, { body: args || {} }); },
    signOut: function () {
      var s = load();
      // Primeiro este telemóvel deixa de receber os avisos da conta (precisa da sessão), depois a sessão é apagada.
      var finish = function () {
        try { window.localStorage.removeItem(KEY); } catch (e) { /* sem armazenamento: nada a limpar */ }
        var c = window.MOVA_CONFIG;
        if (s && s.access_token && c) {
          try {
            window.fetch(c.supabaseUrl + '/auth/v1/logout', {
              method: 'POST',
              headers: { apikey: c.supabaseKey, Authorization: 'Bearer ' + s.access_token },
              keepalive: true
            });
          } catch (e) { /* o importante é limpar este dispositivo */ }
        }
        window.location.replace('/entrar');
      };
      var P = window.MovaPush, done = false;
      var once = function () { if (!done) { done = true; finish(); } };
      if (P && P.status() === 'on') { window.setTimeout(once, 3000); P.logout().then(once, once); } else { once(); }
    }
  };

  var s = load();
  var needs = whyFor(window.location.pathname);
  if (!(s && s.refresh_token) && needs) {
    window.location.replace(loginUrl(needs));
  }
})();
