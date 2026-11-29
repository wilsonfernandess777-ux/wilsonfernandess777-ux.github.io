/* MOVA Administração · Clientes.
   Lista (mais recentes ou quem mais paga), pesquisa, ficha para editar nome/telemóvel/morada,
   bloquear/desbloquear a conta e remover (só quando o cliente ainda não tem encomendas).
   Quem manda é o Supabase: as funções admin_customers / admin_update_customer verificam que quem chama é administrador,
   e a Edge Function "admin-users" (a única que usa a chave de serviço, que nunca está neste código) faz o bloqueio e a remoção. */
(function () {
  'use strict';
  var A = window.MovaAdmin;
  if (!A) { return; }
  var esc = A.esc, ic = A.ic, kz = A.kz, api = A.api, toast = A.toast;
  var S = { q: '', sort: 'recent' }, timer = null;
  var ORDER_ST = { pending: 'Pendente', preparing: 'Em preparação', on_the_way: 'A caminho', delivered: 'Entregue', cancelled: 'Cancelada' };
  var FN_ERR = {
    has_orders: function (d) { return 'Este cliente tem ' + (d.orders || 'várias') + ' encomenda(s). Para não perder o histórico não pode ser removido: bloqueia a conta.'; },
    target_is_admin: function () { return 'Esta conta é de administrador e não pode ser alterada aqui.'; },
    not_customer: function () { return 'Cliente não encontrado.'; },
    forbidden: function () { return 'Sem permissão para esta ação.'; },
    unauthorized: function () { return 'A sessão terminou. Entra de novo.'; }
  };

  function alive(el) { return !!(el && document.body.contains(el)); }
  function isId(s) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s)); }
  function two(n) { return ('0' + n).slice(-2); }
  function fmtDate(iso) {
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '—' : two(d.getDate()) + '/' + two(d.getMonth() + 1) + '/' + d.getFullYear();
  }
  function initials(name) {
    var p = String(name || '').trim().split(/\s+/).filter(Boolean);
    return ((p[0] || '?').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase();
  }
  function avatar(c, big) {
    var u = A.avatarUrl(c.avatar_path), cls = 'avatar' + (big ? ' avatar-lg' : '');
    return u ? '<span class="' + cls + '"><img src="' + esc(u) + '" alt="" loading="lazy" decoding="async"></span>' : '<span class="' + cls + '" aria-hidden="true">' + esc(initials(c.full_name)) + '</span>';
  }
  function title(c) { return c.full_name || c.phone || c.email || 'Cliente'; }
  function hasGeo(c) { return c.delivery_lat != null && c.delivery_lng != null; }
  function mapUrl(lat, lng) { return 'https://www.google.com/maps?q=' + encodeURIComponent(lat + ',' + lng); }
  function fmtWhen(iso) {
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '' : two(d.getDate()) + '/' + two(d.getMonth() + 1) + '/' + d.getFullYear() + ' às ' + two(d.getHours()) + ':' + two(d.getMinutes());
  }
  function head(sub) {
    return '<div class="mod-head"><div><h2 class="mod-title">Clientes</h2><p class="card-sub">' + esc(sub) + '</p></div></div>';
  }
  function fnCall(action, id) {
    return api('POST', '/functions/v1/admin-users', { body: { action: action, user_id: id } }).then(function (r) {
      if (r.ok && r.data && r.data.ok) { return { ok: true, data: r.data }; }
      var code = r.data && r.data.error, f = FN_ERR[code];
      return { ok: false, error: f ? f(r.data || {}) : (r.error || 'Não foi possível concluir agora. Tenta de novo dentro de instantes.') };
    });
  }

  /* ---------------------------------------------------------------- lista */
  function listView(el) {
    el.innerHTML = head('Quem se registou na MOVA, quanto já pagou e o estado da conta.') +
      '<div class="toolbar"><div class="seg" role="group" aria-label="Ordenar"><button class="mini" type="button" data-sort="recent" aria-pressed="' + (S.sort === 'recent') + '">Mais recentes</button>' +
      '<button class="mini" type="button" data-sort="top" aria-pressed="' + (S.sort === 'top') + '">' + ic('star', 16) + 'Quem mais paga</button></div>' +
      '<input class="gate-input" id="cq" type="search" placeholder="Pesquisar por nome ou telemóvel" aria-label="Pesquisar clientes" value="' + esc(S.q) + '"></div>' +
      '<ul class="lst" id="clst"><li class="card mod-state" role="status">A carregar…</li></ul><p class="mod-count" id="ccnt" role="status"></p>';
    var items = [];
    function paint() {
      var box = el.querySelector('#clst');
      if (!items.length) {
        box.innerHTML = '<li class="card mod-state">' + (S.q ? 'Nenhum cliente encontrado para esta pesquisa.' : 'Ainda não há clientes registados.') + '</li>';
      } else {
        box.innerHTML = items.map(function (c, i) {
          var meta = [c.phone ? '<a href="tel:' + esc(String(c.phone).replace(/[^\d+]/g, '')) + '">' + esc(c.phone) + '</a>' : '', 'Desde ' + esc(fmtDate(c.created_at)),
            c.last_order_at ? 'Última encomenda ' + esc(fmtDate(c.last_order_at)) : 'Sem encomendas'].filter(Boolean).join(' · ');
          return '<li class="li" data-id="' + esc(c.id) + '"><div class="li-thumb">' + avatar(c) + '</div><div class="li-body"><div class="li-title">' +
            (S.sort === 'top' && Number(c.paid_total) > 0 ? '<span class="top-rank">' + (i + 1) + '</span> ' : '') + esc(title(c)) + '</div><div class="li-meta">' + meta + '</div>' +
            '<div class="li-tags"><span class="tag tag-ok">' + esc(A.int(c.orders_count)) + (Number(c.orders_count) === 1 ? ' encomenda' : ' encomendas') + '</span>' +
            '<span class="tag">Pagou ' + esc(kz(Number(c.paid_total))) + '</span>' + (hasGeo(c) ? '<span class="tag">' + ic('pin', 14) + 'GPS</span>' : '') + (c.blocked ? '<span class="tag tag-off">Bloqueado</span>' : '') + '</div></div>' +
            '<div class="li-act"><a class="mini" href="#clientes/' + esc(c.id) + '">' + ic('edit', 16) + 'Ver / editar</a>' +
            (c.blocked ? '' : '<a class="mini" href="#notificacoes/' + esc(c.id) + '">' + ic('bell', 16) + 'Notificar</a>') +
            '<button class="mini" type="button" data-block="' + esc(c.id) + '">' + (c.blocked ? ic('lock-open', 16) + 'Desbloquear' : ic('ban', 16) + 'Bloquear') + '</button>' +
            '<button class="mini mini-danger" type="button" data-remove="' + esc(c.id) + '">' + ic('trash', 16) + 'Remover</button></div></li>';
        }).join('');
      }
      el.querySelector('#ccnt').textContent = items.length + (items.length === 1 ? ' cliente' : ' clientes') + (items.length >= 200 ? ' (os 200 primeiros)' : '');
    }
    function load() {
      api('POST', '/rest/v1/rpc/admin_customers', { body: { p_search: S.q || null, p_sort: S.sort, p_limit: 200, p_offset: 0 } }).then(function (r) {
        if (!alive(el)) { return; }
        if (!r.ok) { el.querySelector('#clst').innerHTML = '<li class="card mod-state"><p class="mod-err">' + esc(r.error || 'Não foi possível carregar os clientes.') + '</p><button class="btn btn-sm" type="button" data-retry>Tentar de novo</button></li>'; return; }
        items = Array.isArray(r.data) ? r.data : [];
        paint();
      });
    }
    el.querySelector('#cq').oninput = function () {
      var v = this.value; window.clearTimeout(timer);
      timer = window.setTimeout(function () { S.q = v.trim(); load(); }, 300);
    };
    el.querySelector('.seg').onclick = function (e) {
      var b = e.target.closest ? e.target.closest('[data-sort]') : null;
      if (!b) { return; }
      S.sort = b.getAttribute('data-sort');
      Array.prototype.forEach.call(el.querySelectorAll('[data-sort]'), function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      load();
    };
    el.querySelector('#clst').onclick = function (e) {
      if (e.target.closest && e.target.closest('[data-retry]')) { load(); return; }
      var rm = e.target.closest ? e.target.closest('[data-remove],[data-remove-yes],[data-remove-no]') : null, bl = e.target.closest ? e.target.closest('[data-block]') : null;
      if (bl) {
        if (bl.disabled) { return; }
        var cid = bl.getAttribute('data-block'), c = items.filter(function (x) { return x.id === cid; })[0];
        if (!c) { return; }
        bl.disabled = true;
        fnCall(c.blocked ? 'unblock' : 'block', cid).then(function (res) {
          if (!alive(el)) { return; }
          if (!res.ok) { bl.disabled = false; toast(res.error); return; }
          c.blocked = !c.blocked;
          toast(c.blocked ? 'Conta bloqueada: este cliente já não consegue entrar.' : 'Conta desbloqueada.');
          var pos = window.pageYOffset; paint(); window.scrollTo(0, pos);
        });
        return;
      }
      if (!rm) { return; }
      var li = rm.closest('li'), act = li.querySelector('.li-act'), rid = rm.getAttribute('data-remove') || rm.getAttribute('data-remove-yes') || rm.getAttribute('data-remove-no');
      var it = items.filter(function (x) { return x.id === rid; })[0];
      if (!it) { return; }
      if (rm.hasAttribute('data-remove')) {
        li.setAttribute('data-act-html', act.innerHTML);
        act.innerHTML = '<span class="rm-ask">Remover «' + esc(title(it)) + '» e os seus dados pessoais? Não se pode desfazer.</span><button class="mini mini-danger" type="button" data-remove-yes="' + rid + '">Sim, remover</button><button class="mini" type="button" data-remove-no="' + rid + '">Não</button>';
        act.querySelector('[data-remove-no]').focus();
      } else if (rm.hasAttribute('data-remove-no')) {
        act.innerHTML = li.getAttribute('data-act-html') || '';
      } else {
        act.querySelectorAll('button').forEach(function (x) { x.disabled = true; });
        fnCall('delete', rid).then(function (res) {
          if (!alive(el)) { return; }
          if (!res.ok) { act.innerHTML = li.getAttribute('data-act-html') || ''; toast(res.error); return; }
          items.splice(items.indexOf(it), 1); toast('Cliente removido.');
          var pos = window.pageYOffset; paint(); window.scrollTo(0, pos);
        });
      }
    };
    load();
  }

  /* ---------------------------------------------------------------- ficha do cliente */
  function detailView(el, id) {
    if (!isId(id)) { el.innerHTML = '<a class="back" href="#clientes">' + ic('arrow', 18) + 'Voltar aos clientes</a><div class="card mod-state">Cliente não encontrado.</div>'; return; }
    el.innerHTML = '<div class="card mod-state" role="status">A carregar…</div>';
    Promise.all([
      api('POST', '/rest/v1/rpc/admin_customers', { body: { p_search: null, p_sort: 'recent', p_limit: 500, p_offset: 0 } }),
      api('GET', '/rest/v1/orders?select=id,code,total,status,created_at&customer_id=eq.' + encodeURIComponent(id) + '&order=created_at.desc&limit=10')
    ]).then(function (res) {
      if (!alive(el)) { return; }
      var all = res[0].ok && Array.isArray(res[0].data) ? res[0].data : null;
      if (!all) { el.innerHTML = '<a class="back" href="#clientes">' + ic('arrow', 18) + 'Voltar aos clientes</a><div class="card mod-state"><p class="mod-err">' + esc(res[0].error || 'Não foi possível carregar o cliente.') + '</p></div>'; return; }
      var c = all.filter(function (x) { return x.id === id; })[0];
      if (!c) { el.innerHTML = '<a class="back" href="#clientes">' + ic('arrow', 18) + 'Voltar aos clientes</a><div class="card mod-state">Este cliente já não existe.</div>'; return; }
      drawDetail(el, c, res[1].ok && Array.isArray(res[1].data) ? res[1].data : []);
    });
  }
  function geoBlock(c) {
    var out = '<div class="kv"><span>Ponto de referência</span><strong>' + (c.delivery_reference ? esc(c.delivery_reference) : '<span class="muted">Ainda não indicou</span>') + '</strong></div>';
    if (hasGeo(c)) {
      out += '<div class="kv"><span>Localização</span><strong>' + esc(Number(c.delivery_lat).toFixed(5)) + ', ' + esc(Number(c.delivery_lng).toFixed(5)) +
        (c.delivery_accuracy_m != null ? ' <span class="muted">(precisão de cerca de ' + esc(c.delivery_accuracy_m) + ' m)</span>' : '') + '</strong></div>' +
        (c.delivery_updated_at ? '<div class="kv"><span>Atualizada</span><strong>' + esc(fmtWhen(c.delivery_updated_at)) + '</strong></div>' : '') +
        '<div class="form-actions"><a class="btn btn-sm" href="' + esc(mapUrl(c.delivery_lat, c.delivery_lng)) + '" target="_blank" rel="noopener noreferrer">' + ic('pin', 18) + 'Abrir no mapa</a></div>';
    } else {
      out += '<p class="muted">Este cliente ainda não autorizou a localização. Quando autorizar (cartão «Onde entregamos» ou no Perfil), aparece aqui.</p>';
    }
    return out;
  }
  function drawDetail(el, c, orders) {
    var rows = orders.length ? '<ul class="items">' + orders.map(function (o) {
      return '<li><div><div class="it-name"><a href="#encomendas/' + esc(o.id) + '">' + esc(o.code) + '</a></div><div class="it-note">' + esc(fmtDate(o.created_at)) + ' · ' + esc(ORDER_ST[o.status] || o.status) + '</div></div><div class="num it-val">' + esc(kz(Number(o.total))) + '</div></li>';
    }).join('') + '</ul>' : '<p class="muted">Este cliente ainda não fez encomendas.</p>';
    el.innerHTML = '<a class="back" href="#clientes">' + ic('arrow', 18) + 'Voltar aos clientes</a>' +
      '<section class="card" aria-labelledby="h-c"><div class="card-head"><div class="cust-head">' + avatar(c, true) + '<div><h2 class="card-title" id="h-c">' + esc(title(c)) + '</h2>' +
      '<p class="card-sub">Cliente desde ' + esc(fmtDate(c.created_at)) + (c.blocked ? ' · <strong>conta bloqueada</strong>' : '') + '</p></div></div></div>' +
      '<div class="stats3"><div class="stat"><div class="stat-l">Encomendas</div><div class="stat-v">' + esc(A.int(c.orders_count)) + '</div></div>' +
      '<div class="stat"><div class="stat-l">Total pago</div><div class="stat-v">' + esc(kz(Number(c.paid_total))) + '</div></div>' +
      '<div class="stat"><div class="stat-l">Última encomenda</div><div class="stat-v">' + (c.last_order_at ? esc(fmtDate(c.last_order_at)) : '—') + '</div></div></div>' +
      '<form class="form" id="cf" novalidate><div class="gate-error form-error" id="cf-err" role="alert" hidden></div>' +
      '<div class="fld"><label class="gate-label" for="cf-name">Nome</label><input class="gate-input" id="cf-name" type="text" maxlength="100" value="' + esc(c.full_name || '') + '"></div>' +
      '<div class="fld"><label class="gate-label" for="cf-phone">Telemóvel (é com ele que o cliente entra)</label><input class="gate-input" id="cf-phone" type="tel" inputmode="tel" maxlength="20" value="' + esc(c.phone || '') + '"></div>' +
      '<div class="fld full"><label class="gate-label" for="cf-addr">Morada</label><input class="gate-input" id="cf-addr" type="text" maxlength="300" value="' + esc(c.address || '') + '"></div>' +
      '<div class="form-actions"><button class="btn gate-btn-inline" type="submit" id="cf-save">Guardar alterações</button><a class="btn btn-ghost" href="#clientes">Voltar</a></div></form></section>' +
      '<section class="card" aria-labelledby="h-gps"><div class="card-head"><div><h2 class="card-title" id="h-gps">Onde entregamos (GPS)</h2>' +
      '<p class="card-sub">O que o cliente autorizou e indicou. Só serve para a entrega; é um único ponto, não há seguimento.</p></div></div>' + geoBlock(c) + '</section>' +
      '<section class="card" aria-labelledby="h-co"><div class="card-head"><h2 class="card-title" id="h-co">Últimas encomendas</h2></div>' + rows + '</section>';
    var form = el.querySelector('#cf'), err = el.querySelector('#cf-err'), save = el.querySelector('#cf-save');
    form.onsubmit = function (e) {
      e.preventDefault();
      var phone = el.querySelector('#cf-phone').value.trim();
      if (!/^[+\d][\d\s()-]{7,19}$/.test(phone)) { err.textContent = 'Escreve um número de telemóvel válido (por exemplo 923 000 000).'; err.hidden = false; return; }
      err.hidden = true; save.disabled = true; save.textContent = 'A guardar…';
      api('POST', '/rest/v1/rpc/admin_update_customer', { body: { p_id: c.id, p_name: el.querySelector('#cf-name').value, p_phone: phone, p_address: el.querySelector('#cf-addr').value } }).then(function (r) {
        if (!alive(el)) { return; }
        save.disabled = false; save.textContent = 'Guardar alterações';
        if (!r.ok) { err.textContent = r.error || 'Não foi possível guardar.'; err.hidden = false; err.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
        toast('Dados do cliente guardados.'); A.go('clientes');
      });
    };
  }

  A.register('clientes', { mount: function (el, sub) { if (sub) { detailView(el, sub); } else { listView(el); } } });
})();
