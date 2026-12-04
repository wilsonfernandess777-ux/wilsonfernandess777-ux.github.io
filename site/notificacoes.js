/* MOVA · Notificações do cliente (ecrã próprio, separado dos Pedidos).
   Mostra os avisos enviados pela MOVA (ofertas e novidades) e os avisos do estado das encomendas.
   Ao abrir, os avisos novos aparecem com um ponto e ficam marcados como lidos em segundo plano.
   No topo, se o telemóvel ainda não recebe avisos no ecrã, há um botão para os ativar. */
(function () {
  'use strict';
  var M = window.MOVA, app = document.getElementById('app'), P = window.MovaPush;
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  var SVG = {
    bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15L6 16.5Z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z"/><path d="M9 8h6M9 12h6"/>',
    bike: '<circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M6 17l4-8h5l3 8M10 9l-1-3H7"/>',
    check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
    x: '<path d="M7 7l10 10M17 7 7 17"/>'
  };
  /* Cada tipo de aviso tem a sua cor e ícone. */
  var KIND = {
    info: ['offer', 'bell'], placed: ['order', 'receipt'], new_order: ['order', 'receipt'], proof: ['order', 'receipt'], preparing: ['order', 'receipt'],
    on_the_way: ['order', 'bike'], delivered: ['ok', 'check'], payment_ok: ['ok', 'check'], payment_bad: ['bad', 'x'], cancelled: ['bad', 'x'],
    received_yes: ['ok', 'check'], received_no: ['bad', 'x']
  };
  function icon(kind, unread) {
    var k = KIND[kind] || KIND.info;
    if (!KIND[kind] || kind === 'info') {   // avisos da MOVA (ofertas e novidades): o logo simplificado da MOVA
      return '<span class="ic ' + k[0] + '" aria-hidden="true"><img src="/icons/badge-96.png" alt="" width="26" height="26" decoding="async">' + (unread ? '<span class="dot"></span>' : '') + '</span>';
    }
    return '<span class="ic ' + k[0] + '" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + SVG[k[1]] + '</svg>' +
      (unread ? '<span class="dot"></span>' : '') + '</span>';
  }
  var CHEV = '<svg class="go" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--faint)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

  function tip() {
    if (!P) { return ''; }
    var st = P.status();
    if (st === 'off') { return '<div class="tip" id="tip"><span>Permite as notificações para receberes ofertas e o estado dos pedidos no ecrã do telemóvel, mesmo com a app fechada.</span><button type="button" id="tip-on">Permitir</button></div>'; }
    if (st === 'ios-install') { return '<div class="tip"><span>No iPhone, para receber avisos no ecrã: toca em Partilhar e escolhe «Adicionar ao Ecrã principal». Depois abre a MOVA por lá.</span></div>'; }
    if (st === 'blocked') { return '<div class="tip"><span>Os avisos no ecrã estão bloqueados. Podes voltar a permiti-los nas definições do navegador.</span></div>'; }
    if (st === 'on') { return '<div class="tip ok"><span>Notificações ativas neste telemóvel.</span><button type="button" id="tip-relink">Não recebo</button></div>'; }
    return '';
  }
  function draw() {
    var list = M.notifications || [];
    if (!list.length) {
      app.innerHTML = tip() + '<section class="card empty-fav"><img src="/art/vazio.webp" alt="" width="160" height="160"><h2>Sem notificações por agora</h2><p>Quando a MOVA tiver ofertas e novidades, ou o estado de um pedido mudar, aparecem aqui.</p><a class="cta" href="/">Explorar lojas</a></section>';
    } else {
      app.innerHTML = tip() + '<section class="card" aria-label="As tuas notificações">' + list.map(function (n) {
        var inner = icon(n.kind, n.unread) + '<span class="tx"><span class="ti" style="display:block">' + esc(n.title) + '</span>' +
          (n.body ? '<span class="bd" style="display:block">' + esc(n.body) + '</span>' : '') + '<span class="wh" style="display:block">' + esc(n.when) + '</span></span>' + (n.href ? CHEV : '');
        return n.href ? '<a class="nt' + (n.unread ? ' unread' : '') + '" href="' + esc(n.href) + '">' + inner + '</a>' : '<div class="nt' + (n.unread ? ' unread' : '') + '">' + inner + '</div>';
      }).join('') + '</section>';
    }
    var on = document.getElementById('tip-on');
    if (on) {
      on.onclick = function () {
        on.disabled = true; on.textContent = 'A permitir…';
        P.enable().then(function (st) {
          if (st === 'on' && window.MovaSound) { window.MovaSound.play('success'); }
          draw(); relinkHook();
          var er = P.error && P.error();
          if (er) { note('Não foi possível permitir as notificações: ' + er + '.', false); }
          else if (st === 'on') { note('Notificações ativadas. Já vais receber as ofertas e o estado dos teus pedidos.', true); }
        });
      };
    }
  }
  /* Painel com o que o telemóvel fez ao ligar (para o dono mostrar a quem ajuda a resolver). */
  function detailsHtml() {
    var l = P.details ? P.details() : [];
    if (!l.length) { return ''; }
    return '<details open style="margin-top:10px"><summary style="font-size:12px;font-weight:800;color:var(--ink-2,#555);cursor:pointer">Detalhes técnicos</summary><pre style="margin:6px 0 0;padding:8px;border-radius:10px;background:#fff;border:1px solid var(--line,#ddd);font-size:10px;line-height:1.4;white-space:pre-wrap;word-break:break-all;color:#333">' + esc(l.join('\n')) + '</pre></details>';
  }
  /* Mostra o resultado no topo; em caso de erro, oferece repor a ligação (apaga o worker preso e recarrega). */
  function note(text, good) {
    app.insertAdjacentHTML('afterbegin', '<div role="status" style="margin:10px 4px"><p style="margin:0;font-size:13px;line-height:1.45;font-weight:700;color:' + (good ? 'var(--green-ink)' : 'var(--danger)') + '">' + esc(text) + '</p>' +
      (good ? '' : '<button type="button" id="tip-reset" style="margin-top:8px;min-height:44px;padding:0 16px;border:0;border-radius:999px;background:var(--brand-tint);color:var(--brand-ink);font-weight:800;font-size:13px;cursor:pointer">Repor a ligação e tentar de novo</button>' + detailsHtml()) + '</div>');
    var rb = document.getElementById('tip-reset');
    if (rb) { rb.onclick = function () { rb.disabled = true; rb.textContent = 'A repor…'; P.reset(); }; }
  }
  function relinkHook() {
    var rl = document.getElementById('tip-relink');
    if (!rl) { return; }
    rl.onclick = function () {
      rl.disabled = true; rl.textContent = 'A verificar…';
      var slow = window.setTimeout(function () { rl.textContent = 'A verificar… pode demorar um minuto'; }, 6000);
      P.relink().then(function (ok) {
        window.clearTimeout(slow);
        draw(); relinkHook();
        var m = ok ? 'Tudo certo: este telemóvel está ligado à tua conta e já recebe avisos.' : 'Não foi possível ligar: ' + P.error() + '.';
        note(m, ok);
      });
    };
  }
  function start() {
    draw(); relinkHook();
    // os avisos novos ficam marcados como lidos (o ponto ainda aparece neste ecrã)
    M.markNotificationsRead();
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { M.reloadNotifs().then(function () { draw(); relinkHook(); }); } });
  if (M && M.ready) { start(); } else { document.addEventListener('mova:ready', start); }
})();
