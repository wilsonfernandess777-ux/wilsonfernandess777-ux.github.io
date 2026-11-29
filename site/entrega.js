/* MOVA · Onde entregamos (editar). O cliente muda o ponto de referência, o bairro/morada e a localização (GPS).
   - A localização só é pedida quando o cliente toca no botão (o telemóvel mostra a sua caixa de permissão).
   - Guardamos UMA coordenada na conta, para o entregador chegar ao sítio certo. Não há seguimento.
   - O administrador vê esta localização na ficha do cliente. O cliente pode removê-la aqui. */
(function () {
  'use strict';
  var M = window.MOVA, G = window.MovaCustomer, Geo = window.MovaGeo, app = document.getElementById('app');
  var geo = null, busy = false, warn = '';
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  var WARN = {
    denied: 'A localização está bloqueada neste navegador. Ativa-a nas definições do site (cadeado junto ao endereço) e tenta de novo, ou escreve o ponto de referência acima.',
    unavailable: 'Não foi possível obter a localização agora. Tenta num sítio com melhor sinal.',
    timeout: 'Demorou demasiado a obter a localização. Tenta de novo.',
    unsupported: 'Este navegador não permite obter a localização. Escreve o ponto de referência acima.'
  };
  function renderGeo() {
    var box = document.getElementById('geo-box');
    if (!box) { return; }
    var html = '';
    if (geo) {
      html = '<div class="geo-ok"><span>✓ ' + (geo.fresh ? 'Ponto marcado (toca em Guardar)' : 'Localização guardada') + (geo.accuracy ? ' · precisão de cerca de ' + geo.accuracy + ' m' : '') + '</span>' +
        '<span><a href="' + esc(Geo.mapUrl(geo.lat, geo.lng)) + '" target="_blank" rel="noopener noreferrer">Ver no mapa</a><button type="button" id="geo-clear">Remover</button></span></div>' +
        '<button type="button" class="btn-line" id="geo-go"' + (busy ? ' disabled' : '') + '>' + (busy ? 'A obter a localização…' : 'Atualizar: estou noutro sítio') + '</button>';
    } else {
      html = '<button type="button" class="btn-line" id="geo-go"' + (busy ? ' disabled' : '') + '>' + (busy ? 'A obter a localização…' : 'Usar a minha localização') + '</button>';
    }
    if (warn) { html += '<p class="geo-warn" role="status">' + esc(warn) + '</p>'; }
    box.innerHTML = html;
    var go = document.getElementById('geo-go'), clr = document.getElementById('geo-clear');
    if (go) { go.onclick = ask; }
    if (clr) { clr.onclick = function () { geo = null; warn = ''; renderGeo(); }; }
  }
  function ask() {
    if (busy) { return; }
    busy = true; warn = ''; renderGeo();
    Geo.locate().then(function (pos) {
      busy = false;
      if (pos.error) { warn = WARN[pos.error] || WARN.unavailable; renderGeo(); return; }
      geo = { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, fresh: true };
      renderGeo();
    });
  }
  function draw() {
    var u = M.user || {};
    if (u.lat != null && u.lng != null) { geo = { lat: u.lat, lng: u.lng, accuracy: u.accuracy || 0, fresh: false }; }
    app.innerHTML =
      '<form class="card" id="f" novalidate aria-labelledby="h-e">' +
        '<h2 id="h-e">O teu ponto de entrega</h2>' +
        '<p class="lead">O entregador usa isto para te encontrar. Aparece já preenchido nas tuas próximas compras.</p>' +
        '<label for="f-ref">Ponto de referência</label>' +
        '<input id="f-ref" type="text" maxlength="200" autocomplete="off" placeholder="Ex.: Bairro Académico, casa azul ao lado da farmácia" value="' + esc(u.reference || '') + '">' +
        '<label for="f-addr">Bairro ou morada</label>' +
        '<input id="f-addr" type="text" maxlength="160" autocomplete="street-address" placeholder="Ex.: Bairro Académico, Huambo" value="' + esc(u.address || '') + '">' +
        '<div class="geo" style="margin-top:18px"><div class="t">Localização exata (GPS)</div>' +
          '<p class="d">Pedimos a localização só quando tocas no botão e guardamos um único ponto, para o entregador chegar ao sítio certo. Não seguimos o teu movimento.</p>' +
          '<div id="geo-box"></div></div>' +
        '<div id="msg" role="status" style="margin-top:14px" hidden></div>' +
        '<button class="cta" type="submit" id="save">Guardar</button>' +
      '</form>';
    renderGeo();
    var form = document.getElementById('f'), msg = document.getElementById('msg'), save = document.getElementById('save');
    form.onsubmit = function (e) {
      e.preventDefault();
      if (save.disabled) { return; }
      var ref = document.getElementById('f-ref').value.trim(), addr = document.getElementById('f-addr').value.trim();
      save.disabled = true; save.textContent = 'A guardar…'; msg.hidden = true;
      var body = { delivery_reference: ref || null, address: addr || null, delivery_lat: geo ? geo.lat : null, delivery_lng: geo ? geo.lng : null, delivery_accuracy_m: geo ? geo.accuracy : null };
      var uid = G.session().user.id;
      G.api('PATCH', '/rest/v1/customers?id=eq.' + encodeURIComponent(uid), { body: body, prefer: 'return=minimal' }).then(function (r) {
        save.disabled = false; save.textContent = 'Guardar';
        if (!r.ok) { msg.className = 'err'; msg.textContent = 'Não foi possível guardar. Tenta de novo.'; msg.hidden = false; return; }
        M.user.reference = ref; M.user.address = addr; M.user.lat = body.delivery_lat; M.user.lng = body.delivery_lng; M.user.accuracy = body.delivery_accuracy_m;
        if (geo) { geo.fresh = false; renderGeo(); }
        msg.className = 'ok'; msg.textContent = 'Guardado. É aqui que vamos entregar.'; msg.hidden = false;
        if (window.MovaSound) { window.MovaSound.play('success'); }
      });
    };
  }
  function start() { draw(); }
  if (M && M.ready) { start(); } else { document.addEventListener('mova:ready', start); }
})();
