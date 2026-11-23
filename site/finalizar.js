/* MOVA · Finalizar compra.
   1) Dados do cliente (nome, telemóvel, morada, ponto de referência) e método de pagamento.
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

  /* ------------------------------------------------------------------ 1. formulário */
  function showForm() {
    var gs = groups();
    if (!gs.length) {
      head('Finalizar compra', 'O carrinho está vazio.', '/');
      app.innerHTML = '<section class="card hero-ok"><h2>O carrinho está vazio</h2><p class="codes">Adiciona produtos de uma loja para finalizar a compra.</p>' +
        '<div class="actions" style="margin-top:18px"><a class="cta" href="/">Explorar lojas</a></div></section>';
      return;
    }
    head('Finalizar compra', 'Confirma os dados e escolhe como pagar.', '/Carrinho.dc.html');

    var sub = 0, fees = 0;
    var summary = gs.map(function (g) {
      sub += g.sub; fees += g.store.fee;
      return '<div class="store"><div class="store-name">' + esc(g.store.name) + '</div>' +
        g.lines.map(function (x) {
          var det = [x.l.summary, x.l.note].filter(Boolean).join(' · ');
          return '<div class="line"><div class="what"><div class="nm">' + x.l.qty + '× ' + esc(x.p.name) + '</div>' +
            (det ? '<div class="dt">' + esc(det) + '</div>' : '') + '</div><div class="pr">' + M.kz(x.l.unit * x.l.qty) + '</div></div>';
        }).join('') +
        '<div class="fee"><span>Entrega</span><span>' + (g.store.fee === 0 ? 'Grátis' : M.kz(g.store.fee)) + '</span></div></div>';
    }).join('');
    var total = sub + fees;

    var methods = M.paymentMethods;
    var pmHtml = methods.length ? methods.map(function (m, i) {
      return '<label class="pm"><input type="radio" name="pm" value="' + esc(m.id) + '"' + (i === 0 ? ' checked' : '') + '>' +
        '<span><span class="nm">' + esc(m.name) + '</span><span class="dt" style="display:block">' + esc(m.instructions) + '</span></span></label>';
    }).join('') : '<p class="note">De momento não há métodos de pagamento disponíveis. Tenta de novo mais tarde.</p>';

    app.innerHTML =
      '<section class="card" aria-labelledby="h-res"><h2 id="h-res">O teu pedido</h2>' +
        (gs.length > 1 ? '<p class="lead">Vais receber ' + gs.length + ' encomendas, uma por loja, com taxa de entrega em cada.</p>' : '') +
        summary +
        '<div class="totals"><div class="row"><span>Produtos</span><span>' + M.kz(sub) + '</span></div>' +
        '<div class="row"><span>Taxa de entrega</span><span>' + (fees === 0 ? 'Grátis' : M.kz(fees)) + '</span></div>' +
        '<div class="row big"><span>Total</span><span>' + M.kz(total) + '</span></div></div></section>' +

      '<form id="co" novalidate>' +
      '<section class="card" aria-labelledby="h-dados"><h2 id="h-dados">Os teus dados</h2>' +
        '<p class="lead">O entregador usa estes dados para te encontrar.</p>' +
        '<label for="f-name">Nome completo</label>' +
        '<input id="f-name" type="text" autocomplete="name" maxlength="100" value="' + esc(M.user.name) + '" required>' +
        '<label for="f-phone">Telemóvel</label>' +
        '<input id="f-phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" value="' + esc(M.user.phone) + '" required>' +
        '<p class="help">O entregador pode ligar para este número.</p>' +
        '<label for="f-addr">Morada de entrega</label>' +
        '<textarea id="f-addr" autocomplete="street-address" maxlength="300" placeholder="Rua, bairro, número da casa" required>' + esc(M.user.address) + '</textarea>' +
        '<label for="f-ref">Ponto de referência <span class="opt">(opcional)</span></label>' +
        '<input id="f-ref" type="text" maxlength="200" placeholder="Ex.: ao lado da farmácia, portão azul">' +
        '<div class="geo"><div class="t">Marcar o ponto de entrega no mapa <span class="opt" style="font-weight:500;color:#6B6578">(opcional)</span></div>' +
          '<p class="d">Usamos a localização uma única vez, agora, só para o entregador saber onde entregar. Não seguimos o teu movimento nem a guardamos além desta encomenda.</p>' +
          '<div id="geo-box"></div></div>' +
        '<label for="f-notes">Notas para a encomenda <span class="opt">(opcional)</span></label>' +
        '<textarea id="f-notes" maxlength="300" placeholder="Ex.: tocar à campainha, sem picante"></textarea>' +
      '</section>' +

      '<section class="card" aria-labelledby="h-pag"><h2 id="h-pag">Método de pagamento</h2>' +
        '<p class="lead">O pagamento é confirmado pela MOVA depois de enviares o comprovativo. Os dados para pagar aparecem a seguir.</p>' +
        pmHtml +
      '</section>' +

      '<p class="err" id="co-err" role="alert" hidden></p>' +
      '<button type="submit" class="cta" id="co-go"' + (methods.length ? '' : ' disabled') + '>Confirmar encomenda · ' + M.kz(total) + '</button>' +
      '<p class="fine">Ao confirmar, a MOVA recebe o teu pedido e prepara-o assim que o pagamento estiver confirmado.</p>' +
      '</form>';

    renderGeo('idle');
    $('co').addEventListener('submit', function (e) { e.preventDefault(); submitOrder(gs, total); });
    ['f-name', 'f-phone', 'f-addr'].forEach(function (id) {
      $(id).addEventListener('input', function () { this.removeAttribute('aria-invalid'); });
    });
  }

  /* ------------------------------------------------------------------ localização (uma vez, só ao tocar) */
  function renderGeo(state, msg) {
    var box = $('geo-box');
    if (!box) { return; }
    if (state === 'ok' && geo) {
      box.innerHTML = '<div class="geo-ok"><span>✓ Ponto marcado' + (geo.accuracy ? ' (precisão de cerca de ' + geo.accuracy + ' m)' : '') + '</span>' +
        '<span><a href="https://www.openstreetmap.org/?mlat=' + geo.lat + '&amp;mlon=' + geo.lng + '#map=17/' + geo.lat + '/' + geo.lng + '" target="_blank" rel="noopener noreferrer">Ver no mapa</a> ' +
        '<button type="button" id="geo-clear">Remover</button></span></div>';
      $('geo-clear').addEventListener('click', function () { geo = null; renderGeo('idle'); });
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
      renderGeo('idle', 'Este navegador não consegue obter a localização. Escreve a morada com o máximo de detalhe.');
      return;
    }
    renderGeo('busy');
    // Pedido único (getCurrentPosition). Nunca usamos watchPosition: não há seguimento.
    navigator.geolocation.getCurrentPosition(function (pos) {
      geo = { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)), accuracy: Math.round(pos.coords.accuracy || 0) };
      renderGeo('ok');
    }, function (err) {
      geo = null;
      var m = err && err.code === 1
        ? 'Sem permissão para a localização. Podes ativá-la nas definições do navegador ou continuar só com a morada.'
        : (err && err.code === 3
          ? 'Demorou demasiado a obter a localização. Tenta de novo ou continua só com a morada.'
          : 'Não foi possível obter a localização agora. Podes continuar só com a morada.');
      renderGeo('idle', m);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }

  /* ------------------------------------------------------------------ enviar a encomenda */
  function formError(msg, fieldId) {
    var e = $('co-err');
    e.textContent = msg;
    e.hidden = false;
    if (fieldId && $(fieldId)) { $(fieldId).setAttribute('aria-invalid', 'true'); $(fieldId).focus(); }
    else { e.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  }
  function submitOrder(gs, total) {
    if (submitting) { return; }
    $('co-err').hidden = true;
    ['f-name', 'f-phone', 'f-addr'].forEach(function (id) { $(id).removeAttribute('aria-invalid'); });
    var name = $('f-name').value.trim();
    var phone = $('f-phone').value.replace(/[\s().-]/g, '');
    var addr = $('f-addr').value.trim();
    var ref = $('f-ref').value.trim();
    var notes = $('f-notes').value.trim();
    var pmEl = document.querySelector('input[name="pm"]:checked');
    if (name.length < 2) { return formError('Indica o teu nome.', 'f-name'); }
    if (!/^\+?[0-9]{9,15}$/.test(phone)) { return formError('Indica um número de telemóvel válido.', 'f-phone'); }
    if (addr.length < 5) { return formError('Indica a morada de entrega (rua, bairro e casa).', 'f-addr'); }
    if (!pmEl) { return formError('Escolhe um método de pagamento.'); }

    submitting = true;
    var btn = $('co-go');
    btn.disabled = true;
    btn.textContent = 'A enviar a encomenda…';

    var items = M.cart.map(function (l) { return { product_id: l.pid, quantity: l.qty, options: l.opts || [], note: l.note || '' }; });
    G.rpc('place_order', {
      p_request_key: requestKey(),
      p_items: items,
      p_customer: { full_name: name, phone: phone, address: addr, reference: ref, notes: notes },
      p_payment_method: pmEl.value,
      p_location: geo ? { lat: geo.lat, lng: geo.lng, accuracy: geo.accuracy } : null
    }).then(function (r) {
      submitting = false;
      if (!r.ok || !r.data || !r.data.checkout_id) {
        btn.disabled = false;
        btn.textContent = 'Confirmar encomenda · ' + M.kz(total);
        var m = netMsg(r);
        if (/já não está disponível|já não existe|Escolha uma opção|Só pode escolher/.test(m)) { m += ' Volta ao carrinho para rever o pedido.'; }
        return formError(m);
      }
      M.cartClear();
      clearRequestKey();
      try { window.history.replaceState(null, '', '/finalizar?compra=' + r.data.checkout_id); } catch (e) { /* nada */ }
      showPay(r.data.checkout_id, { fresh: true, data: r.data });
    });
  }

  /* ------------------------------------------------------------------ 2. pagamento e comprovativo */
  function showPay(checkoutId, ctx) {
    ctx = ctx || {};
    head(ctx.fresh ? 'Encomenda recebida' : 'Pagamento', ctx.fresh ? 'Falta só o pagamento.' : 'Envia o comprovativo do teu pagamento.', '/Pedidos.dc.html');
    app.innerHTML = '<div class="spin">A carregar…</div>';
    G.api('GET', '/rest/v1/orders?select=id,code,total,status,stores(name),payments(id,method,status,amount,proof_path,review_note,payment_method_id)&checkout_id=eq.' + checkoutId + '&order=code.asc').then(function (r) {
      var orders = r.ok && Array.isArray(r.data) ? r.data : null;
      if ((!orders || !orders.length) && ctx.fresh && ctx.data) {
        // A encomenda foi criada mas a leitura falhou: mostramos o que o servidor acabou de responder.
        orders = (ctx.data.orders || []).map(function (o) {
          return { code: o.code, total: o.total, stores: { name: o.store }, payments: [{ method: ctx.data.method, status: 'pending', amount: o.total, proof_path: null, payment_method_id: null }] };
        });
      }
      if (!orders || !orders.length) {
        head('Pagamento', '', '/Pedidos.dc.html');
        app.innerHTML = '<section class="card hero-ok"><h2>Compra não encontrada</h2><p class="codes">' + (r.ok ? 'Não encontrámos esta compra na tua conta.' : esc(netMsg(r))) + '</p>' +
          '<div class="actions" style="margin-top:18px"><a class="cta" href="/Pedidos.dc.html">Ver os meus pedidos</a></div></section>';
        return;
      }
      renderPay(checkoutId, orders, ctx);
    });
  }

  function payState(orders) {
    var pays = [];
    orders.forEach(function (o) { (o.payments || []).forEach(function (p) { pays.push(p); }); });
    var first = pays[0] || {};
    var pm = null;
    M.paymentMethods.forEach(function (m) { if (m.id === first.payment_method_id || (!pm && m.name === first.method)) { pm = m; } });
    var st;
    if (pays.length && pays.every(function (p) { return p.status === 'confirmed'; })) { st = 'confirmed'; }
    else if (pays.some(function (p) { return p.status === 'rejected'; })) { st = 'rejected'; }
    else if (pays.length && pays.every(function (p) { return !!p.proof_path; })) { st = 'review'; }
    else if (pm && !pm.requiresProof) { st = 'cash'; }
    else { st = 'awaiting'; }
    var toPay = 0, note = '';
    pays.forEach(function (p) { if (p.status !== 'confirmed') { toPay += Number(p.amount) || 0; } if (p.status === 'rejected' && p.review_note) { note = p.review_note; } });
    return { state: st, pm: pm, method: first.method || '', toPay: toPay, note: note };
  }

  function renderPay(checkoutId, orders, ctx) {
    var ps = payState(orders);
    var codes = orders.map(function (o) { return o.code; }).join(', ');
    var html = '';

    if (ctx.fresh) {
      html += '<section class="card hero-ok"><div class="tick"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#1A6B3F" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>' +
        '<h2>Encomenda recebida!</h2><p class="codes">' + (orders.length > 1 ? 'Encomendas ' : 'Encomenda ') + esc(codes) + '</p></section>';
    }

    html += '<section class="card" aria-labelledby="h-st"><h2 id="h-st">' + ({
      confirmed: 'Pagamento confirmado',
      review: 'Comprovativo enviado',
      cash: 'Pagamento na entrega',
      rejected: 'O comprovativo foi recusado',
      awaiting: 'Pagamento'
    }[ps.state]) + '</h2>';

    orders.forEach(function (o) {
      html += '<div class="order-row"><span>' + esc(o.code) + ' · ' + esc((o.stores && o.stores.name) || 'Loja') + '</span><span>' + M.kz(o.total) + '</span></div>';
    });

    if (ps.state === 'confirmed') {
      html += '<p class="ok" style="margin-top:14px">O pagamento está confirmado. Podes acompanhar a encomenda em "Pedidos".</p>';
    } else if (ps.state === 'review') {
      html += '<p class="ok" style="margin-top:14px">Recebemos o teu comprovativo. A MOVA vai confirmar o pagamento e avisa-te aqui na app.</p>';
    } else if (ps.state === 'cash') {
      html += '<div class="pay-total"><span class="l">A pagar na entrega</span><span class="v">' + M.kz(ps.toPay) + '</span></div>' +
        '<p class="help" style="margin-top:10px">' + esc((ps.pm && ps.pm.instructions) || 'Paga em dinheiro ao entregador quando receberes a encomenda.') + '</p>';
    } else {
      if (ps.state === 'rejected') {
        html += '<p class="err" style="margin-top:14px">' + esc(ps.note ? 'Motivo: ' + ps.note : 'A MOVA não conseguiu confirmar o pagamento.') + ' Envia um novo comprovativo.</p>';
      }
      html += '<div class="pay-total"><span class="l">Valor a pagar</span><span class="v">' + M.kz(ps.toPay) + '</span></div>';
      if (ps.pm) {
        html += '<div class="kv"><div class="k">Método</div><div class="v"><span>' + esc(ps.pm.name) + '</span></div></div>';
        if (ps.pm.holder) { html += '<div class="kv"><div class="k">Titular</div><div class="v"><span>' + esc(ps.pm.holder) + '</span></div></div>'; }
        if (ps.pm.details) { html += '<div class="kv"><div class="k">Dados para pagar</div><div class="v"><span id="pm-details">' + esc(ps.pm.details) + '</span><button type="button" id="copy">Copiar</button></div></div>'; }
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

    html += '<div class="actions"><a class="cta' + (ps.state === 'awaiting' || ps.state === 'rejected' ? ' alt' : '') + '" href="/Pedidos.dc.html">Acompanhar pedido</a>' +
      '<a class="cta alt" href="/">Voltar ao início</a></div>';
    app.innerHTML = html;
    bindPay(checkoutId);
  }

  function bindPay(checkoutId) {
    var copy = $('copy');
    if (copy) {
      copy.addEventListener('click', function () {
        var txt = $('pm-details').textContent;
        var done = function () { copy.textContent = 'Copiado'; setTimeout(function () { copy.textContent = 'Copiar'; }, 1800); };
        if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(txt).then(done, done); } else { done(); }
      });
    }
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
        showPay(checkoutId, {});
      }, function (e) {
        err.textContent = (e && e.message) || 'Não foi possível enviar o comprovativo. Tenta de novo.';
        err.hidden = false;
        send.disabled = false; pick.disabled = false;
        send.textContent = 'Enviar comprovativo';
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
