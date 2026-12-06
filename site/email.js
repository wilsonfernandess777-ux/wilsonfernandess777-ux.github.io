/* MOVA · O teu e-mail (opcional). O cliente guarda o e-mail e confirma-o com um código de 6 números enviado por Gmail.
   - Só e-mails CONFIRMADOS recebem mensagens (estado da encomenda). Ofertas e novidades nunca vão por e-mail.
   - O código vale 10 minutos, tem 5 tentativas e 5 pedidos por dia (regras na base de dados, funções request_email_code e verify_email_code). */
(function () {
  'use strict';
  var M = window.MOVA, G = window.MovaCustomer, app = document.getElementById('app');
  var step = 'enter', pending = '', resendAt = 0, timer = null, busy = false, note = null;
  var EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function say(text, ok) {
    var m = document.getElementById('msg');
    if (!m) { return; }
    if (!text) { m.hidden = true; return; }
    m.className = ok ? 'ok' : 'err'; m.textContent = text; m.hidden = false;
  }
  function problem(r) {
    var d = r && r.ok ? r.data : null;
    if (d && d.ok === false && d.error) { return d.error; }
    if (r && r.status === 401) { return 'A tua sessão terminou. Entra de novo.'; }
    return 'Não foi possível agora. Verifica a internet e tenta de novo.';
  }
  function stopTimer() { if (timer) { window.clearInterval(timer); timer = null; } }
  function tick() {
    var b = document.getElementById('resend');
    if (!b) { stopTimer(); return; }
    var s = Math.ceil((resendAt - Date.now()) / 1000);
    if (s > 0) { b.disabled = true; b.textContent = 'Pedir outro código (' + s + ' s)'; }
    else { b.disabled = false; b.textContent = 'Pedir outro código'; stopTimer(); }
  }

  function draw() {
    stopTimer();
    var u = M.user || {};
    var html;
    if (step === 'code') {
      html = '<form class="card" id="f" novalidate aria-labelledby="h-e">' +
        '<h2 id="h-e">Escreve o código</h2>' +
        '<p class="lead">Enviámos 6 números para <strong>' + esc(pending) + '</strong>. Vale 10 minutos. Se não chegar em 2 minutos, procura na pasta Spam.</p>' +
        '<label for="f-code">Código de confirmação</label>' +
        '<input id="f-code" class="code-in" type="text" inputmode="numeric" autocomplete="one-time-code" placeholder="······" aria-describedby="msg">' +
        '<div id="msg" role="status" style="margin-top:14px" hidden></div>' +
        '<button class="cta" type="submit" id="go">Confirmar e-mail</button>' +
        '<div class="row"><button class="btn-link" type="button" id="resend" disabled>Pedir outro código</button><button class="btn-link" type="button" id="change">Mudar e-mail</button></div>' +
      '</form>';
    } else if (u.email && u.emailVerified && step !== 'change') {
      html = '<section class="card" aria-labelledby="h-e"><h2 id="h-e">E-mail confirmado</h2>' +
        '<p class="lead">Recebes por e-mail o estado das tuas encomendas: compra registada, pagamento, a caminho e entregue.</p>' +
        '<div class="good"><span aria-hidden="true">✓</span><span>' + esc(u.email) + '</span></div>' +
        '<div id="msg" role="status" style="margin-top:14px" hidden></div>' +
        '<button class="btn-line" type="button" id="change">Mudar de e-mail</button>' +
        '<p class="small">Não enviamos ofertas nem novidades por e-mail.</p></section>';
    } else {
      var val = step === 'change' ? '' : (u.email || '');
      html = '<form class="card" id="f" novalidate aria-labelledby="h-e">' +
        '<h2 id="h-e">' + (u.email && !u.emailVerified && step !== 'change' ? 'Confirma o teu e-mail' : 'Guarda o teu e-mail') + '</h2>' +
        '<p class="lead">Enviamos-te um código de 6 números para confirmares que o e-mail é teu. Depois recebes aqui o estado das tuas encomendas.</p>' +
        (u.email && !u.emailVerified && step !== 'change' ? '<p class="need">Falta confirmar este e-mail. Até lá, não enviamos mensagens para ele.</p>' : '') +
        '<label for="f-mail">E-mail</label>' +
        '<input id="f-mail" type="email" inputmode="email" maxlength="120" autocomplete="email" placeholder="nome@gmail.com" value="' + esc(val) + '" aria-describedby="msg">' +
        '<div id="msg" role="status" style="margin-top:14px" hidden></div>' +
        '<button class="cta" type="submit" id="go">Enviar código</button>' +
        (step === 'change' ? '<div class="row"><button class="btn-link" type="button" id="cancel">Cancelar</button></div>' : '') +
        '<p class="small">É opcional. Não enviamos ofertas nem novidades por e-mail.</p>' +
      '</form>';
    }
    app.innerHTML = html;
    if (note) { say(note.text, note.ok); note = null; }
    var form = document.getElementById('f');
    var change = document.getElementById('change'), cancel = document.getElementById('cancel'), resend = document.getElementById('resend');
    var codeIn = document.getElementById('f-code');
    if (codeIn) { codeIn.oninput = function () { var v = codeIn.value.replace(/\D/g, '').slice(0, 6); if (v !== codeIn.value) { codeIn.value = v; } }; }
    if (change) { change.onclick = function () { step = 'change'; pending = ''; draw(); }; }
    if (cancel) { cancel.onclick = function () { step = 'enter'; draw(); }; }
    if (resend) { timer = window.setInterval(tick, 500); tick(); resend.onclick = function () { send(pending); }; }
    if (!form) { return; }
    var go = document.getElementById('go');
    form.onsubmit = function (e) {
      e.preventDefault();
      if (busy) { return; }
      if (step === 'code') {
        var code = document.getElementById('f-code').value.replace(/\D/g, '');
        if (code.length !== 6) { say('Escreve os 6 números do código.', false); return; }
        busy = true; go.disabled = true; go.textContent = 'A confirmar…'; say('');
        G.rpc('verify_email_code', { p_code: code }).then(function (r) {
          busy = false;
          var d = r.ok ? r.data : null;
          if (d && d.ok) {
            M.user.email = d.email || pending; M.user.emailVerified = true; step = 'enter'; pending = '';
            note = { text: 'E-mail confirmado. Já podes receber por aqui o estado das tuas encomendas.', ok: true };
            if (window.MovaSound) { window.MovaSound.play('success'); }
            draw(); return;
          }
          go.disabled = false; go.textContent = 'Confirmar e-mail'; say(problem(r), false);
        });
        return;
      }
      var mail = document.getElementById('f-mail').value.trim().toLowerCase();
      if (!EMAIL.test(mail) || mail.length > 120) { say('Escreve um e-mail válido (por exemplo nome@gmail.com).', false); return; }
      send(mail);
    };
  }

  function send(mail) {
    if (busy || !mail) { return; }
    busy = true;
    var go = document.getElementById('go');
    if (go) { go.disabled = true; go.textContent = 'A enviar…'; }
    say('');
    G.rpc('request_email_code', { p_email: mail }).then(function (r) {
      busy = false;
      var d = r.ok ? r.data : null;
      if (d && d.ok) {
        var again = step === 'code';
        pending = mail; resendAt = Date.now() + 60000; step = 'code';
        note = { text: again ? 'Enviámos um código novo.' : 'Código enviado. Abre o teu e-mail e escreve os 6 números aqui.', ok: true };
        draw();
        var c = document.getElementById('f-code'); if (c) { c.focus(); }
        return;
      }
      if (go) { go.disabled = false; go.textContent = step === 'code' ? 'Confirmar e-mail' : 'Enviar código'; }
      say(problem(r), false);
    });
  }

  function start() { draw(); }
  if (M && M.ready) { start(); } else { document.addEventListener('mova:ready', start); }
})();
