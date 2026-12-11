/* MOVA · Finalizar compra.
   1) Compra curta: localização exata (GPS, opcional), ponto de referência, nome e telemóvel (ficam guardados para a próxima vez).
      Ao tocar em "Pagar" abre uma folha para escolher Multicaixa Express ou Pagamento por Referência.
   2) A localização (GPS) é pedida UMA vez, só quando o cliente toca no botão, e serve apenas para o entregador
      saber onde entregar: guardamos uma única coordenada na encomenda. Não há seguimento nem localização contínua.
   3) O servidor (função place_order) confirma produtos, calcula preços e cria as encomendas. Aqui nada se calcula "à confiança".
   4) Pagamento manual: o cliente vê onde pagar, envia o comprovativo (foto ou PDF) e a MOVA confirma.
   Modo "?compra=<id>": volta ao pagamento de uma compra já feita (por exemplo, para enviar o comprovativo mais tarde). */
(function () {
  'use strict';

  var G = window.MovaCustomer;
  var M = window.MOVA;
  var app = document.getElementById('app');
  var titleEl = document.getElementById('title');
  var stepsEl = document.getElementById('steps');
  var backEl = document.getElementById('back');
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var REQ_KEY = 'mova.checkout.key';
  var geo = null;
  var submitting = false;
  var COUPON_KEY = 'mova.coupon.v1';
  var coupon = null;   // { code, title, discount } — só vale depois de o servidor confirmar
  var tot = { gs: [], sub: 0, fees: 0 };

  // Abre já a ligação segura ao servidor (poupa a espera no momento de pagar).
  try {
    var cfg = window.MOVA_CONFIG;
    if (cfg && cfg.supabaseUrl) { var pc = document.createElement('link'); pc.rel = 'preconnect'; pc.href = cfg.supabaseUrl; pc.crossOrigin = 'anonymous'; document.head.appendChild(pc); }
  } catch (e) { /* nada */ }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(id) { return document.getElementById(id); }
  function uuid() {
    if (window.crypto && window.crypto.randomUUID) { return window.crypto.randomUUID(); }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.floor(Math.random() * 16);
      return (c === 'x' ? r : (r & 3) | 8).toString(16);
    });
  }
  function requestKey() {
    try {
      var k = window.sessionStorage.getItem(REQ_KEY);
      if (!k) { k = uuid(); window.sessionStorage.setItem(REQ_KEY, k); }
      return k;
    } catch (e) { return uuid(); }
  }
  function clearRequestKey() {
    try { window.sessionStorage.removeItem(REQ_KEY); } catch (e) { /* sem armazenamento */ }
  }
  function head(title, steps, backHref) {
    titleEl.textContent = title;
    stepsEl.textContent = steps;
    backEl.setAttribute('href', backHref);
    window.scrollTo(0, 0);
  }
  function netMsg(r) {
    if (r && (r.error === 'network' || r.status === 0)) { return 'Sem ligação ao servidor. Verifica a internet e tenta de novo.'; }
    return (r && r.error) || 'Algo correu mal. Tenta de novo.';
  }

  /* ------------------------------------------------------------------ carrinho agrupado por loja */
  function groups() {
    var out = [], idx = {};
    M.cart.forEach(function (l) {
      var p = M.product(l.pid);
      var st = p && M.store(p.store);
      if (!st) { return; }
      if (!(st.id in idx)) { idx[st.id] = out.length; out.push({ store: st, lines: [], sub: 0 }); }
      var g = out[idx[st.id]];
      g.lines.push({ l: l, p: p });
      g.sub += l.unit * l.qty;
    });
    return out;
  }

  function sound(name) { if (window.MovaSound) { window.MovaSound.play(name); } }
  var pollTimer = null;
  var lastOrders = null;   // compra que está no ecrã (para atualizar já, sem voltar a ler)
  function stopPoll() { if (pollTimer) { window.clearInterval(pollTimer); pollTimer = null; } }

  /* ------------------------------------------------------------------ cupões de desconto (sem escrever códigos) */
  function savedCode() { try { return window.sessionStorage.getItem(COUPON_KEY) || ''; } catch (e) { return ''; } }
  function saveCode(code) {
    try { if (code) { window.sessionStorage.setItem(COUPON_KEY, code); } else { window.sessionStorage.removeItem(COUPON_KEY); } } catch (e) { /* sem armazenamento */ }
  }
  function currentTotal() { return Math.max(0, tot.sub + tot.fees - (coupon ? coupon.discount : 0)); }
  /* Pergunta ao servidor se o cupão vale para este carrinho (o servidor volta a conferir ao encomendar). */
  function checkCoupon(code, gs) {
    var stores = gs.map(function (g) { return { store_id: g.store.id, subtotal: g.sub }; });
    return G.rpc('check_coupon', { p_code: code, p_stores: stores }).then(function (r) {
      if (!r.ok) { return { ok: false, error: netMsg(r) }; }
      if (!r.data || r.data.ok !== true) { return { ok: false, error: String((r.data && r.data.error) || 'Este cupão não é válido.').replace(/código/g, 'cupão'), rejected: true }; }
      return { ok: true, coupon: { code: r.data.code, title: r.data.title || '', discount: Number(r.data.discount) || 0 } };
    });
  }
  var avail = [];      // cupões que ESTE cliente pode usar (vêm do servidor: my_coupons)
  var cpNote = null;   // { text, kind } mensagem junto dos cupões
  function couponMsg(text, kind) {
    cpNote = text ? { text: text, kind: kind || '' } : null;
    var m = $('cp-msg');
    if (!m) { return; }
    m.textContent = text || '';
    m.className = 'cp-msg' + (kind ? ' ' + kind : '');
    m.hidden = !text;
  }
  function cpDay(iso) {   // o cupão acaba no fim do último dia: mostramos esse dia
    var d = new Date(Date.parse(iso) - 1000);
    return isNaN(d.getTime()) ? '' : ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2);
  }
  function cpBig(c) { return c.kind === 'percent' ? Number(c.value) + '%' : M.kz(c.value); }
  function cpCond(c) {
    var t = [];
    if (c.kind === 'percent' && Number(c.max_discount) > 0) { t.push('desconto até ' + M.kz(c.max_discount)); }
    if (Number(c.min_order) > 0) { t.push('compras desde ' + M.kz(c.min_order)); }
    t.push(c.store_name ? 'só na loja ' + c.store_name : 'em todas as lojas');
    if (c.ends_at) { t.push('até ' + cpDay(c.ends_at)); }
    return t.join(' · ');
  }
  /* Cartões grandes dos cupões disponíveis: o cliente só toca em «Usar cupão» (não escreve nenhum código). */
  function drawCoupons() {
    var cp = $('cp');
    if (!cp) { return; }
    var list = avail.slice();
    if (coupon && !list.some(function (c) { return c.code === coupon.code; })) {
      list.unshift({ code: coupon.code, title: coupon.title, kind: '', value: 0, ok: true, discount: coupon.discount, applied: true });
    }
    if (!list.length) { cp.innerHTML = ''; return; }
    var html = '<div class="cp-h"><span>Cupões para ti</span><small>' + list.length + (list.length === 1 ? ' disponível' : ' disponíveis') + '</small></div>';
    list.forEach(function (c) {
      var on = !!(coupon && coupon.code === c.code), can = on || c.ok !== false;
      var disc = on ? coupon.discount : Number(c.discount) || 0;
      html += '<div class="cp-card' + (on ? ' on' : '') + (can ? '' : ' off') + '">' +
        '<div class="cp-val"><b>' + (c.kind ? esc(cpBig(c)) : '✓') + '</b><span>' + (c.kind ? 'desconto' : 'cupão') + '</span></div>' +
        '<div class="cp-main"><span class="cp-lbl">Cupão disponível</span><strong class="cp-name">' + esc(c.title || 'Desconto MOVA') + '</strong>' +
        (c.kind ? '<span class="cp-cond">' + esc(cpCond(c)) + '</span>' : '') +
        (on ? '<span class="cp-save">Aplicado · poupas ' + M.kz(disc) + ' nesta compra</span>'
          : can && disc > 0 ? '<span class="cp-save">Poupas ' + M.kz(disc) + ' nesta compra</span>'
          : !can && c.reason ? '<span class="cp-why">' + esc(c.reason) + '</span>' : '') + '</div>' +
        '<button type="button" class="cp-use" data-use="' + esc(c.code) + '"' + (can ? '' : ' disabled') + '>' + (on ? 'Remover cupão' : 'Usar cupão') + '</button></div>';
    });
    html += '<p class="cp-msg' + (cpNote && cpNote.kind ? ' ' + cpNote.kind : '') + '" id="cp-msg" role="status"' + (cpNote ? '' : ' hidden') + '>' + (cpNote ? esc(cpNote.text) : '') + '</p>';
    cp.innerHTML = html;
  }
  function useCoupon(code, btn) {
    if (coupon && coupon.code === code) { coupon = null; saveCode(''); couponMsg('', ''); drawTotals(); sound('tap'); return; }
    if (btn) { btn.disabled = true; btn.textContent = 'A aplicar…'; }
    couponMsg('', '');
    checkCoupon(code, tot.gs).then(function (res) {
      if (!res.ok) { couponMsg(res.error, 'err'); sound('error'); drawCoupons(); if (res.rejected) { loadAvail(tot.gs); } return; }
      coupon = res.coupon; saveCode(coupon.code); drawTotals(); sound('success');
    });
  }
  /* Totais (com o desconto, se houver) e o botão de pagar. Não mexe nos campos do formulário. */
  function drawTotals() {
    var box = $('tot');
    if (!box) { return; }
    var d = coupon ? coupon.discount : 0;
    box.innerHTML = '<div class="row"><span>Produtos</span><span>' + M.kz(tot.sub) + '</span></div>' +
      '<div class="row"><span>Taxa de entrega</span><span>' + (tot.fees === 0 ? 'Grátis' : M.kz(tot.fees)) + '</span></div>' +
      (coupon ? '<div class="row disc"><span>Desconto (' + esc(coupon.title || 'cupão') + ')</span><span>−' + M.kz(d) + '</span></div>' : '') +
      '<div class="row big"><span>Total</span><span>' + M.kz(currentTotal()) + '</span></div>';
    drawCoupons();
    var go = $('co-go');
    if (go && !go.disabled) { go.textContent = 'Pagar · ' + M.kz(currentTotal()); }
  }
  /* Pede ao servidor os cupões deste cliente para este carrinho (quanto poupa, ou o que falta para valer). */
  function loadAvail(gs) {
    var stores = gs.map(function (g) { return { store_id: g.store.id, subtotal: g.sub }; });
    return G.rpc('my_coupons', { p_stores: stores }).then(function (r) {
      avail = (r.ok && Array.isArray(r.data)) ? r.data : [];
      drawCoupons();
    });
  }
  /* Ao abrir o ecrã, volta a conferir o cupão guardado (o carrinho pode ter mudado). */
  function restoreCoupon(gs) {
    var code = savedCode();
    if (!code) { return; }
    checkCoupon(code, gs).then(function (res) {
      if (res.ok) { coupon = res.coupon; saveCode(coupon.code); drawTotals(); return; }
      if (res.rejected) { saveCode(''); }
      couponMsg(res.rejected ? 'O cupão que escolheste já não pode ser usado: ' + res.error.replace(/código/g, 'cupão') : res.error, 'err');
    });
  }

  /* ------------------------------------------------------------------ 1. formulário curto */
  function showForm() {
    stopPoll();
    var gs = groups();
    if (!gs.length) {
      head('Finalizar compra', 'O carrinho está vazio.', '/');
      app.innerHTML = '<section class="card hero-ok"><img class="art-hero art-pop" src="/art/vazio.webp" alt="" width="150" height="150"><h2>O carrinho está vazio</h2><p class="codes">Adiciona produtos de uma loja para finalizar a compra.</p>' +
        '<div class="actions" style="margin-top:18px"><a class="cta" href="/">Explorar lojas</a></div></section>';
      return;
    }
    // loja fechada ou pedido mínimo por cumprir: o servidor também recusa, mas avisamos antes de pedir dados
    var blockers = gs.map(function (g) { var t = M.storeIssue(g.store, g.sub); return t ? esc(g.store.name) + ': ' + esc(t) : ''; }).filter(Boolean);
    if (blockers.length) {
      head('Finalizar compra', 'Falta resolver uma coisa no carrinho.', '/Carrinho.dc.html');
      app.innerHTML = '<section class="card hero-ok"><h2>Ainda não dá para finalizar</h2>' + blockers.map(function (t) { return '<p class="codes" role="alert">' + t + '</p>'; }).join('') +
        '<div class="actions" style="margin-top:18px"><a class="cta" href="/Carrinho.dc.html">Voltar ao carrinho</a></div></section>';
      return;
    }
    head('Finalizar compra', 'Só o essencial: onde entregar e quem és.', '/Carrinho.dc.html');

    var sub = 0, fees = 0, nItems = 0;
    var u = M.user || {};
    if (!geo && u.lat != null && u.lng != null) { geo = { lat: u.lat, lng: u.lng, accuracy: u.accuracy || 0, saved: true }; }
    var summary = gs.map(function (g) {
      var fee = M.feeFor(g.store, g.sub, geo);
      sub += g.sub; fees += fee;
      return '<div class="store"><div class="store-name">' + esc(g.store.name) + '</div>' +
        g.lines.map(function (x) {
          nItems += x.l.qty;
          var det = [x.l.summary, x.l.note].filter(Boolean).join(' · ');
          return '<div class="line"><div class="what"><div class="nm">' + x.l.qty + '× ' + esc(x.p.name) + '</div>' +
            (det ? '<div class="dt">' + esc(det) + '</div>' : '') + '</div><div class="pr">' + M.kz(x.l.unit * x.l.qty) + '</div></div>';
        }).join('') +
        '<div class="fee"><span>Entrega' + (g.store.byDist ? ' (pela distância)' : '') + '</span><span data-fee="' + esc(g.store.id) + '">' + (fee === 0 ? 'Grátis' : M.kz(fee)) + '</span></div></div>';
    }).join('');
    tot = { gs: gs, sub: sub, fees: fees };
    var total = currentTotal();

    var chev = '<svg class="chev" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

    app.innerHTML =
      '<section class="card" aria-label="O teu pedido"><details class="sum"><summary><span>O teu pedido<small>' + nItems + (nItems === 1 ? ' item' : ' itens') + (gs.length > 1 ? ' · ' + gs.length + ' lojas' : ' · ' + esc(gs[0].store.name)) + '</small></span>' + chev + '</summary>' +
        (gs.length > 1 ? '<p class="lead">Vais receber ' + gs.length + ' encomendas, uma por loja, com taxa de entrega em cada.</p>' : '') + summary + '</details>' +
        '<div class="totals"><div id="tot"></div><div id="cp" class="cp"></div></div></section>' +

      '<form id="co" novalidate>' +
      '<section class="card" aria-labelledby="h-dados"><h2 id="h-dados">Onde entregamos</h2>' +
        '<p class="lead">O entregador usa isto para te encontrar. Guardamos para a próxima compra.</p>' +
        '<div class="geo"><div class="t">Localização exata</div>' +
          '<p class="d">Pedimos a localização uma única vez, agora, só para o entregador chegar ao sítio certo. Não seguimos o teu movimento.</p>' +
          '<div id="geo-box"></div><p class="geo-warn" id="geo-need" role="status" hidden></p></div>' +
        '<label for="f-ref">Ponto de referência</label>' +
        '<input id="f-ref" type="text" maxlength="200" autocomplete="street-address" placeholder="Ex.: Bairro Académico, casa azul ao lado da farmácia" value="' + esc(u.reference || u.address || '') + '" required>' +
        '<label for="f-name">O teu nome</label>' +
        '<input id="f-name" type="text" autocomplete="name" maxlength="100" value="' + esc(u.name) + '" required>' +
        '<label for="f-phone">Telemóvel</label>' +
        '<input id="f-phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" value="' + esc(u.phone) + '" required>' +
        '<details class="more"><summary>Adicionar uma nota para o entregador</summary><textarea id="f-notes" maxlength="300" placeholder="Ex.: tocar à campainha, sem picante"></textarea></details>' +
      '</section>' +
      '<p class="err" id="co-err" role="alert" hidden></p>' +
      '<button type="submit" class="cta" id="co-go">Pagar · ' + M.kz(total) + '</button>' +
      '<p class="fine">Na etapa seguinte escolhes como pagar: Multicaixa Express ou Pagamento por Referência.</p>' +
      '</form>';

    renderGeo(geo ? 'ok' : 'idle');
    drawTotals();
    $('cp').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-use]') : null;
      if (b && !b.disabled) { useCoupon(b.getAttribute('data-use'), b); }
    });
    loadAvail(gs);
    restoreCoupon(gs);
    $('co').addEventListener('submit', function (e) { e.preventDefault(); validateAndPay(gs, currentTotal()); });
    ['f-name', 'f-phone', 'f-ref'].forEach(function (id) {
      $(id).addEventListener('input', function () { this.removeAttribute('aria-invalid'); });
    });
  }

  /* ------------------------------------------------------------------ localização (uma vez, só ao tocar) */
  /* Frete de cada loja com a localização atual (as lojas que cobram pela distância precisam dela). Mostra o motivo se faltar ou se for longe demais. */
  function refreshFees() {
    if (!tot.gs.length) { return; }
    var fees = 0, need = [], far = [];
    tot.gs.forEach(function (g) {
      var q = M.feeQuote(g.store, g.sub, geo);
      fees += q.fee;
      if (q.needsLoc) { need.push(g.store.name); }
      if (q.tooFar) { far.push(g.store.name + ' (máximo ' + String(q.maxKm).replace('.', ',') + ' km)'); }
      var el = app.querySelector('[data-fee="' + g.store.id + '"]');
      if (el) { el.textContent = q.needsLoc ? 'desde ' + M.kz(q.fee) : (q.fee === 0 ? 'Grátis' : M.kz(q.fee)); }
    });
    tot.fees = fees; tot.need = need; tot.far = far;
    var w = $('geo-need');
    if (w) {
      w.hidden = !(need.length || far.length);
      w.textContent = far.length ? 'Fica fora da zona de entrega de ' + far.join(', ') + '. Tira os produtos dessa loja ou muda a localização.'
        : (need.length ? 'A entrega de ' + need.join(', ') + ' depende da distância. Toca em «Usar a minha localização» para ver o valor certo.' : '');
    }
    drawTotals();
  }
  function renderGeo(state, msg) {
    var box = $('geo-box');
    if (!box) { return; }
    refreshFees();
    if (state === 'ok' && geo) {
      box.innerHTML = '<div class="geo-ok"><span>✓ ' + (geo.saved ? 'Localização guardada' : 'Ponto marcado') + (geo.accuracy ? ' (precisão de cerca de ' + geo.accuracy + ' m)' : '') + '</span>' +
        '<span><a href="https://www.openstreetmap.org/?mlat=' + geo.lat + '&amp;mlon=' + geo.lng + '#map=17/' + geo.lat + '/' + geo.lng + '" target="_blank" rel="noopener noreferrer">Ver no mapa</a> ' +
        '<button type="button" id="geo-clear">Remover</button></span></div>' +
        (geo.saved ? '<button type="button" class="btn-line" id="geo-go">Estou noutro sítio: atualizar</button>' : '');
      $('geo-clear').addEventListener('click', function () { geo = null; renderGeo('idle'); });
      var up = $('geo-go');
      if (up) { up.addEventListener('click', askGeo); }
      return;
    }
    box.innerHTML = '<button type="button" class="btn-line" id="geo-go"' + (state === 'busy' ? ' disabled' : '') + '>' +
      (state === 'busy' ? 'A obter a localização…' : 'Usar a minha localização') + '</button>' +
      (msg ? '<p class="geo-warn" role="status">' + esc(msg) + '</p>' : '');
    var b = $('geo-go');
    if (b) { b.addEventListener('click', askGeo); }
  }
  function askGeo() {
    if (!navigator.geolocation) {
      renderGeo('idle', 'Este navegador não consegue obter a localização. Escreve o ponto de referência com o máximo de detalhe.');
      return;
    }
    renderGeo('busy');
    // Pedido único (getCurrentPosition). Nunca usamos watchPosition: não há seguimento.
    navigator.geolocation.getCurrentPosition(function (pos) {
      geo = { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)), accuracy: Math.round(pos.coords.accuracy || 0), saved: false };
      sound('tap');
      renderGeo('ok');
    }, function (err) {
      geo = null;
      var m = err && err.code === 1
        ? 'Sem permissão para a localização. Podes ativá-la nas definições do navegador ou continuar só com o ponto de referência.'
        : (err && err.code === 3
          ? 'Demorou demasiado a obter a localização. Tenta de novo ou continua só com o ponto de referência.'
          : 'Não foi possível obter a localização agora. Podes continuar só com o ponto de referência.');
      renderGeo('idle', m);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }

  /* ------------------------------------------------------------------ validar e escolher como pagar */
  function formError(msg, fieldId) {
    var e = $('co-err');
    e.textContent = msg;
    e.hidden = false;
    if (fieldId && $(fieldId)) { $(fieldId).setAttribute('aria-invalid', 'true'); $(fieldId).focus(); }
    else { e.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  }
  function validateAndPay(gs, total) {
    if (submitting) { return; }
    $('co-err').hidden = true;
    ['f-name', 'f-phone', 'f-ref'].forEach(function (id) { $(id).removeAttribute('aria-invalid'); });
    var name = $('f-name').value.trim();
    var phone = $('f-phone').value.replace(/[\s().-]/g, '');
    var ref = $('f-ref').value.trim();
    var notes = $('f-notes') ? $('f-notes').value.trim() : '';
    if (ref.length < 5) { return formError('Escreve um ponto de referência (bairro e algo fácil de ver).', 'f-ref'); }
    if (name.length < 2) { return formError('Indica o teu nome.', 'f-name'); }
    if (!/^\+?[0-9]{9,15}$/.test(phone)) { return formError('Indica um número de telemóvel válido.', 'f-phone'); }
    if (tot.far && tot.far.length) { return formError('Fica fora da zona de entrega de ' + tot.far.join(', ') + '. Tira os produtos dessa loja do carrinho ou muda a localização.'); }
    if (tot.need && tot.need.length) { return formError('Para fechar a entrega de ' + tot.need.join(', ') + ' precisamos da tua localização. Toca em «Usar a minha localização».'); }
    if (!M.paymentMethods.length) { return formError('De momento não há métodos de pagamento disponíveis. Tenta de novo mais tarde.'); }
    openSheet({ gs: gs, total: total, name: name, phone: phone, ref: ref, notes: notes });
  }

  /* Folha de baixo: "Como queres pagar?" */
  function methodHint(m) {
    if (m.kind === 'mobile') { return 'Paga com a app Multicaixa Express'; }
    if (m.kind === 'reference') { return 'Paga com entidade e referência no Multicaixa'; }
    if (m.kind === 'cash') { return 'Pagas ao entregador quando receberes'; }
    if (m.kind === 'gateway_mcx') { return 'Confirmas no telemóvel · aprovado sozinho'; }
    if (m.kind === 'gateway_reference') { return 'Entidade e referência na hora · aprovado sozinho'; }
    return 'Transferência bancária';
  }
  function logoHtml(m) {
    return m.logo ? '<img src="' + esc(m.logo) + '" alt="" width="64" height="48" loading="lazy">' : '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="var(--brand-ink)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="3"/><path d="M3 10h18"/></svg>';
  }
  function openSheet(ctx) {
    var prevFocus = document.activeElement, ov = document.createElement('div');
    ov.className = 'sheet-ov';
    ov.innerHTML = '<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sh-t"><div class="grab" aria-hidden="true"></div>' +
      '<h2 id="sh-t">Como queres pagar?</h2><p class="lead">Total <b>' + M.kz(ctx.total) + '</b>. Escolhe e vê já os dados para pagar.</p>' +
      M.paymentMethods.map(function (m, i) {
        return '<button type="button" class="pick" data-i="' + i + '"><span class="lg">' + logoHtml(m) + '</span><span class="tx"><span class="nm">' + esc(m.name) + '</span><span class="dt" style="display:block">' + esc(methodHint(m)) + '</span></span>' +
          '<svg class="go" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--faint)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>';
      }).join('') +
      '<p class="err" id="sh-err" role="alert" hidden style="margin-top:12px"></p><button type="button" class="cancel" id="sh-x">Voltar</button></div>';
    document.body.appendChild(ov);
    document.body.style.overflow = 'hidden';
    sound('tap');
    function close() {
      if (submitting) { return; }
      if (ov.parentNode) { ov.parentNode.removeChild(ov); }
      document.body.style.overflow = '';
      document.removeEventListener('keydown', onKey);
      if (prevFocus && prevFocus.focus) { prevFocus.focus(); }
    }
    function onKey(e) { if (e.key === 'Escape') { close(); } }
    document.addEventListener('keydown', onKey);
    ov.addEventListener('click', function (e) {
      if (e.target === ov || e.target.id === 'sh-x') { close(); return; }
      var b = e.target.closest ? e.target.closest('.pick') : null;
      if (!b || submitting) { return; }
      var m = M.paymentMethods[Number(b.getAttribute('data-i'))];
      if (!m) { return; }
      submitting = true;
      // Resposta imediata ao toque: a folha passa já para «a preparar o pagamento» (a lista volta se algo falhar).
      var sheet = ov.querySelector('.sheet'), sheetHtml = sheet.innerHTML;
      sheet.innerHTML = '<div class="grab" aria-hidden="true"></div><div class="spin" role="status" style="min-height:0;padding:28px 0 18px;flex-direction:column;gap:8px;text-align:center"><b style="font-size:17px;letter-spacing:-0.02em;color:var(--ink)">A preparar o teu pagamento…</b><span style="font-size:13.5px;font-weight:500;color:var(--muted)">' + esc(m.name) + ' · ' + M.kz(ctx.total) + '</span></div>';
      placeOrder(ctx, m).then(function (res) {
        submitting = false;
        if (res.ok) { document.removeEventListener('keydown', onKey); if (ov.parentNode) { ov.parentNode.removeChild(ov); } document.body.style.overflow = ''; return; }
        if (res.couponDropped) {
          document.removeEventListener('keydown', onKey); if (ov.parentNode) { ov.parentNode.removeChild(ov); } document.body.style.overflow = '';
          sound('error'); formError(res.error);
          return;
        }
        sheet.innerHTML = sheetHtml;
        var er = $('sh-err'); er.textContent = res.error; er.hidden = false;
        var again = ov.querySelector('.pick'); if (again) { again.focus(); }
      });
    });
    var first = ov.querySelector('.pick'); if (first) { first.focus(); }
  }

  /* ------------------------------------------------------------------ criar a encomenda */
  function placeOrder(ctx, m) {
    var items = M.cart.map(function (l) { return { product_id: l.pid, quantity: l.qty, options: l.opts || [], note: l.note || '' }; });
    return G.rpc('place_order', {
      p_request_key: requestKey(),
      p_items: items,
      p_customer: { full_name: ctx.name, phone: ctx.phone, address: ctx.ref, reference: '', notes: ctx.notes },
      p_payment_method: m.id,
      p_location: geo ? { lat: geo.lat, lng: geo.lng, accuracy: geo.accuracy } : null,
      p_coupon: coupon ? coupon.code : null
    }).then(function (r) {
      if (r.ok && r.data && r.data.coupon_error) {
        // O servidor recusou o código e não criou nenhuma encomenda: tiramos o código e o cliente confirma o novo total.
        var why = String(r.data.coupon_error), code = coupon ? coupon.code : '';
        coupon = null; saveCode(''); drawTotals(); loadAvail(tot.gs);
        return { ok: false, couponDropped: true, error: 'O cupão ' + code + ' não pôde ser usado: ' + String(why).replace(/código/g, 'cupão') + ' Tirámos o cupão. Confirma o novo total e paga de novo.' };
      }
      if (!r.ok || !r.data || !r.data.checkout_id) {
        var msg = netMsg(r);
        if (/já não está disponível|já não existe|Escolha uma opção|Só pode escolher|fechada neste momento|pedido mínimo/i.test(msg)) { msg += ' Volta ao carrinho para rever o pedido.'; }
        return { ok: false, error: msg };
      }
      M.cartClear();
      clearRequestKey();
      coupon = null; saveCode('');
      saveDelivery(ctx);
      try { window.history.replaceState(null, '', '/finalizar?compra=' + r.data.checkout_id); } catch (e) { /* nada */ }
      sound('processing');
      showPay(r.data.checkout_id, { fresh: true, data: r.data, pm: m, phone: ctx.phone });
      return { ok: true };
    });
  }
  /* Guarda o ponto de entrega no perfil para a próxima compra (o cliente só consegue alterar a sua ficha). */
  function saveDelivery(ctx) {
    var s = G.session(), uid = s && s.user && s.user.id;
    if (!uid) { return; }
    var body = { delivery_reference: ctx.ref, delivery_lat: geo ? geo.lat : null, delivery_lng: geo ? geo.lng : null, delivery_accuracy_m: geo ? geo.accuracy : null };
    G.api('PATCH', '/rest/v1/customers?id=eq.' + uid, { body: body, prefer: 'return=minimal' }).then(function (r) {
      if (r.ok && M.user) { M.user.reference = ctx.ref; M.user.lat = body.delivery_lat; M.user.lng = body.delivery_lng; M.user.accuracy = body.delivery_accuracy_m; M.user.name = ctx.name; }
    });
  }

  /* Encomendas tal como o servidor acabou de as devolver (para mostrar o pagamento já, sem nova leitura). */
  function freshOrders(ctx) {
    return (ctx.data.orders || []).map(function (o) {
      var gm = null;
      M.paymentMethods.forEach(function (m) { if (!gm && (m.id === (ctx.pm && ctx.pm.id) || m.name === ctx.data.method) && /^gateway_/.test(m.kind)) { gm = m; } });
      return { code: o.code, total: o.total, discount: o.discount, contact_phone: ctx.phone || '', stores: { name: o.store },
        payments: [{ method: ctx.data.method, status: 'pending', amount: o.total, proof_path: null, payment_method_id: gm ? gm.id : null, provider: gm ? 'kambatime' : null, provider_kind: gm ? gm.kind.replace('gateway_', '') : null }] };
    });
  }

  /* ------------------------------------------------------------------ 2. pagamento e comprovativo */
  function showPay(checkoutId, ctx) {
    ctx = ctx || {};
    stopPoll();
    head(ctx.fresh ? 'Encomenda recebida' : 'Pagamento', ctx.fresh ? 'Falta só o pagamento.' : 'Paga e envia o comprovativo.', '/Pedidos.dc.html');
    if (!ctx.quiet) { app.innerHTML = '<div class="spin">A carregar…</div>'; }
    // Compra acabada de fazer com pagamento automático: mostra já o ecrã e pede a cobrança logo, sem esperar pela leitura da base de dados.
    if (ctx.fresh && ctx.data && ctx.pm && !ctx.noFast && /^gateway_/.test(ctx.pm.kind)) {
      lastOrders = freshOrders(ctx);
      renderPay(checkoutId, lastOrders, ctx);
      return;
    }
    G.api('GET', '/rest/v1/orders?select=id,code,total,discount,coupon_code,status,contact_phone,stores(name),payments(id,method,status,amount,proof_path,review_note,payment_method_id,provider,provider_kind,provider_status,gw_entity,gw_reference,gw_due_at,gw_phone)&checkout_id=eq.' + checkoutId + '&order=code.asc').then(function (r) {
      var orders = r.ok && Array.isArray(r.data) ? r.data : null;
      if ((!orders || !orders.length) && ctx.fresh && ctx.data) { orders = freshOrders(ctx); }
      if (!orders || !orders.length) {
        head('Pagamento', '', '/Pedidos.dc.html');
        app.innerHTML = '<section class="card hero-ok"><h2>Compra não encontrada</h2><p class="codes">' + (r.ok ? 'Não encontrámos esta compra na tua conta.' : esc(netMsg(r))) + '</p>' +
          '<div class="actions" style="margin-top:18px"><a class="cta" href="/Pedidos.dc.html">Ver os meus pedidos</a></div></section>';
        return;
      }
      lastOrders = orders;
      var ps = renderPay(checkoutId, orders, ctx);
      // Enquanto espera pela MOVA, a página atualiza sozinha e avisa com um som quando o pagamento é aprovado ou recusado.
      if (ps.state === 'review') {
        pollTimer = window.setInterval(function () {
          if (document.hidden) { return; }
          G.api('GET', '/rest/v1/payments?select=status&checkout_id=eq.' + checkoutId).then(function (pr) {
            var st = pr.ok && Array.isArray(pr.data) ? pr.data.map(function (x) { return x.status; }) : [];
            if (st.length && st.every(function (x) { return x === 'confirmed'; })) { sound('success'); showPay(checkoutId, { quiet: true, justConfirmed: true }); }
            else if (st.indexOf('rejected') > -1) { sound('error'); showPay(checkoutId, { quiet: true }); }
          });
        }, 10000);
      }
    });
  }

  function payState(orders) {
    var pays = [];
    orders.forEach(function (o) { (o.payments || []).forEach(function (p) { pays.push(p); }); });
    var first = pays[0] || {};
    var pm = null;
    M.paymentMethods.forEach(function (m) { if (m.id === first.payment_method_id || (!pm && m.name === first.method)) { pm = m; } });
    var online = first.provider === 'kambatime';
    var st;
    if (pays.length && pays.every(function (p) { return p.status === 'confirmed'; })) { st = 'confirmed'; }
    else if (online) { st = 'online'; }
    else if (pays.some(function (p) { return p.status === 'rejected'; })) { st = 'rejected'; }
    else if (pays.length && pays.every(function (p) { return !!p.proof_path; })) { st = 'review'; }
    else if (pm && !pm.requiresProof) { st = 'cash'; }
    else { st = 'awaiting'; }
    var toPay = 0, note = '';
    pays.forEach(function (p) { if (p.status !== 'confirmed') { toPay += Number(p.amount) || 0; } if (p.status === 'rejected' && p.review_note) { note = p.review_note; } });
    var kind = first.provider_kind === 'reference' ? 'reference' : 'mcx';
    var gst = first.provider_status || '', due = first.gw_due_at ? Date.parse(first.gw_due_at) : 0;
    var failed = ['failed', 'expired', 'cancelled'].indexOf(gst) > -1 || (kind === 'reference' && !!first.gw_reference && due > 0 && due < Date.now() && gst !== 'paid');
    var gw = { status: gst, failed: failed, entity: first.gw_entity || '', reference: first.gw_reference || '', due: first.gw_due_at || '', phone: first.gw_phone || '', contact: (orders[0] && orders[0].contact_phone) || '' };
    var sig = pays.map(function (p) { return JSON.stringify([p.status, p.provider_status || null, p.gw_reference || null]); }).sort().join('|');
    return { state: st, pm: pm, method: first.method || '', toPay: toPay, note: note, kind: kind, gw: gw, sig: sig };
  }

  /* "Entidade: 10116" → { label: 'Entidade', value: '10116' }. Sem rótulo, usa o nome certo para o tipo de método. */
  function detailRows(pm) {
    var lines = String(pm.details || '').split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean);
    return lines.map(function (ln) {
      var m = /^([^:]{1,30}):\s*(.+)$/.exec(ln);
      if (m) { return { label: m[1], value: m[2] }; }
      return { label: pm.kind === 'mobile' ? 'Número Multicaixa Express' : 'Dados para pagar', value: ln };
    });
  }

  function two(n) { return ('0' + n).slice(-2); }
  function fmtPhone(p) { p = String(p || '').replace(/\D/g, ''); if (p.indexOf('244') === 0 && p.length === 12) { p = p.slice(3); } return p.length === 9 ? p.slice(0, 3) + ' ' + p.slice(3, 6) + ' ' + p.slice(6) : p; }
  function fmtDue(iso) { var d = new Date(iso); return isNaN(d.getTime()) ? '' : two(d.getDate()) + '/' + two(d.getMonth() + 1) + ' às ' + two(d.getHours()) + ':' + two(d.getMinutes()); }

  /* Pagamento automático (Kambatime): Express (pedido no telemóvel) ou Referência (entidade + referência). */
  function onlineHtml(ps, ctx) {
    var g = ps.gw, h = '';
    if (ps.note) { h += '<p class="err" style="margin-top:14px">Motivo: ' + esc(ps.note) + '</p>'; }
    h += '<div class="pay-total"><span class="l">Valor a pagar</span><span class="v">' + M.kz(ps.toPay) + '</span></div>';
    h += '<div class="pay-head"><span class="lg">' + (ps.pm ? logoHtml(ps.pm) : '') + '</span><span class="nm">' + esc(ps.method || 'Multicaixa') + '</span></div>';
    if (ps.kind === 'reference') {
      if (g.reference && !g.failed) {
        h += '<div class="kv"><div class="k">Entidade</div><div class="v"><span id="dv-0">' + esc(g.entity) + '</span><button type="button" data-copy="dv-0">Copiar</button></div></div>' +
          '<div class="kv"><div class="k">Referência</div><div class="v"><span id="dv-1">' + esc(g.reference) + '</span><button type="button" data-copy="dv-1">Copiar</button></div></div>' +
          (g.due ? '<p class="help" style="margin-top:10px">Válida até ' + esc(fmtDue(g.due)) + '.</p>' : '') +
          '<ol class="steps-list"><li>No Multicaixa (ATM ou Express), escolhe Pagamentos › Pagamentos por referência.</li><li>Indica a entidade, a referência e o valor.</li><li>Confirma. A encomenda fica paga sozinha e esta página atualiza.</li></ol>' +
          '<div class="state-banner" role="status"><img class="art-work" src="/art/a-processar.webp" alt="" width="84" height="84"><div><div class="t">À espera do teu pagamento</div><div class="d">Assim que pagares, aprovamos sozinhos. Podes sair desta página: avisamos-te aqui e em "Pedidos".</div></div></div>';
      } else if (g.failed || (ctx && ctx.autoErr)) {
        h += '<p class="err" id="on-err" role="alert" style="margin-top:14px">' + esc((ctx && ctx.autoErr) || 'A referência expirou ou o pagamento não foi concluído. Gera uma nova.') + '</p>' +
          '<div class="actions" style="margin-top:14px"><button type="button" class="cta" id="on-start">Gerar nova referência</button></div>';
      } else {
        h += '<div class="spin" id="on-gen">A gerar a referência…</div><p class="err" id="on-err" role="alert" hidden style="margin-top:12px"></p>';
      }
      return h;
    }
    var sent = !!g.status && !g.failed;
    if (ctx && ctx.autoSending) {
      return h + '<div class="state-banner" role="status"><img class="art-work" src="/art/a-processar.webp" alt="" width="84" height="84"><div><div class="t">A enviar o pedido ao teu telemóvel…</div><div class="d">Número ' + esc(fmtPhone(ctx.autoSending)) + '. Abre o Multicaixa Express e confirma com o PIN assim que chegar.</div></div></div>';
    }
    if (sent) {
      h += '<div class="state-banner" role="status"><img class="art-work" src="/art/a-processar.webp" alt="" width="84" height="84"><div><div class="t">Pedido enviado ao teu telemóvel</div><div class="d">Abre o Multicaixa Express no número ' + esc(fmtPhone(g.phone)) + ' e confirma o pagamento com o teu PIN. Esta página atualiza sozinha.</div></div></div>';
    } else if (g.failed) {
      h += '<p class="err" style="margin-top:14px">O pagamento anterior não foi concluído (tempo esgotado, recusado ou cancelado). Podes tentar de novo.</p>';
    }
    h += '<label for="on-phone" style="display:block;margin-top:16px">Número do Multicaixa Express</label>' +
      '<input id="on-phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" value="' + esc(fmtPhone(g.phone || g.contact)) + '">' +
      '<p class="help">Vais receber um pedido de pagamento na app Multicaixa Express. Confirma com o teu PIN: a encomenda fica paga sozinha, sem comprovativo.</p>' +
      '<p class="err" id="on-err" role="alert"' + (ctx && ctx.autoErr ? '' : ' hidden') + ' style="margin-top:12px">' + esc((ctx && ctx.autoErr) || '') + '</p>' +
      '<div class="actions" style="margin-top:14px"><button type="button" class="cta' + (sent ? ' alt' : '') + '" id="on-start">' + (sent ? 'Não recebi · enviar de novo' : 'Enviar pedido de pagamento') + '</button></div>';
    return h;
  }

  function nine(p) { p = String(p || '').replace(/\D/g, ''); if (p.indexOf('244') === 0 && p.length === 12) { p = p.slice(3); } return /^9\d{8}$/.test(p) ? p : ''; }

  /* Guarda no ecrã o que o servidor acabou de criar (todas as encomendas da compra partilham a mesma cobrança). */
  function applyStart(d, phone) {
    (lastOrders || []).forEach(function (o) {
      (o.payments || []).forEach(function (p) {
        if (p.status === 'confirmed') { return; }
        p.provider_status = 'pending'; p.gw_phone = phone || p.gw_phone || ''; p.gw_entity = d.entity || null; p.gw_reference = d.reference || null; p.gw_due_at = d.due_at || null;
      });
    });
  }

  function startOnline(checkoutId, btn, phoneEl, auto, ctx) {
    ctx = ctx || {};
    var keep = { quiet: true, autoTried: true, fresh: ctx.fresh, data: ctx.data, pm: ctx.pm, phone: ctx.phone, noFast: true };
    var err = $('on-err');
    if (err) { err.hidden = true; }
    if (btn) { btn.disabled = true; btn.textContent = 'A enviar…'; }
    var typed = phoneEl ? nine(phoneEl.value) : '';
    var body = { action: 'start', checkout_id: checkoutId };
    if (phoneEl && phoneEl.value.replace(/\D/g, '')) { body.phone = phoneEl.value.replace(/\D/g, ''); }
    else if (auto && ctx.autoSending) { body.phone = ctx.autoSending; }
    G.api('POST', '/functions/v1/gateway-pay', { body: body }).then(function (r) {
      var d = r.data && typeof r.data === 'object' ? r.data : null;
      if (r.ok && d && d.ok) {
        sound('processing');
        if (d.state === 'paid') { showPay(checkoutId, { quiet: true, justConfirmed: true }); return; }
        applyStart(d, d.phone || typed || body.phone || '');
        renderPay(checkoutId, lastOrders, keep);   // já com a resposta do servidor, sem nova leitura
        return;
      }
      var msg = (d && d.message) || (r.status === 401 || r.status === 403 ? 'A tua sessão terminou. Entra de novo e tenta outra vez.' : r.status >= 500 || r.status === 404 ? 'O pagamento automático não está disponível agora. Tenta de novo daqui a pouco ou escolhe outro método.' : netMsg(r));
      sound('error');
      if (auto) { keep.autoErr = msg; renderPay(checkoutId, lastOrders, keep); return; }
      if (err) { err.textContent = msg; err.hidden = false; }
      if (btn) { btn.disabled = false; btn.textContent = btn.getAttribute('data-label') || 'Tentar de novo'; }
    });
  }

  function bindOnline(checkoutId, ps, ctx) {
    var btn = $('on-start');
    if (btn) {
      btn.setAttribute('data-label', btn.textContent);
      btn.addEventListener('click', function () { startOnline(checkoutId, btn, $('on-phone'), false, ctx); });
    }
    // Pede a cobrança sozinha, sem mais toques: a Referência gera-se logo; o Express envia o pedido para o número da compra.
    if (!ps.gw.status && !ps.gw.failed && !(ctx && (ctx.autoTried || ctx.autoErr))) {
      if (ps.kind === 'reference') { startOnline(checkoutId, null, null, true, ctx); return; }
      if (ctx && ctx.autoSending) { startOnline(checkoutId, null, null, true, ctx); return; }
    }
    stopPoll();
    var again = { quiet: true, autoTried: true, fresh: ctx.fresh, data: ctx.data, pm: ctx.pm, phone: ctx.phone, noFast: true };
    var busy = false;
    function look() {
      if (document.hidden || busy) { return; }
      busy = true;
      // 1) a MOVA pergunta à Kambatime se já foi paga (não depende do aviso deles); 2) lê o estado guardado para ver mudanças
      G.api('POST', '/functions/v1/gateway-pay', { body: { action: 'check', checkout_id: checkoutId } }).then(function (cr) {
        var d = cr.ok && cr.data && typeof cr.data === 'object' ? cr.data : null;
        if (d && d.ok && d.state === 'paid') { busy = false; sound('success'); showPay(checkoutId, { quiet: true, justConfirmed: true }); return; }
        return G.api('GET', '/rest/v1/payments?select=status,provider_status,gw_reference&checkout_id=eq.' + checkoutId).then(function (pr) {
          busy = false;
          var rows = pr.ok && Array.isArray(pr.data) ? pr.data : [];
          if (!rows.length) { return; }
          if (rows.every(function (x) { return x.status === 'confirmed'; })) { sound('success'); showPay(checkoutId, { quiet: true, justConfirmed: true }); return; }
          var now = rows.map(function (p) { return JSON.stringify([p.status, p.provider_status || null, p.gw_reference || null]); }).sort().join('|');
          if (now !== ps.sig) { showPay(checkoutId, again); }
        });
      }).catch(function () { busy = false; });
    }
    // Já foi pedido o pagamento: vê logo se entretanto foi pago (ex.: o cliente pagou e voltou a abrir a página) e depois de 4 em 4 segundos
    if (ps.gw.status) { look(); }
    pollTimer = window.setInterval(look, 4000);
  }

  function renderPay(checkoutId, orders, ctx) {
    var ps = payState(orders);
    // Express ainda não enviado e com o número da compra válido: já mostra «a enviar» e envia sozinho
    if (ps.state === 'online' && ps.kind === 'mcx' && !ps.gw.status && !ps.gw.failed && !ctx.autoTried && !ctx.autoErr && !ctx.autoSending) {
      var n = nine(ps.gw.phone || ps.gw.contact);
      if (n) { ctx = Object.assign({}, ctx, { autoSending: n }); }
    }
    var codes = orders.map(function (o) { return o.code; }).join(', ');
    var html = '';
    if (!ctx.fresh) {
      stepsEl.textContent = { confirmed: 'Pagamento aprovado.', review: 'A MOVA está a confirmar o pagamento.', cash: 'Pagas ao entregador quando receberes.', rejected: 'Envia um novo comprovativo.', awaiting: 'Paga e envia o comprovativo.', online: 'Paga e a encomenda fica paga sozinha.' }[ps.state] || '';
    } else if (ps.state !== 'awaiting' && ps.state !== 'online') { stepsEl.textContent = 'Tudo registado.'; }

    if (ctx.fresh) {
      html += '<section class="card hero-ok"><img class="art-hero art-pop" src="/art/recebida.webp" alt="" width="150" height="150">' +
        '<h2>Encomenda recebida!</h2><p class="codes">' + (orders.length > 1 ? 'Encomendas ' : 'Encomenda ') + esc(codes) + '</p></section>';
    }

    html += '<section class="card" aria-labelledby="h-st"><h2 id="h-st">' + ({
      confirmed: 'Pagamento aprovado',
      review: 'Comprovativo enviado',
      cash: 'Pagamento na entrega',
      rejected: 'O comprovativo foi recusado',
      awaiting: 'Paga e envia o comprovativo',
      online: 'Paga com o Multicaixa'
    }[ps.state]) + '</h2>';

    orders.forEach(function (o) {
      html += '<div class="order-row"><span>' + esc(o.code) + ' · ' + esc((o.stores && o.stores.name) || 'Loja') + '</span><span>' + M.kz(o.total) + '</span></div>';
      if (Number(o.discount) > 0) {
        html += '<div class="order-row disc"><span>Desconto' + (o.coupon_code ? ' (' + esc(o.coupon_code) + ')' : '') + ' já incluído</span><span>−' + M.kz(o.discount) + '</span></div>';
      }
    });

    if (ps.state === 'confirmed') {
      html += '<div class="state-banner"><img class="art-pop" src="/art/pago.webp" alt="" width="84" height="84"><div><div class="t">Pagamento aprovado</div><div class="d">A MOVA vai preparar a tua encomenda. Acompanha tudo em "Pedidos".</div></div></div>';
    } else if (ps.state === 'review') {
      html += '<div class="state-banner" role="status"><img class="art-work" src="/art/a-processar.webp" alt="" width="84" height="84"><div><div class="t">A tua encomenda está a ser processada</div>' +
        '<div class="d">Recebemos o comprovativo e a MOVA está a confirmar o pagamento. Podes sair: avisamos-te aqui e em "Pedidos" assim que for aprovado.</div></div></div>';
    } else if (ps.state === 'online') {
      html += onlineHtml(ps, ctx);
    } else if (ps.state === 'cash') {
      html += '<div class="pay-total"><span class="l">A pagar na entrega</span><span class="v">' + M.kz(ps.toPay) + '</span></div>' +
        '<p class="help" style="margin-top:10px">' + esc((ps.pm && ps.pm.instructions) || 'Paga em dinheiro ao entregador quando receberes a encomenda.') + '</p>';
    } else {
      if (ps.state === 'rejected') {
        html += '<p class="err" style="margin-top:14px">' + esc(ps.note ? 'Motivo: ' + ps.note : 'A MOVA não conseguiu confirmar o pagamento.') + ' Envia um novo comprovativo.</p>';
      }
      html += '<div class="pay-total"><span class="l">Valor a pagar</span><span class="v">' + M.kz(ps.toPay) + '</span></div>';
      if (ps.pm) {
        html += '<div class="pay-head"><span class="lg">' + logoHtml(ps.pm) + '</span><span class="nm">' + esc(ps.pm.name) + '</span></div>';
        detailRows(ps.pm).forEach(function (d, i) {
          html += '<div class="kv"><div class="k">' + esc(d.label) + '</div><div class="v"><span id="dv-' + i + '">' + esc(d.value) + '</span><button type="button" data-copy="dv-' + i + '">Copiar</button></div></div>';
        });
        if (ps.pm.holder) { html += '<div class="kv"><div class="k">Titular</div><div class="v"><span>' + esc(ps.pm.holder) + '</span></div></div>'; }
        if (ps.pm.instructions) { html += '<p class="help" style="margin-top:12px">' + esc(ps.pm.instructions) + '</p>'; }
      } else {
        html += '<p class="note">Não conseguimos mostrar os dados de pagamento deste método agora. Fala com a MOVA para os receberes.</p>';
      }
      html += '<ol class="steps-list"><li>Faz o pagamento do valor indicado.</li><li>Tira uma foto ou captura de ecrã do comprovativo.</li><li>Envia-o aqui em baixo.</li></ol>' +
        '<input type="file" id="proof-file" accept="image/jpeg,image/png,image/webp,application/pdf" hidden>' +
        '<div class="actions" style="margin-top:16px"><button type="button" class="cta alt" id="pick">Escolher comprovativo</button></div>' +
        '<p class="file-name" id="file-name" hidden></p>' +
        '<p class="err" id="up-err" role="alert" hidden style="margin-top:12px"></p>' +
        '<div class="actions" style="margin-top:12px"><button type="button" class="cta" id="send" disabled>Enviar comprovativo</button></div>' +
        '<p class="fine" style="margin-top:10px">Fotos JPG, PNG ou WebP, ou PDF, até 5 MB.</p>';
    }
    html += '</section>';

    html += '<div class="actions"><a class="cta' + (ps.state === 'awaiting' || ps.state === 'rejected' || ps.state === 'online' ? ' alt' : '') + '" href="/Pedidos.dc.html">Acompanhar pedido</a>' +
      '<a class="cta alt" href="/">Voltar ao início</a></div>';
    app.innerHTML = html;
    bindPay(checkoutId);
    if (ps.state === 'online') { bindOnline(checkoutId, ps, ctx); }
    return ps;
  }

  function bindPay(checkoutId) {
    Array.prototype.forEach.call(app.querySelectorAll('[data-copy]'), function (copy) {
      copy.addEventListener('click', function () {
        var txt = $(copy.getAttribute('data-copy')).textContent;
        var done = function () { copy.textContent = 'Copiado'; sound('tap'); setTimeout(function () { copy.textContent = 'Copiar'; }, 1800); };
        if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(txt).then(done, done); } else { done(); }
      });
    });
    var pick = $('pick'), file = $('proof-file'), send = $('send');
    if (!pick || !file || !send) { return; }
    pick.addEventListener('click', function () { file.click(); });
    file.addEventListener('change', function () {
      var f = file.files && file.files[0];
      $('up-err').hidden = true;
      if (!f) { send.disabled = true; $('file-name').hidden = true; return; }
      $('file-name').textContent = 'Ficheiro: ' + f.name;
      $('file-name').hidden = false;
      send.disabled = false;
    });
    send.addEventListener('click', function () {
      var f = file.files && file.files[0];
      if (!f) { return; }
      var err = $('up-err');
      err.hidden = true;
      send.disabled = true; pick.disabled = true;
      send.textContent = 'A enviar…';
      uploadProof(f, checkoutId).then(function () {
        sound('pay');
        showPay(checkoutId, { quiet: true, justSent: true });
      }, function (e) {
        err.textContent = (e && e.message) || 'Não foi possível enviar o comprovativo. Tenta de novo.';
        err.hidden = false;
        send.disabled = false; pick.disabled = false;
        send.textContent = 'Enviar comprovativo';
        sound('error');
      });
    });
  }

  /* Reduz a foto (lado maior 1600 px) para o envio ser rápido em redes lentas. */
  function shrink(file, maxSide) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(url);
        var k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k));
        c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (b) {
          if (b && b.type === 'image/webp') { resolve(b); return; }
          c.toBlob(function (j) { if (j) { resolve(j); } else { reject(new Error('Não foi possível preparar a foto.')); } }, 'image/jpeg', 0.85);
        }, 'image/webp', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Não foi possível ler a foto. Usa uma imagem JPG, PNG ou WebP, ou um PDF.')); };
      img.src = url;
    });
  }

  function uploadProof(file, checkoutId) {
    var prep;
    if (file.type === 'application/pdf') { prep = Promise.resolve(file); }
    else if (/^image\/(jpeg|png|webp)$/.test(file.type)) { prep = shrink(file, 1600); }
    else { return Promise.reject(new Error('Escolhe uma foto (JPG, PNG ou WebP) ou um PDF.')); }
    return prep.then(function (blob) {
      if (blob.size > 5 * 1024 * 1024) { throw new Error('O ficheiro é maior que 5 MB.'); }
      var s = G.session();
      var uid = s && s.user && s.user.id;
      if (!uid) { throw new Error('Sessão terminada. Entra de novo.'); }
      var ext = blob.type === 'application/pdf' ? 'pdf' : (blob.type === 'image/webp' ? 'webp' : (blob.type === 'image/png' ? 'png' : 'jpg'));
      var path = uid + '/' + checkoutId + '-' + Date.now() + '.' + ext;
      return G.api('POST', '/storage/v1/object/payment-proofs/' + path, { raw: true, body: blob, headers: { 'Content-Type': blob.type, 'x-upsert': 'false' } }).then(function (up) {
        if (!up.ok) { throw new Error(up.error === 'network' ? 'Sem ligação ao servidor. Tenta de novo.' : 'Não foi possível enviar o ficheiro (' + up.error + ').'); }
        return G.rpc('attach_payment_proofs', { p_checkout: checkoutId, p_path: path });
      }).then(function (r) {
        if (!r.ok) { throw new Error(netMsg(r)); }
      });
    });
  }

  /* ------------------------------------------------------------------ arranque */
  function start() {
    var compra = new URLSearchParams(window.location.search).get('compra');
    if (compra && UUID.test(compra)) { showPay(compra, {}); } else { showForm(); }
  }
  if (M && M.ready) { start(); } else { document.addEventListener('mova:ready', start); }
})();
