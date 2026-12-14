/* MOVA Administração · Preços e margem.
   1) MARGEM GERAL: uma percentagem (lucro + parte do frete) aplicada de uma só vez a todos os produtos, ou só aos de uma loja.
      preço = preço base × (1 + margem/100), arredondado a 50 Kz. O preço base de cada produto fica em public.product_costs (só o administrador vê).
   2) PREÇO INDIVIDUAL: cada produto pode ter o seu preço base e, se quiseres, um preço final fixo à mão (não muda com a margem geral).
   A margem é aplicada no servidor (função apply_margin / set_product_pricing, só administradores). */
(function () {
  'use strict';
  var A = window.MovaAdmin;
  if (!A) { return; }
  var esc = A.esc, api = A.api, toast = A.toast, kz = A.kz;

  function alive(el) { return !!(el && document.body.contains(el)); }
  function num(raw) {
    var t = String(raw == null ? '' : raw).trim().replace(/[\s.]/g, '').replace(',', '.');
    if (!t) { return null; }
    return /^\d{1,9}(\.\d{1,2})?$/.test(t) ? Number(t) : NaN;
  }
  function round50(x) { return Math.round(x / 50) * 50; }
  function costOf(p) { var c = p.product_costs; if (Array.isArray(c)) { c = c[0]; } return c || null; }

  function view(el) {
    var S = { stores: [], rows: [], store: '', q: '', limit: 60, edit: '', busy: false, confirm: false, err: '', profit: 15, delivery: 10, scope: '' };
    el.innerHTML =
      '<div class="mod-head"><div><h2 class="mod-title">Preços e margem</h2>' +
      '<p class="card-sub">Põe uma percentagem em todos os preços de uma só vez (15, 25, 30, 40…). Qualquer produto pode ter depois o seu preço próprio.</p></div></div>' +
      '<div id="pr-body"><p class="card-sub" role="status">A carregar…</p></div>';
    var body = el.querySelector('#pr-body');

    function storeOpts(sel, allLabel) {
      return '<option value=""' + (!sel ? ' selected' : '') + '>' + esc(allLabel) + '</option>' + S.stores.map(function (s) {
        return '<option value="' + esc(s.id) + '"' + (sel === s.id ? ' selected' : '') + '>' + esc(s.name) + '</option>';
      }).join('');
    }
    function rowHtml(p) {
      var c = costOf(p), base = c ? Number(c.base_price) : Number(p.price), m = c ? Number(c.profit_pct) + Number(c.delivery_pct) : 0;
      var open = S.edit === p.id, locked = !!p.price_locked;
      var html = '<div class="pr-row" data-id="' + esc(p.id) + '"><div class="pr-main"><div class="pr-name">' + esc(p.name) + '</div>' +
        '<div class="pr-sub">' + esc((p.stores && p.stores.name) || '') + ' · base ' + kz(base) + ' · margem ' + m + ' %</div></div>' +
        '<span class="tag ' + (locked ? 'tag-off' : 'tag-ok') + '">' + (locked ? 'Preço fixo' : 'Segue a margem') + '</span>' +
        '<span class="pr-price">' + kz(Number(p.price)) + '</span>' +
        '<button class="mini" type="button" data-edit="' + esc(p.id) + '">' + (open ? 'Fechar' : 'Editar') + '</button>';
      if (open) {
        html += '<form class="pr-edit" data-form="' + esc(p.id) + '" novalidate>' +
          '<div class="fld"><label class="gate-label">Preço base (Kz)</label><input class="gate-input" name="base" type="text" inputmode="decimal" maxlength="12" value="' + esc(base) + '"></div>' +
          '<div class="fld"><label class="gate-label">Preço final fixo (Kz)</label><input class="gate-input" name="price" type="text" inputmode="decimal" maxlength="12" value="' + esc(p.price) + '"' + (locked ? '' : ' disabled') + '></div>' +
          '<label class="ap-check"><input type="checkbox" name="locked"' + (locked ? ' checked' : '') + '> <span>Preço fixo (não muda com a margem geral)</span></label>' +
          '<div><button class="btn btn-sm" type="submit">Guardar</button></div></form>';
      }
      return html + '</div>';
    }
    function listHtml() {
      var q = S.q.trim().toLowerCase();
      var rows = S.rows.filter(function (p) { return !q || String(p.name).toLowerCase().indexOf(q) !== -1; });
      var shown = rows.slice(0, S.limit);
      return (shown.length ? shown.map(rowHtml).join('') : '<div class="empty"><p>Nenhum produto encontrado.</p></div>') +
        (rows.length > shown.length ? '<div class="form-actions"><button class="btn btn-sm btn-ghost" type="button" id="pr-more">Ver mais (' + (rows.length - shown.length) + ')</button></div>' : '');
    }
    function paint() {
      var total = Number(S.profit) + Number(S.delivery);
      body.innerHTML =
        '<div class="gate-error form-error" role="alert"' + (S.err ? '' : ' hidden') + '>' + esc(S.err) + '</div>' +
        '<section class="card" aria-labelledby="h-mg"><div class="card-head"><h2 class="card-title" id="h-mg">Margem geral</h2></div>' +
        '<p class="fhint" style="margin-top:0">O preço de venda é o preço base mais esta percentagem. Os produtos com «preço fixo» não mudam.</p>' +
        '<div class="pr-chips" role="group" aria-label="Atalhos">' + [15, 25, 30, 40].map(function (t) { return '<button class="mini" type="button" data-total="' + t + '">' + t + ' %</button>'; }).join('') + '</div>' +
        '<div class="form"><div class="fld"><label class="gate-label" for="pr-profit">Lucro (%)</label><input class="gate-input" id="pr-profit" type="text" inputmode="decimal" maxlength="6" value="' + esc(S.profit) + '"></div>' +
        '<div class="fld"><label class="gate-label" for="pr-del">Parte para o frete (%)</label><input class="gate-input" id="pr-del" type="text" inputmode="decimal" maxlength="6" value="' + esc(S.delivery) + '"></div>' +
        '<div class="fld full"><label class="gate-label" for="pr-scope">Aplicar a</label><select class="gate-input" id="pr-scope">' + storeOpts(S.scope, 'Todas as lojas e produtos') + '</select></div></div>' +
        '<p class="fhint" id="pr-sum">Margem total: <strong>' + total + ' %</strong>. Um produto de base 1.000 Kz passa a ' + kz(round50(1000 * (1 + total / 100))) + '.</p>' +
        '<div class="form-actions"><button class="btn btn-sm" type="button" id="pr-apply"' + (S.busy ? ' disabled' : '') + '>' + (S.confirm ? 'Toca outra vez para confirmar' : 'Aplicar a todos os preços') + '</button></div></section>' +
        '<section class="card" aria-labelledby="h-pp"><div class="card-head"><h2 class="card-title" id="h-pp">Preço de cada produto</h2></div>' +
        '<div class="pr-tools"><input class="gate-input" id="pr-q" type="search" placeholder="Procurar produto" value="' + esc(S.q) + '" aria-label="Procurar produto">' +
        '<select class="gate-input" id="pr-store" aria-label="Loja">' + storeOpts(S.store, 'Todas as lojas') + '</select></div>' +
        '<div id="pr-list">' + listHtml() + '</div></section>';
      wire();
    }
    function repaintList() { var l = body.querySelector('#pr-list'); if (l) { l.innerHTML = listHtml(); wireList(); } }
    function readPct() {
      var p = num(body.querySelector('#pr-profit').value), d = num(body.querySelector('#pr-del').value);
      return { p: p, d: d, ok: p != null && d != null && !isNaN(p) && !isNaN(d) && p >= 0 && d >= 0 && p + d <= 500 };
    }
    function wire() {
      var pi = body.querySelector('#pr-profit'), di = body.querySelector('#pr-del');
      function sum() {
        S.confirm = false; var r = readPct(), t = body.querySelector('#pr-sum'), b = body.querySelector('#pr-apply');
        if (b) { b.textContent = 'Aplicar a todos os preços'; }
        if (t) { t.innerHTML = r.ok ? 'Margem total: <strong>' + (r.p + r.d) + ' %</strong>. Um produto de base 1.000 Kz passa a ' + kz(round50(1000 * (1 + (r.p + r.d) / 100))) + '.' : 'Escreve percentagens válidas (por exemplo 15 e 10).'; }
      }
      pi.oninput = sum; di.oninput = sum;
      body.querySelectorAll('[data-total]').forEach(function (b) {
        b.onclick = function () { var t = Number(b.getAttribute('data-total')), d = Math.min(Number(S.delivery) || 0, t); S.delivery = d; S.profit = t - d; pi.value = S.profit; di.value = S.delivery; sum(); };
      });
      body.querySelector('#pr-scope').onchange = function () { S.scope = this.value; S.confirm = false; };
      body.querySelector('#pr-apply').onclick = apply;
      body.querySelector('#pr-q').oninput = function () { S.q = this.value; S.limit = 60; repaintList(); };
      body.querySelector('#pr-store').onchange = function () { S.store = this.value; S.limit = 60; S.edit = ''; load(); };
      wireList();
    }
    function wireList() {
      body.querySelectorAll('[data-edit]').forEach(function (b) { b.onclick = function () { var id = b.getAttribute('data-edit'); S.edit = S.edit === id ? '' : id; repaintList(); }; });
      body.querySelectorAll('[data-form]').forEach(function (f) {
        var lock = f.elements.locked, pr = f.elements.price;
        lock.onchange = function () { pr.disabled = !lock.checked; };
        f.onsubmit = function (e) { e.preventDefault(); saveOne(f.getAttribute('data-form'), f); };
      });
      var more = body.querySelector('#pr-more'); if (more) { more.onclick = function () { S.limit += 60; repaintList(); }; }
    }
    function apply() {
      if (S.busy) { return; }
      var r = readPct();
      if (!r.ok) { S.err = 'Escreve percentagens válidas (por exemplo 15 e 10).'; paint(); return; }
      if (!S.confirm) { S.confirm = true; S.err = ''; S.profit = r.p; S.delivery = r.d; body.querySelector('#pr-apply').textContent = 'Toca outra vez para confirmar'; return; }
      S.busy = true; S.confirm = false; S.err = ''; S.profit = r.p; S.delivery = r.d; body.querySelector('#pr-apply').disabled = true;
      api('POST', '/rest/v1/rpc/apply_margin', { body: { p_profit: r.p, p_delivery: r.d, p_store: S.scope || null } }).then(function (res) {
        if (!alive(body)) { return; }
        S.busy = false;
        if (res.ok) {
          toast('Margem de ' + (r.p + r.d) + ' % aplicada a ' + res.data + ' produtos.');
          try { localStorage.removeItem('mova.catalog.v5'); } catch (e) { /* sem armazenamento */ }
          load();
        } else { S.err = 'Não foi possível aplicar a margem. ' + (res.error || ''); paint(); }
      });
    }
    function saveOne(id, f) {
      var base = num(f.elements.base.value), locked = f.elements.locked.checked, price = num(f.elements.price.value);
      if (base == null || isNaN(base)) { toast('Escreve o preço base.'); return; }
      if (locked && (price == null || isNaN(price))) { toast('Escreve o preço final fixo.'); return; }
      api('POST', '/rest/v1/rpc/set_product_pricing', { body: { p_product: id, p_base: base, p_price: locked ? price : null, p_locked: locked } }).then(function (res) {
        if (!alive(body)) { return; }
        if (res.ok) {
          toast('Guardado: ' + kz(Number(res.data)) + '.');
          try { localStorage.removeItem('mova.catalog.v5'); } catch (e) { /* sem armazenamento */ }
          S.edit = ''; load(true);
        } else { toast('Não foi possível guardar. ' + (res.error || '')); }
      });
    }
    function load(keep) {
      var url = '/rest/v1/products?select=id,name,price,price_locked,store_id,stores(name),product_costs(base_price,profit_pct,delivery_pct)&order=name.asc&limit=1000' + (S.store ? '&store_id=eq.' + encodeURIComponent(S.store) : '');
      return api('GET', url).then(function (r) {
        if (!alive(body)) { return; }
        if (!r.ok) { body.innerHTML = '<div class="empty"><p>' + esc(r.error || 'Não foi possível carregar os produtos.') + '</p></div>'; return; }
        S.rows = r.data || [];
        if (keep && body.querySelector('#pr-list')) { repaintList(); } else { paint(); }
      });
    }
    api('GET', '/rest/v1/stores?select=id,name,is_house&order=is_house.desc,name.asc&limit=500').then(function (r) {
      if (!alive(body)) { return; }
      S.stores = (r.ok && r.data) || [];
      load();
    });
  }

  A.register('precos', { mount: function (el) { view(el); } });
})();
