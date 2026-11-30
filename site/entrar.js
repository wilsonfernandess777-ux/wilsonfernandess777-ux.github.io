/* MOVA · Entrar / Criar conta (cliente) — com NÚMERO DE TELEMÓVEL (sem Gmail).
   - Criar conta: número + palavra-passe (+ nome opcional), pela Edge Function "customer-signup" (ação "create").
   - Entrar: número + palavra-passe, pela mesma função (ação "login"); devolve a sessão do Supabase Auth.
     Sem confirmação por SMS/e-mail e sem recuperação de palavra-passe. Só se usa a chave PÚBLICA de /config.js.
   - A sessão fica guardada no navegador (localStorage) até o cliente terminar a sessão, e o último número
     usado fica sugerido ao voltar. Os campos têm os atributos "autocomplete" certos para o navegador
     oferecer guardar o número e a palavra-passe. */
(function () {
  'use strict';

  var CFG = window.MOVA_CONFIG;
  var KEY = 'mova.customer.session';
  var $ = function (id) { return document.getElementById(id); };

  var LAST = 'mova.customer.lastPhone';
  var MSG = {
    invalid_phone: 'Escreve um número de telemóvel válido (por exemplo 923 000 000).',
    invalid_password: 'A palavra-passe tem de ter pelo menos 8 caracteres.',
    invalid_credentials: 'Número ou palavra-passe incorretos.',
    phone_exists: 'Este número já tem conta. Entra com ele.',
    too_many: 'Demasiadas tentativas. Espera um momento e tenta de novo.',
    network: 'Sem ligação ao servidor. Verifica a internet e tenta de novo.',
    fallback: 'Não foi possível concluir agora. Tenta de novo dentro de instantes.',
    storage: 'O navegador não deixa guardar a sessão (modo privado?). Sai do modo privado e tenta de novo.'
  };

  function loadSession() {
    try { var raw = window.localStorage.getItem(KEY); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function saveSession(s) {
    try { window.localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { return false; }
    var back = loadSession();
    return !!(back && back.refresh_token);
  }
  /* Para onde ir depois de entrar: só caminhos do próprio site, nunca o próprio /entrar. */
  function nextUrl() {
    var n = new URLSearchParams(window.location.search).get('next') || '/';
    if (n.charAt(0) !== '/' || n.charAt(1) === '/' || n.indexOf('\\') > -1 || /^\/entrar(\b|$)/.test(n)) { return '/'; }
    return n;
  }

  /* Porque é que pedimos a conta (vem do ecrã onde o visitante estava). */
  var WHY = {
    compra: 'Para finalizar a compra, entra ou cria a tua conta. O teu carrinho fica guardado.',
    favoritos: 'Entra ou cria a tua conta para guardar os teus favoritos.',
    pedidos: 'Entra ou cria a tua conta para veres os teus pedidos e novidades.',
    perfil: 'Entra ou cria a tua conta para veres o teu perfil.',
    notificacoes: 'Entra ou cria a tua conta para veres as tuas notificações.',
    entrega: 'Entra ou cria a tua conta para indicares onde entregamos.',
    avaliar: 'Entra na tua conta para avaliares o teu pedido.'
  };
  (function () {
    var why = new URLSearchParams(window.location.search).get('why');
    var el = $('why');
    if (why && Object.prototype.hasOwnProperty.call(WHY, why) && el) { $('why-text').textContent = WHY[why]; el.hidden = false; }
  })();

  /* O que o visitante pôs no carrinho antes de entrar passa para o carrinho da conta (sem perder nada). */
  function mergeGuestCart(uid) {
    try {
      var guest = JSON.parse(window.localStorage.getItem('mova.cart.v1.anon') || '[]');
      if (!Array.isArray(guest) || !guest.length || !uid) { return; }
      var key = 'mova.cart.v1.' + uid, mine = [];
      try { mine = JSON.parse(window.localStorage.getItem(key) || '[]'); } catch (e) { mine = []; }
      if (!Array.isArray(mine)) { mine = []; }
      guest.forEach(function (g) {
        if (!g || typeof g.pid !== 'string') { return; }
        var hit = null;
        mine.forEach(function (m) { if (m && m.id === g.id) { hit = m; } });
        if (hit) { hit.qty = Math.min(20, (parseInt(hit.qty, 10) || 1) + (parseInt(g.qty, 10) || 1)); } else { mine.push(g); }
      });
      window.localStorage.setItem(key, JSON.stringify(mine));
      window.localStorage.removeItem('mova.cart.v1.anon');
    } catch (e) { /* sem armazenamento: o carrinho do visitante fica como está */ }
  }

  /* Já tem sessão: segue para a app. */
  var existing = loadSession();
  if (existing && existing.refresh_token) {
    window.location.replace(nextUrl());
    return;
  }

  if (!CFG || !CFG.supabaseUrl || !CFG.supabaseKey) {
    $('login-form').hidden = true; $('signup-form').hidden = true;
    var f = $('fatal');
    f.textContent = 'A ligação ao servidor não está configurada. Contacta a equipa da MOVA.';
    f.hidden = false;
    return;
  }

  /* ---- chamadas à função "customer-signup" */
  function call(action, payload) {
    var body = { action: action };
    Object.keys(payload).forEach(function (k) { body[k] = payload[k]; });
    return window.fetch(CFG.supabaseUrl + '/functions/v1/customer-signup', {
      method: 'POST',
      headers: { apikey: CFG.supabaseKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.text().then(function (t) {
        var d = null; try { d = t ? JSON.parse(t) : null; } catch (e) { d = null; }
        return { status: r.status, ok: r.ok, data: d };
      });
    }, function () { return { network: true }; });
  }
  function signIn(phone, password) {
    return call('login', { phone: phone, password: password }).then(function (res) {
      if (res.network) { return { error: MSG.network }; }
      var d = res.data;
      if (res.status === 429 || (d && d.error === 'too_many')) { return { error: MSG.too_many }; }
      if (!res.ok || !d || !d.ok || !d.session || !d.session.access_token || !d.session.refresh_token) {
        var code = d && d.error;
        return { error: (code && MSG[code]) || (res.status === 401 ? MSG.invalid_credentials : MSG.fallback) };
      }
      var s = d.session;
      return {
        session: {
          access_token: s.access_token,
          refresh_token: s.refresh_token,
          expires_at: Math.floor(Date.now() / 1000) + (s.expires_in || 3600),
          user: { id: s.user.id, email: null, phone: s.user.phone || null }
        }
      };
    });
  }
  function signUp(name, phone, password) {
    return call('create', { name: name, phone: phone, password: password }).then(function (res) {
      if (res.network) { return { error: 'network' }; }
      return res.ok && res.data && res.data.ok === true ? { ok: true } : { error: (res.data && res.data.error) || 'fallback' };
    });
  }
  function rememberPhone(p) { try { window.localStorage.setItem(LAST, p); } catch (e) { /* sem memória */ } }
  function lastPhone() { try { return window.localStorage.getItem(LAST) || ''; } catch (e) { return ''; } }
  function validPhone(p) { var d = String(p).replace(/\D/g, ''); return d.length >= 9 && d.length <= 15; }

  /* ---- separadores */
  var tabs = { login: $('tab-login'), signup: $('tab-signup') };
  var forms = { login: $('login-form'), signup: $('signup-form') };
  function show(which, focus) {
    var other = which === 'login' ? 'signup' : 'login';
    forms[which].hidden = false; forms[other].hidden = true;
    tabs[which].setAttribute('aria-selected', 'true'); tabs[which].tabIndex = 0;
    tabs[other].setAttribute('aria-selected', 'false'); tabs[other].tabIndex = -1;
    if (focus !== false) { window.setTimeout(function () { (which === 'login' ? ($('lg-phone').value ? $('lg-pass') : $('lg-phone')) : $('su-phone')).focus(); }, 0); }
  }
  tabs.login.onclick = function () { show('login'); };
  tabs.signup.onclick = function () { show('signup'); };
  Array.prototype.forEach.call(document.querySelectorAll('[data-go]'), function (b) { b.onclick = function () { show(b.getAttribute('data-go')); }; });
  if (window.location.hash === '#criar') { show('signup', false); }

  /* ---- mostrar / esconder a palavra-passe */
  Array.prototype.forEach.call(document.querySelectorAll('.eye'), function (b) {
    b.onclick = function () {
      var input = $(b.getAttribute('data-for')), on = input.type === 'password';
      input.type = on ? 'text' : 'password';
      b.textContent = on ? 'Esconder' : 'Mostrar';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.setAttribute('aria-label', on ? 'Esconder a palavra-passe' : 'Mostrar a palavra-passe');
    };
  });

  function setError(id, msg) { var e = $(id); e.textContent = msg || ''; e.hidden = !msg; }
  function busy(btnId, on, label) { var b = $(btnId); b.disabled = on; b.textContent = on ? 'Um momento…' : label; }

  /* Guarda a sessão e segue para a app (a navegação também ajuda o navegador a oferecer guardar a palavra-passe). */
  function enter(session, errorId, btnId, label) {
    if (!saveSession(session)) { busy(btnId, false, label); setError(errorId, MSG.storage); return; }
    mergeGuestCart(session.user && session.user.id);
    window.location.replace(nextUrl());
  }

  /* ---- entrar */
  var remembered = lastPhone();
  if (remembered) { $('lg-phone').value = remembered; }
  forms.login.onsubmit = function (e) {
    e.preventDefault();
    var phone = $('lg-phone').value.trim(), pass = $('lg-pass').value;
    if (!phone || !pass) { setError('lg-error', 'Escreve o teu número e a palavra-passe.'); return; }
    if (!validPhone(phone)) { setError('lg-error', MSG.invalid_phone); return; }
    setError('lg-error', ''); busy('lg-submit', true, 'Entrar');
    signIn(phone, pass).then(function (r) {
      if (r.error) { busy('lg-submit', false, 'Entrar'); setError('lg-error', r.error); return; }
      rememberPhone(phone);
      enter(r.session, 'lg-error', 'lg-submit', 'Entrar');
    });
  };

  /* ---- criar conta */
  forms.signup.onsubmit = function (e) {
    e.preventDefault();
    var name = $('su-name').value.trim(), phone = $('su-phone').value.trim(), pass = $('su-pass').value;
    if (!validPhone(phone)) { setError('su-error', MSG.invalid_phone); return; }
    if (pass.length < 8) { setError('su-error', MSG.invalid_password); return; }
    setError('su-error', ''); busy('su-submit', true, 'Criar conta e entrar');
    signUp(name, phone, pass).then(function (r) {
      if (r.error) {
        busy('su-submit', false, 'Criar conta e entrar');
        if (r.error === 'phone_exists') {
          $('lg-phone').value = phone; show('login');
          setError('lg-error', MSG.phone_exists);
          return;
        }
        setError('su-error', MSG[r.error] || MSG.fallback);
        return;
      }
      /* Conta criada: entra logo, sem confirmação. */
      signIn(phone, pass).then(function (s) {
        if (s.error) {
          busy('su-submit', false, 'Criar conta e entrar');
          $('lg-phone').value = phone; show('login');
          setError('lg-error', 'Conta criada. Entra com o teu número e a tua palavra-passe.');
          return;
        }
        rememberPhone(phone);
        enter(s.session, 'su-error', 'su-submit', 'Criar conta e entrar');
      });
    });
  };
})();
