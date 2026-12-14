/* MOVA Administração · Entrega e frete.
   1) COMO COBRAR A ENTREGA: cada loja com o seu frete (campo «Taxa de entrega» na ficha da loja) OU o mesmo frete para todas as lojas.
   2) ENTREGA GRÁTIS: a partir de que valor de produtos (por loja) a entrega fica grátis. Cada loja pode ter o seu valor na sua ficha.
   3) POUPE e SUGESTÕES no carrinho: mostrar quanto falta para a entrega grátis e sugerir o produto mais barato da mesma loja que já a dá.
   Tudo é guardado na tabela public.shop_settings (uma só linha). Só o administrador altera; os clientes só leem.
   O servidor (função place_order) aplica estas mesmas regras ao fazer a encomenda. */
(function () {
  'use strict';
  var A = window.MovaAdmin;
  if (!A) { return; }
  var esc = A.esc, api = A.api, toast = A.toast, kz = A.kz;

  function alive(el) { return !!(el && document.body.contains(el)); }
  function parseKz(raw) {
    var t = String(raw == null ? '' : raw).trim().replace(/[\s.]/g, '').replace(',', '.');
    if (!t) { return null; }
    return /^\d{1,9}(\.\d{1,2})?$/.test(t) ? Number(t) : NaN;
  }

  function view(el) {
    var S = { row: null, busy: false, err: '', mode: 'per_store' };
    el.innerHTML =
      '<div class="mod-head"><div><h2 class="mod-title">Entrega e frete</h2>' +
      '<p class="card-sub">Define como cobras a entrega, a partir de quanto ela é grátis e o que o carrinho sugere para os clientes poupar. Aplica-se a todas as lojas.</p></div></div>' +
      '<div id="fr-body"><p class="card-sub" role="status">A carregar…</p></div><div id="fr-multi"></div>';
    var body = el.querySelector('#fr-body'), multi = el.querySelector('#fr-multi');

    function paint() {
      var r = S.row, flat = S.mode === 'flat';
      body.innerHTML =
        '<div class="gate-error form-error" id="fr-err" role="alert"' + (S.err ? '' : ' hidden') + '>' + esc(S.err) + '</div>' +
        '<form id="fr-form" novalidate>' +
        '<section class="card" aria-labelledby="h-mode"><div class="card-head"><h2 class="card-title" id="h-mode">Como cobrar a entrega</h2></div>' +
        '<div class="ap-looks" role="radiogroup" aria-label="Modo de frete">' +
        '<button type="button" class="ap-look' + (!flat ? ' on' : '') + '" role="radio" aria-checked="' + (!flat) + '" data-mode="per_store" id="fr-mode-store"><strong>Cada loja define o seu frete</strong>' +
        '<span>Usa o campo «Taxa de entrega» da ficha de cada loja (em Lojas). Podes ter fretes diferentes.</span></button>' +
        '<button type="button" class="ap-look' + (flat ? ' on' : '') + '" role="radio" aria-checked="' + flat + '" data-mode="flat" id="fr-mode-flat"><strong>O mesmo frete para todas as lojas</strong>' +
        '<span>Todas as lojas cobram o mesmo valor de entrega (o das fichas das lojas fica guardado, mas não se aplica).</span></button></div>' +
        '<div class="fld" style="margin-top:14px"' + (flat ? '' : ' hidden') + ' id="fr-flat-wrap"><label class="gate-label" for="fr-flat">Frete igual para todas (Kz)</label>' +
        '<input class="gate-input" id="fr-flat" type="text" inputmode="decimal" maxlength="12" value="' + esc(r.flat_fee == null ? '0' : r.flat_fee) + '" placeholder="Ex.: 500">' +
        '<p class="fhint">0 = entrega grátis em todas as lojas.</p></div></section>' +

        '<section class="card" aria-labelledby="h-free"><div class="card-head"><h2 class="card-title" id="h-free">Entrega grátis</h2></div>' +
        '<div class="fld"><label class="gate-label" for="fr-free">Grátis a partir de (Kz de produtos, por loja)</label>' +
        '<input class="gate-input" id="fr-free" type="text" inputmode="decimal" maxlength="12" value="' + esc(r.free_from == null ? '' : r.free_from) + '" placeholder="Vazio = sem entrega grátis">' +
        '<p class="fhint">Quando os produtos de uma loja chegam a este valor, a entrega dessa loja fica grátis. Cada loja pode ter o seu próprio valor na sua ficha (em Lojas). O desconto de frete é pago por ti, por isso escolhe um valor que compense.</p></div></section>' +

        '<section class="card" aria-labelledby="h-poupe"><div class="card-head"><h2 class="card-title" id="h-poupe">Poupe e sugestões no carrinho</h2></div>' +
        '<div class="fld full"><label class="ap-check"><input type="checkbox" id="fr-poupe"' + (r.poupe_enabled !== false ? ' checked' : '') + '> <span><b>Cartão «Poupe»</b>: mostra ao cliente quanto falta para a entrega grátis (e quanto poupa).</span></label></div>' +
        '<div class="fld full"><label class="ap-check"><input type="checkbox" id="fr-sug"' + (r.suggestions_enabled !== false ? ' checked' : '') + '> <span><b>Sugestões</b>: propõe produtos da mesma loja. Primeiro o mais barato que já dá a entrega grátis, depois os mais pedidos.</span></label></div>' +
        '<div class="form-actions full"><button class="btn btn-sm" type="submit" id="fr-save"' + (S.busy ? ' disabled' : '') + '>Guardar</button></div></section>' +
        '</form>' +
        '<section class="card" aria-labelledby="h-pre"><div class="card-head"><h2 class="card-title" id="h-pre">Exemplo</h2></div><p class="fhint" id="fr-pre" style="margin-top:0"></p></section>';

      function example() {
        var f = flat ? parseKz(body.querySelector('#fr-flat').value) : null, g = parseKz(body.querySelector('#fr-free').value);
        var fee = flat ? (isNaN(f) || f == null ? 0 : f) : 500;
        var t = (flat ? 'Todas as lojas cobram ' + (fee === 0 ? 'entrega grátis' : kz(fee)) + '.' : 'Exemplo: uma loja com taxa de entrega de ' + kz(fee) + ' (a da sua ficha).');
        if (g && !isNaN(g) && fee > 0) { t += ' Se os produtos chegarem a ' + kz(g) + ', a entrega fica grátis; abaixo disso, o cliente vê «Junta mais X e a entrega fica grátis (poupas ' + kz(fee) + ')».'; }
        body.querySelector('#fr-pre').textContent = t;
      }
      example();
      body.querySelectorAll('[data-mode]').forEach(function (b) {
        b.onclick = function () { S.mode = b.getAttribute('data-mode'); S.row = Object.assign({}, S.row, { flat_fee: readFlat(), free_from: readFree(), poupe_enabled: body.querySelector('#fr-poupe').checked, suggestions_enabled: body.querySelector('#fr-sug').checked }); paint(); };
      });
      ['#fr-flat', '#fr-free'].forEach(function (q) { var n = body.querySelector(q); if (n) { n.oninput = example; } });
      body.querySelector('#fr-form').onsubmit = function (e) { e.preventDefault(); submit(); };
    }
    function readFlat() { var n = body.querySelector('#fr-flat'); var v = n ? parseKz(n.value) : S.row.flat_fee; return (v == null || isNaN(v)) ? (S.row.flat_fee || 0) : v; }
    function readFree() { var n = body.querySelector('#fr-free'); var v = n ? parseKz(n.value) : null; return (v == null || isNaN(v) || v <= 0) ? null : v; }

    function submit() {
      if (S.busy) { return; }
      var flat = S.mode === 'flat', fv = parseKz(body.querySelector('#fr-flat').value), gv = parseKz(body.querySelector('#fr-free').value);
      if (flat && (fv == null || isNaN(fv))) { S.err = 'Escreve o valor do frete igual (por exemplo 500, ou 0 para grátis).'; paint(); return; }
      if (gv != null && (isNaN(gv) || gv <= 0)) { S.err = 'Em «Grátis a partir de» escreve um valor maior que 0, ou deixa vazio.'; paint(); return; }
      var patch = {
        shipping_mode: S.mode, flat_fee: fv == null || isNaN(fv) ? (S.row.flat_fee || 0) : fv, free_from: gv == null ? null : gv,
        poupe_enabled: body.querySelector('#fr-poupe').checked, suggestions_enabled: body.querySelector('#fr-sug').checked
      };
      S.busy = true; S.err = ''; S.row = Object.assign({}, S.row, patch); paint();
      api('PATCH', '/rest/v1/shop_settings?id=eq.true', { body: patch, prefer: 'return=representation' }).then(function (r) {
        if (!alive(body)) { return; }
        S.busy = false;
        if (r.ok && Array.isArray(r.data) && r.data[0]) { S.row = r.data[0]; S.mode = S.row.shipping_mode; paint(); toast('Guardado. O carrinho dos clientes já usa estas regras.'); try { localStorage.removeItem('mova.catalog.v4'); } catch (e) { /* sem armazenamento */ } }
        else { S.err = r.error || 'Não foi possível guardar. Tenta de novo.'; paint(); }
      });
    }

    /* Transporte por loja: define um valor e escolhe as lojas que o usam (cada loja continua a poder ter o seu na ficha). */
    var M = { stores: [], pick: {}, fee: '', busy: false, msg: '' };
    function paintMulti() {
      if (!alive(multi)) { return; }
      var all = M.stores.length > 0 && M.stores.every(function (s) { return M.pick[s.id]; });
      multi.innerHTML = '<section class="card" aria-labelledby="h-mt"><div class="card-head"><h2 class="card-title" id="h-mt">Transporte por loja</h2></div>' +
        '<p class="fhint" style="margin-top:0">Define um valor de transporte e escolhe as lojas que o vão usar. Serve para agrupar lojas com o mesmo frete. Só tem efeito quando o modo é «Cada loja define o seu frete».</p>' +
        '<div class="fld"><label class="gate-label" for="mt-fee">Transporte (Kz)</label><input class="gate-input" id="mt-fee" type="text" inputmode="decimal" maxlength="12" placeholder="Ex.: 900 (0 = grátis)" value="' + esc(M.fee) + '"></div>' +
        '<label class="ap-check" style="margin-top:10px"><input type="checkbox" id="mt-all"' + (all ? ' checked' : '') + '> <span><b>Escolher todas as lojas</b></span></label>' +
        '<div class="pr-stores">' + M.stores.map(function (s) {
          return '<label class="ap-check"><input type="checkbox" data-st="' + esc(s.id) + '"' + (M.pick[s.id] ? ' checked' : '') + '> <span>' + esc(s.name) + ' <span class="fhint" style="margin:0">· ' + (Number(s.delivery_fee) > 0 ? kz(Number(s.delivery_fee)) : 'grátis') + '</span></span></label>';
        }).join('') + '</div>' +
        (M.msg ? '<p class="fhint" role="status">' + esc(M.msg) + '</p>' : '') +
        '<div class="form-actions"><button class="btn btn-sm" type="button" id="mt-apply"' + (M.busy ? ' disabled' : '') + '>Aplicar às lojas escolhidas</button></div></section>';
      multi.querySelector('#mt-fee').oninput = function () { M.fee = this.value; };
      multi.querySelector('#mt-all').onchange = function () { var on = this.checked; M.stores.forEach(function (s) { M.pick[s.id] = on; }); paintMulti(); };
      multi.querySelectorAll('[data-st]').forEach(function (c) { c.onchange = function () { M.pick[c.getAttribute('data-st')] = c.checked; }; });
      multi.querySelector('#mt-apply').onclick = function () {
        var v = parseKz(M.fee), ids = M.stores.filter(function (s) { return M.pick[s.id]; }).map(function (s) { return s.id; });
        if (v == null || isNaN(v)) { M.msg = 'Escreve o valor do transporte (por exemplo 900, ou 0 para grátis).'; paintMulti(); return; }
        if (!ids.length) { M.msg = 'Escolhe pelo menos uma loja.'; paintMulti(); return; }
        M.busy = true; M.msg = ''; paintMulti();
        api('PATCH', '/rest/v1/stores?id=in.(' + ids.map(encodeURIComponent).join(',') + ')', { body: { delivery_fee: v }, prefer: 'return=minimal' }).then(function (r) {
          if (!alive(multi)) { return; }
          M.busy = false;
          if (r.ok) {
            M.stores.forEach(function (s) { if (M.pick[s.id]) { s.delivery_fee = v; } });
            M.msg = 'Feito: ' + ids.length + (ids.length === 1 ? ' loja usa' : ' lojas usam') + ' agora ' + (v === 0 ? 'entrega grátis' : kz(v)) + '.';
            try { localStorage.removeItem('mova.catalog.v4'); } catch (e) { /* sem armazenamento */ }
          } else { M.msg = r.error || 'Não foi possível guardar. Tenta de novo.'; }
          paintMulti();
        });
      };
    }
    api('GET', '/rest/v1/stores?select=id,name,delivery_fee,is_house&is_house=eq.false&order=name.asc&limit=500').then(function (r) {
      if (!alive(multi)) { return; }
      M.stores = (r.ok && r.data) || []; paintMulti();
    });

    api('GET', '/rest/v1/shop_settings?select=shipping_mode,flat_fee,free_from,poupe_enabled,suggestions_enabled&limit=1').then(function (r) {
      if (!alive(body)) { return; }
      var row = r.ok && Array.isArray(r.data) && r.data[0];
      if (!row) { body.innerHTML = '<div class="empty"><p>' + esc(r.error || 'Ainda não foi possível carregar as regras de entrega.') + '</p></div>'; return; }
      S.row = row; S.mode = row.shipping_mode === 'flat' ? 'flat' : 'per_store'; paint();
    });
  }

  A.register('frete', { mount: function (el) { view(el); } });
})();
