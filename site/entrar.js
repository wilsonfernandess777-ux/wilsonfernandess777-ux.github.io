/* MOVA · Entrar / Criar conta (cliente).
   - Criar conta: Gmail + número de telemóvel + palavra-passe, pela Edge Function "customer-signup".
     Sem confirmação por e-mail/SMS e sem recuperação de palavra-passe.
   - Entrar: Gmail + palavra-passe (Supabase Auth, com a chave PÚBLICA de /config.js).
   - A sessão fica guardada no navegador (localStorage) até o cliente terminar a sessão. Os campos têm os
     atributos "autocomplete" certos para o navegador oferecer guardar o Gmail e a palavra-passe. */
(function () {
  'use strict';

  var CFG = window.MOVA_CONFIG;
  var KEY = 'mova.customer.session';
  var $ = function (id) { return document.getElementById(id); };

  var MSG = {
    invalid_email: 'Escreve um endereço Gmail válido (nome@gmail.com).',
    invalid_phone: 'Escreve um número de telemóvel válido (por exemplo 923 000 000).',
    invalid_password: 'A palavra-passe tem de ter pelo menos 8 caracteres.',
    email_exists: 'Este Gmail já tem conta. Entra com ele.',
    phone_exists: 'Este número de telemóvel já está registado noutra conta.',
    network: 'Sem ligação ao servidor. Verifica a internet e tenta de novo.',
    fallback: 'Não foi possível criar a conta agora. Tenta de novo dentro de instantes.',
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

  /* ---- chamadas ao Supabase */
  function signIn(email, password) {
    return window.fetch(CFG.supabaseUrl + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { apikey: CFG.supabaseKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: password })
    }).then(function (r) {
      return r.json().then(function (d) { return { status: r.status, ok: r.ok, data: d }; }, function () { return { status: r.status, ok: r.ok, data: null }; });
    }, function () { return { network: true }; }).then(function (res) {
      if (res.network) { return { error: MSG.network }; }
      if (res.status === 429) { return { error: 'Demasiadas tentativas. Espera um momento e tenta de novo.' }; }
      if (!res.ok || !res.data || !res.data.access_token || !res.data.user) {
        return { error: res.status === 400 || res.status === 401 ? 'Gmail ou palavra-passe incorretos.' : 'Não foi possível entrar agora. Tenta de novo.' };
      }
      var d = res.data, meta = d.user.user_metadata || {};
      return {
        session: {
          access_token: d.access_token,
          refresh_token: d.refresh_token,
          expires_at: Math.floor(Date.now() / 1000) + (d.expires_in || 3600),
          user: { id: d.user.id, email: d.user.email, phone: meta.phone || null }
        }
      };
    });
  }
  function signUp(email, phone, password) {
    return window.fetch(CFG.supabaseUrl + '/functions/v1/customer-signup', {
      method: 'POST',
      headers: { apikey: CFG.supabaseKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create', email: email, phone: phone, password: password })
    }).then(function (r) {
      return r.text().then(function (t) {
        var d = null; try { d = t ? JSON.parse(t) : null; } catch (e) { d = null; }
        return r.ok && d && d.ok === true ? { ok: true } : { error: (d && d.error) || 'fallback' };
      });
    }, function () { return { error: 'network' }; });
  }

  /* ---- separadores */
  var tabs = { login: $('tab-login'), signup: $('tab-signup') };
  var forms = { login: $('login-form'), signup: $('signup-form') };
  function show(which, focus) {
    var other = which === 'login' ? 'signup' : 'login';
    forms[which].hidden = false; forms[other].hidden = true;
    tabs[which].setAttribute('aria-selected', 'true'); tabs[which].tabIndex = 0;
    tabs[other].setAttribute('aria-selected', 'false'); tabs[other].tabIndex = -1;
    if (focus !== false) { window.setTimeout(function () { (which === 'login' ? $('lg-email') : $('su-email')).focus(); }, 0); }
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
    window.location.replace(nextUrl());
  }

  /* ---- entrar */
  forms.login.onsubmit = function (e) {
    e.preventDefault();
    var email = $('lg-email').value.trim().toLowerCase(), pass = $('lg-pass').value;
    if (!email || !pass) { setError('lg-error', 'Escreve o Gmail e a palavra-passe.'); return; }
    setError('lg-error', ''); busy('lg-submit', true, 'Entrar');
    signIn(email, pass).then(function (r) {
      if (r.error) { busy('lg-submit', false, 'Entrar'); setError('lg-error', r.error); return; }
      enter(r.session, 'lg-error', 'lg-submit', 'Entrar');
    });
  };

  /* ---- criar conta */
  forms.signup.onsubmit = function (e) {
    e.preventDefault();
    var email = $('su-email').value.trim().toLowerCase(), phone = $('su-phone').value.trim(), pass = $('su-pass').value;
    if (!/^[a-z0-9._%+-]+@gmail\.com$/.test(email)) { setError('su-error', MSG.invalid_email); return; }
    if (phone.replace(/\D/g, '').length < 9) { setError('su-error', MSG.invalid_phone); return; }
    if (pass.length < 8) { setError('su-error', MSG.invalid_password); return; }
    setError('su-error', ''); busy('su-submit', true, 'Criar conta e entrar');
    signUp(email, phone, pass).then(function (r) {
      if (r.error) {
        busy('su-submit', false, 'Criar conta e entrar');
        if (r.error === 'email_exists') {
          $('lg-email').value = email; show('login');
          setError('lg-error', MSG.email_exists);
          return;
        }
        setError('su-error', MSG[r.error] || MSG.fallback);
        return;
      }
      /* Conta criada: entra logo, sem confirmação. */
      signIn(email, pass).then(function (s) {
        if (s.error) {
          busy('su-submit', false, 'Criar conta e entrar');
          $('lg-email').value = email; show('login');
          setError('lg-error', 'Conta criada. Entra com o teu Gmail e a tua palavra-passe.');
          return;
        }
        enter(s.session, 'su-error', 'su-submit', 'Criar conta e entrar');
      });
    });
  };
})();
