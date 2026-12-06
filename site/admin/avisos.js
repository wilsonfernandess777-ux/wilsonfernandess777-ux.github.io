/* MOVA Administração · Avisos de encomendas no ecrã do telemóvel (ou do computador) do administrador.
   - O painel regista este aparelho como destino dos avisos do administrador (nova encomenda, comprovativo, pagamento recebido…),
     com o mesmo mecanismo de notificações da app de cliente (mova-push.js). Tem de ser o administrador a tocar em «Ativar».
   - O estado fica em localStorage («mova.admin.push»): enquanto estiver ligado, o painel volta a ligar o aparelho sozinho ao entrar.
   - Ao terminar sessão, este aparelho deixa de receber os avisos do administrador.
   - No iPhone/iPad só funciona com o painel adicionado ao Ecrã principal e aberto por esse ícone (regra da Apple).
   window.MovaAdmin.push: state() → 'on' | 'link' | 'off' | 'blocked' | 'ios-install' | 'no';  enable();  test();  disable();  devices();  onChange(fn). */
(function () {
  'use strict';
  var A = window.MovaAdmin;
  if (!A) { return; }
  var esc = A.esc, ic = A.ic, api = A.api, toast = A.toast;
  var CFG = window.MOVA_CONFIG || {};
  var FLAG = 'mova.admin.push', SNOOZE = 'mova.admin.push.snooze';
  var listeners = [];

  function get(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { if (v === null) { window.localStorage.removeItem(k); } else { window.localStorage.setItem(k, v); } } catch (e) { /* sem armazenamento */ } }
  function linked() { return get(FLAG) === '1'; }
  function P() { return window.MovaPush; }
  function changed() { listeners.forEach(function (f) { try { f(); } catch (e) { /* ignora */ } }); bar(); }

  /* mova-push.js foi escrito para a app de cliente e pede estas duas coisas: a sessão e as chamadas à base de dados.
     No painel, a sessão só existe para ele depois de o administrador ter ligado este aparelho. */
  window.MovaCustomer = window.MovaCustomer || {
    session: function () { return linked() ? A.session() : null; },
    rpc: function (name, args) { return api('POST', '/rest/v1/rpc/' + name, { body: args || {} }); }
  };

  function state() {
    var p = P();
    if (!p) { return 'no'; }
    var s = p.status();
    if (s === 'on') { return linked() ? 'on' : 'link'; }
    return s;   // 'off' | 'blocked' | 'ios-install' | 'no'
  }

  /* Tem de ser chamada diretamente num toque do administrador (o navegador só deixa pedir a permissão assim). */
  function enable() {
    var p = P();
    if (!p) { return Promise.resolve({ ok: false, state: 'no', error: 'Este navegador não suporta avisos no ecrã.' }); }
    var st = p.status();
    if (st === 'no' || st === 'ios-install' || st === 'blocked') { return Promise.resolve({ ok: false, state: st, error: '' }); }
    put(FLAG, '1');
    var first = st === 'on' ? Promise.resolve('on') : p.enable();
    return first.then(function (s) {
      if (s !== 'on') { put(FLAG, null); changed(); return { ok: false, state: s, error: p.error() || (s === 'off' ? 'Não deste permissão neste aparelho.' : '') }; }
      return p.relink().then(function (ok) {
        if (!ok) { changed(); return { ok: false, state: 'link', error: p.error() || 'Não foi possível ligar este aparelho. Tenta de novo.' }; }
        changed();
        return { ok: true, state: 'on', error: '' };
      });
    });
  }

  /* Tira este aparelho dos avisos do administrador. Usa a sessão tal como está AGORA (ao sair do painel ela é apagada logo a seguir). */
  function dropDevice() {
    var s = A.session();
    if (!s || !s.access_token || !('serviceWorker' in window.navigator)) { return Promise.resolve(); }
    return window.navigator.serviceWorker.getRegistration('/').then(function (reg) {
      return reg && reg.pushManager ? reg.pushManager.getSubscription() : null;
    }).then(function (sub) {
      if (!sub) { return null; }
      return window.fetch(CFG.supabaseUrl + '/rest/v1/rpc/delete_push_subscription', {
        method: 'POST',
        headers: { apikey: CFG.supabaseKey, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_endpoint: sub.endpoint })
      });
    }).then(function () { /* feito */ }, function () { /* o importante é sair */ });
  }
  function disable() {
    return dropDevice().then(function () { put(FLAG, null); changed(); });
  }

  function test() {
    return api('POST', '/rest/v1/rpc/admin_test_push', { body: {} }).then(function (r) { return { ok: r.ok, error: r.ok ? '' : (r.error || 'Não foi possível enviar o aviso de teste.') }; });
  }
  function devices() {
    return api('POST', '/rest/v1/rpc/admin_push_devices', { body: {} }).then(function (r) { return r.ok && typeof r.data === 'number' ? r.data : null; });
  }

  A.push = { state: state, enable: enable, test: test, disable: disable, devices: devices, onChange: function (f) { listeners.push(f); } };

  /* ---------- faixa no topo do painel ---------- */
  var barEl = null;
  function snoozed() { var t = parseInt(get(SNOOZE) || '0', 10); return t && Date.now() - t < 3 * 86400000; }
  function bar() {
    var host = document.getElementById('app');
    var main = document.getElementById('page');
    if (!host || host.hidden || !main) { if (barEl) { barEl.hidden = true; } return; }
    var st = state();
    if (st === 'on' || st === 'no' || snoozed()) { if (barEl) { barEl.hidden = true; } return; }
    if (!barEl) {
      barEl = document.createElement('section');
      barEl.id = 'push-bar'; barEl.className = 'pushbar'; barEl.setAttribute('aria-label', 'Avisos de encomendas no telemóvel');
      main.parentNode.insertBefore(barEl, main);
    }
    var title = 'Recebe cada nova encomenda no ecrã do telemóvel';
    var text = 'Ativa os avisos neste aparelho e ouves o telemóvel assim que um cliente fizer uma encomenda, mesmo com o painel fechado.';
    var actions = '<button class="btn btn-sm" type="button" id="pb-on">' + ic('bell', 16) + ' Ativar neste telemóvel</button><button class="mini" type="button" id="pb-later">Agora não</button>';
    if (st === 'ios-install') {
      title = 'No iPhone, abre o painel pelo ícone do Ecrã principal';
      text = 'A Apple só deixa receber avisos numa app adicionada ao Ecrã principal: toca em Partilhar (o quadrado com a seta), depois em «Adicionar ao ecrã principal», e abre o painel por esse ícone. Depois volta aqui e ativa os avisos.';
      actions = '<button class="mini" type="button" id="pb-later">Percebi</button>';
    } else if (st === 'blocked') {
      title = 'Os avisos estão bloqueados neste navegador';
      text = 'Toca no cadeado ao lado do endereço (ou nas definições do site), muda «Notificações» para «Permitir» e recarrega esta página.';
      actions = '<button class="mini" type="button" id="pb-later">Percebi</button>';
    }
    barEl.hidden = false;
    barEl.innerHTML = '<span class="pushbar-ico" aria-hidden="true">' + ic('bell', 22) + '</span><div class="pushbar-main"><strong>' + esc(title) + '</strong><span>' + esc(text) + '</span><span class="pushbar-err" id="pb-err" role="alert" hidden></span></div><div class="pushbar-actions">' + actions + '</div>';
    var on = barEl.querySelector('#pb-on'), later = barEl.querySelector('#pb-later');
    if (later) { later.onclick = function () { put(SNOOZE, String(Date.now())); barEl.hidden = true; }; }
    if (on) {
      if (P() && P().warm) { P().warm(); }
      on.onclick = function () {
        on.disabled = true; on.textContent = 'A ativar…';
        enable().then(function (r) {
          if (r.ok) { toast('Avisos ligados neste telemóvel. A enviar um aviso de teste…'); test(); return; }
          if (!barEl) { return; }
          var e = barEl.querySelector('#pb-err');
          if (e && r.error) { e.textContent = r.error; e.hidden = false; }
          var b = barEl.querySelector('#pb-on'); if (b) { b.disabled = false; b.textContent = 'Tentar de novo'; }
        });
      };
    }
  }

  /* Ao entrar: se este aparelho já estava ligado, volta a ligá-lo (o endereço do aparelho pode ter mudado); mostra a faixa se fizer falta. */
  A.onStart(function () {
    var p = P();
    if (p && linked() && p.status() === 'on') { p.sync(); }
    bar();
  });
  /* Ao terminar sessão: capta o toque antes de o painel apagar a sessão. */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.closest && t.closest('#logout') && linked()) { dropDevice(); }
  }, true);
  window.addEventListener('hashchange', function () { window.setTimeout(bar, 0); });
})();
