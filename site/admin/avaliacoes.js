/* MOVA Administração · Avaliações.
   Mostra as avaliações REAIS que os clientes deixaram depois de receber o pedido (estrelas para a loja e para o entregador + comentário).
   O administrador não escreve nem edita avaliações: só pode ler e apagar comentários impróprios.
   (Os números «mostrados» de cada loja/entregador editam-se nas fichas de Lojas e Entregadores.)
   Quem manda é o Supabase: só administradores leem todas as avaliações e só eles as apagam (RLS). */
(function () {
  'use strict';
  var A = window.MovaAdmin;
  if (!A) { return; }
  var esc = A.esc, ic = A.ic, api = A.api, toast = A.toast;
  var S = { f: 'all' };
  var FILTERS = [['all', 'Todas', ''], ['text', 'Com comentário', '&comment=not.is.null'], ['low', '1 e 2 estrelas', '&store_stars=lte.2']];

  function alive(el) { return !!(el && document.body.contains(el)); }
  function two(n) { return ('0' + n).slice(-2); }
  function fmtWhen(iso) {
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '' : two(d.getDate()) + '/' + two(d.getMonth() + 1) + '/' + d.getFullYear() + ' às ' + two(d.getHours()) + ':' + two(d.getMinutes());
  }
  function stars(n) { n = Number(n) || 0; return '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n); }
  function one(x) { return Array.isArray(x) ? x[0] : x; }

  function view(el) {
    el.innerHTML =
      '<div class="mod-head"><div><h2 class="mod-title">Avaliações</h2>' +
      '<p class="card-sub">O que os clientes dizem depois de receberem o pedido. São avaliações verdadeiras: só quem recebeu o pedido pode avaliar, uma vez por pedido.</p></div></div>' +
      '<div class="toolbar"><div class="fchips" role="group" aria-label="Filtrar">' +
      FILTERS.map(function (f) { return '<button class="fchip" type="button" data-f="' + f[0] + '" aria-pressed="' + (S.f === f[0]) + '">' + f[1] + '</button>'; }).join('') + '</div></div>' +
      '<ul class="lst" id="rvl"><li class="card mod-state" role="status">A carregar…</li></ul><p class="mod-count" id="rvc" role="status"></p>';
    var items = [];

    function paint() {
      var box = el.querySelector('#rvl');
      if (!items.length) {
        box.innerHTML = '<li class="card mod-state">' + (S.f === 'all' ? 'Ainda não há avaliações. Aparecem aqui quando os clientes avaliarem os pedidos recebidos.' : 'Nenhuma avaliação neste filtro.') + '</li>';
      } else {
        box.innerHTML = items.map(function (r) {
          var cu = one(r.customers) || {}, st = one(r.stores) || {}, co = one(r.couriers) || {}, od = one(r.orders) || {};
          var meta = [od.code ? 'Pedido ' + esc(od.code) : '', esc(cu.full_name || 'Cliente'), esc(fmtWhen(r.created_at))].filter(Boolean).join(' · ');
          return '<li class="li" data-id="' + esc(r.id) + '"><div class="li-body"><div class="li-title">' + esc(st.name || 'Loja') + ' · <span style="color:#B7791F" aria-label="' + r.store_stars + ' de 5 estrelas">' + stars(r.store_stars) + '</span></div>' +
            '<div class="li-meta">' + meta + '</div>' +
            (r.courier_stars ? '<div class="li-meta">Entregador ' + esc(co.full_name || '') + ': <span style="color:#B7791F" aria-label="' + r.courier_stars + ' de 5 estrelas">' + stars(r.courier_stars) + '</span></div>' : '') +
            (r.comment ? '<p style="margin:8px 0 0;font-size:14px;line-height:1.5;overflow-wrap:anywhere">«' + esc(r.comment) + '»</p>' : '') + '</div>' +
            '<div class="li-act"><button class="mini mini-danger" type="button" data-del="' + esc(r.id) + '">' + ic('trash', 16) + 'Apagar</button></div></li>';
        }).join('');
      }
      el.querySelector('#rvc').textContent = items.length + (items.length === 1 ? ' avaliação' : ' avaliações') + (items.length >= 200 ? ' (as 200 mais recentes)' : '');
    }
    function load() {
      var q = FILTERS.filter(function (f) { return f[0] === S.f; })[0][2];
      api('GET', '/rest/v1/reviews?select=id,store_stars,courier_stars,comment,created_at,stores(name),couriers(full_name),customers(full_name),orders(code)&order=created_at.desc&limit=200' + q).then(function (r) {
        if (!alive(el)) { return; }
        if (!r.ok) {
          el.querySelector('#rvl').innerHTML = '<li class="card mod-state"><p class="mod-err">' + esc(r.error || 'Não foi possível carregar as avaliações.') + '</p><button class="btn btn-sm" type="button" data-retry>Tentar de novo</button></li>';
          return;
        }
        items = Array.isArray(r.data) ? r.data : [];
        paint();
      });
    }
    el.querySelector('.fchips').onclick = function (e) {
      var b = e.target.closest ? e.target.closest('[data-f]') : null;
      if (!b) { return; }
      S.f = b.getAttribute('data-f');
      Array.prototype.forEach.call(el.querySelectorAll('[data-f]'), function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      load();
    };
    el.querySelector('#rvl').onclick = function (e) {
      if (e.target.closest && e.target.closest('[data-retry]')) { load(); return; }
      var b = e.target.closest ? e.target.closest('[data-del],[data-del-yes],[data-del-no]') : null;
      if (!b) { return; }
      var li = b.closest('li'), act = li.querySelector('.li-act'), id = b.getAttribute('data-del') || b.getAttribute('data-del-yes') || b.getAttribute('data-del-no');
      var it = items.filter(function (x) { return x.id === id; })[0];
      if (!it) { return; }
      if (b.hasAttribute('data-del')) {
        li.setAttribute('data-act-html', act.innerHTML);
        act.innerHTML = '<span class="rm-ask">Apagar esta avaliação? A nota deixa de contar e o cliente poderá avaliar de novo. Não se pode desfazer.</span>' +
          '<button class="mini mini-danger" type="button" data-del-yes="' + esc(id) + '">Sim, apagar</button><button class="mini" type="button" data-del-no="' + esc(id) + '">Não</button>';
        act.querySelector('[data-del-no]').focus();
      } else if (b.hasAttribute('data-del-no')) {
        act.innerHTML = li.getAttribute('data-act-html') || '';
      } else {
        act.querySelectorAll('button').forEach(function (x) { x.disabled = true; });
        api('DELETE', '/rest/v1/reviews?id=eq.' + encodeURIComponent(id), { prefer: 'return=representation' }).then(function (r) {
          if (!alive(el)) { return; }
          if (!r.ok || !Array.isArray(r.data) || !r.data.length) { act.innerHTML = li.getAttribute('data-act-html') || ''; toast((r && r.error) || 'Não foi possível apagar. Tenta de novo.'); return; }
          items.splice(items.indexOf(it), 1); toast('Avaliação apagada.');
          var pos = window.pageYOffset; paint(); window.scrollTo(0, pos);
        });
      }
    };
    load();
  }

  A.register('avaliacoes', { mount: function (el) { view(el); } });
})();
