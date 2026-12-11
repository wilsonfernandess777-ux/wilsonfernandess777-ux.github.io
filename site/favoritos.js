/* MOVA · Favoritos: lojas e produtos que o cliente guardou com o coração.
   Só mostra o que ainda existe no catálogo; o coração tira o favorito (volta a pôr-se na página da loja ou do produto). */
(function () {
  'use strict';
  var M = window.MOVA, app = document.getElementById('app');
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  var HEART = '<svg width="22" height="22" viewBox="0 0 24 24" fill="#E5233D" stroke="#E5233D" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10.3A4.2 4.2 0 0 1 12 7.5a4.2 4.2 0 0 1 7.5 2.2C19.5 15.4 12 20 12 20Z"/></svg>';
  function thumb(img, text) { return '<span class="ini">' + (img ? '<img src="' + esc(img) + '" alt="" loading="lazy" decoding="async" width="52" height="52">' : esc(text)) + '</span>'; }
  function draw() {
    var stores = M.favorites.stores.map(function (id) { return M.store(id); }).filter(Boolean);
    var prods = M.favorites.products.map(function (id) { return M.product(id); }).filter(Boolean);
    if (!stores.length && !prods.length) {
      app.innerHTML = '<section class="card empty-fav"><img src="/art/vazio.webp" alt="" width="160" height="160"><h2>Ainda sem favoritos</h2><p>Toca no coração numa loja ou num produto para o guardares aqui.</p><a class="cta" href="/">Explorar lojas</a></section>';
      return;
    }
    var html = '';
    if (stores.length) {
      html += '<section class="card" aria-label="Lojas favoritas"><h2>Lojas</h2>' + stores.map(function (s) {
        return '<div class="row"><a class="go" href="' + esc(s.href) + '">' + thumb(s.logo || s.img, s.initials) + '<span class="tx"><span class="nm">' + esc(s.name) + '</span><span class="dt" style="display:block">' +
          esc([s.kind, s.eta, s.byDist ? 'Entrega desde ' + M.kz(s.fee) : (s.fee === 0 ? 'Entrega grátis' : 'Entrega ' + M.kz(s.fee))].filter(Boolean).join(' · ')) + '</span></span></a>' +
          '<button type="button" class="heart" data-kind="store" data-id="' + esc(s.id) + '" aria-label="Tirar ' + esc(s.name) + ' dos favoritos">' + HEART + '</button></div>';
      }).join('') + '</section>';
    }
    if (prods.length) {
      html += '<section class="card" aria-label="Produtos favoritos"><h2>Produtos</h2>' + prods.map(function (p) {
        var st = M.store(p.store);
        return '<div class="row"><a class="go" href="' + esc(p.href) + '">' + thumb(p.img, (p.name || '?').charAt(0).toUpperCase()) + '<span class="tx"><span class="nm">' + esc(p.name) + '</span><span class="dt" style="display:block">' + esc(st ? st.name : '') + '</span><span class="pr" style="display:block">' + M.kz(p.price) + '</span></span></a>' +
          '<button type="button" class="heart" data-kind="product" data-id="' + esc(p.id) + '" aria-label="Tirar ' + esc(p.name) + ' dos favoritos">' + HEART + '</button></div>';
      }).join('') + '</section>';
    }
    app.innerHTML = html;
  }
  app.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('.heart') : null;
    if (!b || b.disabled) { return; }
    b.disabled = true;
    M.toggleFav(b.getAttribute('data-kind'), b.getAttribute('data-id')).then(function (r) {
      if (window.MovaSound && r.ok) { window.MovaSound.play('tap'); }
      draw();
    });
  });
  function start() { draw(); }
  if (M && M.ready) { start(); } else { document.addEventListener('mova:ready', start); }
})();
