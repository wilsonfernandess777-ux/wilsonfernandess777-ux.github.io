/* MOVA · Avaliar pedido.
   O cliente dá de 1 a 5 estrelas à loja (e ao entregador, se houve) e pode escrever um comentário curto.
   - Só se avalia um pedido já entregue e só uma vez (a base de dados confirma: função submit_review).
   - O comentário aparece na página da loja só com o primeiro nome. As estrelas entram na nota média da loja e do entregador. */
(function () {
  'use strict';
  var M = window.MOVA, G = window.MovaCustomer, app = document.getElementById('app');
  var LABEL = ['', 'Muito mau', 'Mau', 'Assim-assim', 'Bom', 'Excelente'];
  var S = { storeStars: 0, courierStars: 0, busy: false };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function orderId() {
    var m = /[?&]pedido=([0-9a-f-]{36})/i.exec(location.search);
    return m ? m[1].toLowerCase() : '';
  }
  function findOrder(id) {
    var all = ((M.orders && M.orders.past) || []).concat((M.orders && M.orders.active) || []), i;
    for (i = 0; i < all.length; i++) { if (all[i].uuid === id) { return all[i]; } }
    return null;
  }
  function stars(name, value, label) {
    var h = '<div class="stars" role="radiogroup" aria-label="' + esc(label) + '">', i;
    for (i = 1; i <= 5; i++) {
      h += '<button type="button" class="star' + (i <= value ? ' on' : '') + '" role="radio" aria-checked="' + (i === value) + '" aria-label="' + i + (i === 1 ? ' estrela' : ' estrelas') + '" data-k="' + name + '" data-v="' + i + '">★</button>';
    }
    return h + '</div><p class="star-txt" id="t-' + name + '">' + (value ? esc(LABEL[value]) : '') + '</p>';
  }
  function message(icon, title, text, href, cta) {
    app.innerHTML = '<div class="card done"><div class="big" aria-hidden="true">' + icon + '</div><h2>' + esc(title) + '</h2>' +
      '<p class="lead">' + esc(text) + '</p>' + (href ? '<a class="go" href="' + href + '">' + esc(cta) + '</a>' : '') + '</div>';
  }
  function draw(o) {
    var c = o.courier;
    var courierBlock = '';
    if (o.hasCourier) {
      var av = c && c.img ? '<span class="mini-av"><img src="' + esc(c.img) + '" alt="" loading="lazy" decoding="async"></span>' : '<span class="mini-av" aria-hidden="true">' + esc(c ? c.initials : 'E') + '</span>';
      courierBlock =
        '<section class="card" aria-labelledby="h-c"><h2 id="h-c">Como foi o entregador?</h2>' +
        '<div class="who">' + av + '<div><div class="nm">' + esc(c ? c.name : 'Entregador') + '</div><div class="sb">Trouxe-te o pedido</div></div></div>' +
        stars('courier', S.courierStars, 'Estrelas para o entregador') + '</section>';
    }
    app.innerHTML =
      '<form id="f" novalidate>' +
      '<section class="card" aria-labelledby="h-s"><h2 id="h-s">Como foi a loja?</h2>' +
      '<div class="who"><span class="mini-av" aria-hidden="true">' + esc(o.initials) + '</span><div><div class="nm">' + esc(o.storeName) + '</div>' +
      '<div class="sb">Pedido ' + esc(o.id) + (o.items ? ' · ' + esc(o.items) : '') + '</div></div></div>' +
      stars('store', S.storeStars, 'Estrelas para a loja') + '</section>' +
      (courierBlock ? '<div style="height:16px"></div>' + courierBlock : '') +
      '<section class="card" style="margin-top:16px" aria-labelledby="h-m"><h2 id="h-m">Queres deixar um comentário? <span style="font-weight:500;color:var(--muted)">(opcional)</span></h2>' +
      '<label for="f-c" style="margin-top:12px">O que correu bem ou mal?</label>' +
      '<textarea id="f-c" maxlength="300" placeholder="Ex.: Chegou quente e a horas."></textarea><div class="cnt" id="cnt">0/300</div>' +
      '<p class="lead" style="margin-top:6px">O comentário aparece na página da loja só com o teu primeiro nome.</p>' +
      '<div id="msg" role="alert" style="margin-top:14px" hidden></div>' +
      '<button class="cta" type="submit" id="send">Enviar avaliação</button></section>' +
      '</form>';
    app.querySelectorAll('.star').forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-k'), v = Number(b.getAttribute('data-v'));
        if (k === 'store') { S.storeStars = v; } else { S.courierStars = v; }
        var em = document.getElementById('msg'); if (em) { em.hidden = true; }
        var row = b.parentNode;
        row.querySelectorAll('.star').forEach(function (x) {
          var on = Number(x.getAttribute('data-v')) <= v;
          x.classList.toggle('on', on); x.setAttribute('aria-checked', String(Number(x.getAttribute('data-v')) === v));
        });
        document.getElementById('t-' + k).textContent = LABEL[v];
      };
    });
    var ta = document.getElementById('f-c'), cnt = document.getElementById('cnt');
    ta.oninput = function () { cnt.textContent = ta.value.length + '/300'; };
    document.getElementById('f').onsubmit = function (e) {
      e.preventDefault();
      if (S.busy) { return; }
      var msg = document.getElementById('msg'), send = document.getElementById('send');
      if (!S.storeStars) { msg.className = 'err'; msg.textContent = 'Escolhe de 1 a 5 estrelas para a loja.'; msg.hidden = false; return; }
      S.busy = true; send.disabled = true; send.textContent = 'A enviar…'; msg.hidden = true;
      G.rpc('submit_review', {
        p_order: o.uuid, p_store_stars: S.storeStars,
        p_courier_stars: o.hasCourier && S.courierStars ? S.courierStars : null,
        p_comment: ta.value.trim() || null
      }).then(function (r) {
        S.busy = false;
        if (!r.ok) {
          send.disabled = false; send.textContent = 'Enviar avaliação';
          // «Já avaliaste…» é uma resposta normal: mostramos o agradecimento
          var t = (r.error || '').toString();
          if (/Já avaliaste/i.test(t)) { message('💜', 'Já avaliaste este pedido', 'Obrigado pela tua opinião!', '/Pedidos.dc.html', 'Voltar aos pedidos'); return; }
          msg.className = 'err'; msg.textContent = t && t.length < 160 ? t : 'Não foi possível enviar. Tenta de novo.'; msg.hidden = false; return;
        }
        if (window.MovaSound) { window.MovaSound.play('success'); }
        message('⭐', 'Obrigado pela tua avaliação!', 'Ajudas outros clientes a escolher bem e as lojas a melhorar.', '/Pedidos.dc.html', 'Voltar aos pedidos');
      });
    };
  }
  function start() {
    var id = orderId();
    if (!id) { message('🧾', 'Escolhe um pedido para avaliar', 'Abre «Os teus pedidos» e toca em «Avaliar este pedido».', '/Pedidos.dc.html', 'Ver os meus pedidos'); return; }
    var o = findOrder(id);
    if (!o) { message('🔎', 'Não encontrámos este pedido', 'Confirma se entraste com a conta com que fizeste a compra.', '/Pedidos.dc.html', 'Ver os meus pedidos'); return; }
    if (o.status !== 'delivered') { message('⏳', 'Ainda não podes avaliar', 'Podes avaliar depois de receberes o pedido.', '/Pedidos.dc.html', 'Ver os meus pedidos'); return; }
    if (o.reviewed) { message('💜', 'Já avaliaste este pedido', 'Obrigado pela tua opinião!', '/Pedidos.dc.html', 'Voltar aos pedidos'); return; }
    draw(o);
  }
  if (M && M.ready) { start(); } else { document.addEventListener('mova:ready', start); }
})();
