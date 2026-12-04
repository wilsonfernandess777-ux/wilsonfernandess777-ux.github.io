/* MOVA Administração · Notificações.
   O administrador escreve um aviso (título, mensagem e, se quiser, uma loja ou um produto para abrir) e escolhe quem o recebe:
   todos os clientes, quem ainda não comprou, quem não compra há 30 dias, os melhores clientes ou um cliente.
   1) A função admin_send_notification (Supabase) cria o aviso dentro da app de cada cliente e regista o envio.
   2) A Edge Function notify-push envia o mesmo aviso para o ecrã do telemóvel de quem ativou as notificações (push padrão, enviado pelo Supabase).
      O painel mostra quantos telemóveis estão registados; quem não ativou vê o aviso só dentro da app. */
(function () {
  'use strict';
  var A = window.MovaAdmin;
  if (!A) { return; }
  var esc = A.esc, ic = A.ic, api = A.api, toast = A.toast;

  var AUDIENCES = [
    { id: 'all', label: 'Todos os clientes', hint: 'Todos os clientes com conta ativa.' },
    { id: 'new', label: 'Quem ainda não comprou', hint: 'Clientes que ainda não fizeram nenhuma encomenda. Bom para o primeiro pedido.' },
    { id: 'inactive', label: 'Quem não compra há 30 dias', hint: 'Clientes que já compraram, mas a última encomenda foi há mais de 30 dias.' },
    { id: 'top', label: 'Melhores clientes', hint: 'Os 20 clientes que mais pagaram até agora.' },
    { id: 'one', label: 'Um cliente', hint: 'Só um cliente, à tua escolha.' }
  ];
  var AUD_LABEL = {};
  AUDIENCES.forEach(function (a) { AUD_LABEL[a.id] = a.label; });
  var PUSH_TAG = {
    sent: ['tag tag-ok', 'Push enviado'],
    nobody: ['tag', 'Ninguém com push ativo'],
    not_configured: ['tag tag-off', 'Push por ligar'],
    failed: ['tag tag-off', 'Push falhou'],
    none: ['tag', 'Só dentro da app']
  };
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function alive(el) { return !!(el && document.body.contains(el)); }
  function two(n) { return ('0' + n).slice(-2); }
  function fmtWhen(iso) {
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '—' : two(d.getDate()) + '/' + two(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + two(d.getHours()) + ':' + two(d.getMinutes());
  }
  function clean(q) { return String(q || '').replace(/[*%,()\\]/g, ' ').trim().slice(0, 40); }
  function custTitle(c) { return (c.full_name || c.phone || 'Cliente') + (c.full_name && c.phone ? ' · ' + c.phone : ''); }

  var pushConfigured = null; // null = ainda não sabemos
  var pushDevices = null;    // quantos telemóveis estão registados
  function loadPushStatus() {
    if (pushConfigured !== null) { return Promise.resolve(pushConfigured); }
    return api('POST', '/functions/v1/notify-push', { body: { action: 'status' } }).then(function (r) {
      pushConfigured = r.ok && r.data && r.data.ok ? !!r.data.configured : null;
      pushDevices = r.ok && r.data && typeof r.data.devices === 'number' ? r.data.devices : null;
      return pushConfigured;
    });
  }

  function view(el, sub) {
    var S = { audience: 'all', customer: '', customerLabel: '', title: '', body: '', dest: 'main', store: '', product: '', productLabel: '', count: null, countBusy: false, sending: false, confirm: false };
    var stores = null, countSeq = 0, result = null;

    el.innerHTML =
      '<div class="mod-head"><div><h2 class="mod-title">Notificações</h2><p class="card-sub">Envia um aviso aos clientes: uma oferta, uma novidade ou um lembrete para comprar. Os avisos de cada compra (compra registada, comprovativo, pagamento confirmado ou recusado, a preparar, a caminho, entregue) e os cupões novos seguem sozinhos, na app e no telemóvel.</p></div></div>' +
      '<div id="nt-push"></div><div id="nt-result"></div>' +
      '<section class="card" aria-labelledby="h-nt"><div class="card-head"><h2 class="card-title" id="h-nt">Novo aviso</h2></div>' +
      '<form class="form" id="nt-form" novalidate><div class="gate-error form-error" id="nt-err" role="alert" hidden></div>' +
      '<div class="fld full"><label class="gate-label" for="nt-aud">Quem recebe</label><select class="gate-input" id="nt-aud">' +
        AUDIENCES.map(function (a) { return '<option value="' + a.id + '">' + esc(a.label) + '</option>'; }).join('') + '</select>' +
        '<p class="fhint" id="nt-aud-hint"></p><p class="nt-count" id="nt-count" role="status" aria-live="polite"></p></div>' +
      '<div class="fld full" id="nt-one" hidden><label class="gate-label" for="nt-cq">Cliente</label>' +
        '<input class="gate-input" id="nt-cq" type="search" placeholder="Pesquisar por nome ou telemóvel" maxlength="40" autocomplete="off">' +
        '<select class="gate-input nt-gap" id="nt-cs" aria-label="Escolher cliente"><option value="">Pesquisa acima para escolher</option></select></div>' +
      '<div class="fld full"><label class="gate-label" for="nt-title">Título <span class="req">*</span></label>' +
        '<input class="gate-input" id="nt-title" type="text" maxlength="80" placeholder="Ex.: Hoje há entrega rápida no Huambo" autocomplete="off">' +
        '<p class="fhint"><span id="nt-title-n">0</span>/80</p></div>' +
      '<div class="fld full"><label class="gate-label" for="nt-body">Mensagem</label>' +
        '<textarea class="gate-input" id="nt-body" maxlength="300" rows="3" placeholder="Ex.: Pede agora e recebe em casa. Tudo perto. Tudo chega."></textarea>' +
        '<p class="fhint"><span id="nt-body-n">0</span>/300</p></div>' +
      '<div class="fld full"><label class="gate-label" for="nt-dest">Ao tocar no aviso, abre</label><select class="gate-input" id="nt-dest">' +
        '<option value="main">O início da app</option><option value="store">Uma loja</option><option value="product">Um produto</option></select></div>' +
      '<div class="fld full" id="nt-store" hidden><label class="gate-label" for="nt-ss">Loja</label><select class="gate-input" id="nt-ss"><option value="">A carregar…</option></select></div>' +
      '<div class="fld full" id="nt-prod" hidden><label class="gate-label" for="nt-pq">Produto</label>' +
        '<input class="gate-input" id="nt-pq" type="search" placeholder="Pesquisar produto pelo nome" maxlength="40" autocomplete="off">' +
        '<select class="gate-input nt-gap" id="nt-ps" aria-label="Escolher produto"><option value="">Pesquisa acima para escolher</option></select></div>' +
      '<div class="fld full"><span class="gate-label">Como o cliente vai ver</span>' +
        '<div class="nt-prev" aria-hidden="true"><img src="/brand/mova-mark-200.webp" alt="" width="40" height="40"><div><div class="nt-prev-app">MOVA · agora</div>' +
        '<div class="nt-prev-t" id="nt-pt">O teu título aparece aqui</div><div class="nt-prev-b" id="nt-pb"></div></div></div></div>' +
      '<div class="nt-confirm" id="nt-confirm" hidden role="alertdialog" aria-labelledby="nt-confirm-t"><p id="nt-confirm-t"></p>' +
        '<div class="form-actions"><button class="btn gate-btn-inline" type="button" id="nt-yes">Enviar agora</button><button class="btn btn-ghost" type="button" id="nt-no">Voltar</button></div></div>' +
      '<div class="form-actions" id="nt-actions"><button class="btn gate-btn-inline" type="submit" id="nt-send">' + ic('bell', 18) + 'Rever e enviar</button></div>' +
      '</form></section>' +
      '<section class="card" aria-labelledby="h-nh"><div class="card-head"><h2 class="card-title" id="h-nh">Avisos enviados</h2></div><div id="nt-hist"><p class="muted">A carregar…</p></div></section>';

    function $(id) { return el.querySelector('#' + id); }
    var f = { aud: $('nt-aud'), hint: $('nt-aud-hint'), count: $('nt-count'), one: $('nt-one'), cq: $('nt-cq'), cs: $('nt-cs'), title: $('nt-title'), body: $('nt-body'),
      dest: $('nt-dest'), storeBox: $('nt-store'), ss: $('nt-ss'), prodBox: $('nt-prod'), pq: $('nt-pq'), ps: $('nt-ps'), err: $('nt-err'), confirm: $('nt-confirm'),
      actions: $('nt-actions'), send: $('nt-send') };

    /* ---- aviso sobre o push no telemóvel */
    function paintPush() {
      var box = $('nt-push');
      if (!box) { return; }
      if (pushConfigured === true && pushDevices === 0) { box.innerHTML = '<div class="banner-info" role="status">' + ic('info', 20) + '<span><strong>Push pronto, mas ainda nenhum telemóvel o ativou.</strong> Os avisos chegam já dentro da app (no sino e em «Novidades»). Para receberem também no ecrã do telemóvel, cada cliente toca em «Permitir» nas notificações da app.</span></div>'; }
      else if (pushConfigured === true) { box.innerHTML = '<div class="banner-ok" role="status">' + ic('check', 20) + '<span><strong>Push no telemóvel ligado' + (pushDevices ? ' (' + pushDevices + (pushDevices === 1 ? ' telemóvel registado' : ' telemóveis registados') + ')' : '') + '.</strong> Quem ativou as notificações recebe o aviso no ecrã do telemóvel. Os restantes veem-no dentro da app.</span></div>'; }
      else if (pushConfigured === false) { box.innerHTML = '<div class="banner-info" role="status">' + ic('info', 20) + '<span><strong>Push no telemóvel indisponível.</strong> Por agora o aviso chega só dentro da app (no sino e em «Novidades»).</span></div>'; }
      else { box.innerHTML = ''; }
    }
    loadPushStatus().then(function () { if (alive(el)) { paintPush(); } });

    /* ---- público e contagem */
    function paintAudience() {
      var a = AUDIENCES.filter(function (x) { return x.id === S.audience; })[0];
      f.hint.textContent = a ? a.hint : '';
      f.one.hidden = S.audience !== 'one';
    }
    function paintCount() {
      var t = '';
      if (S.countBusy) { t = 'A contar…'; }
      else if (S.count === null) { t = ''; }
      else if (S.count === 0) { t = 'Nenhum cliente neste grupo por agora.'; }
      else { t = 'Vai chegar a ' + S.count + (S.count === 1 ? ' cliente.' : ' clientes.'); }
      f.count.textContent = t;
      f.count.className = 'nt-count' + (S.count === 0 ? ' nt-count-zero' : '');
    }
    function loadCount() {
      var seq = ++countSeq;
      if (S.audience === 'one' && !S.customer) { S.count = null; S.countBusy = false; paintCount(); return; }
      S.countBusy = true; paintCount();
      api('POST', '/rest/v1/rpc/admin_notify_count', { body: { p_audience: S.audience, p_customer: S.audience === 'one' ? S.customer : null } }).then(function (r) {
        if (!alive(el) || seq !== countSeq) { return; }
        S.countBusy = false;
        S.count = r.ok && typeof r.data === 'number' ? r.data : null;
        paintCount();
      });
    }

    /* ---- escolher um cliente */
    var cTimer = null;
    function paintCustomers(list) {
      f.cs.innerHTML = (list.length ? '<option value="">Escolhe um cliente</option>' : '<option value="">Nenhum cliente encontrado</option>') +
        list.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === S.customer ? ' selected' : '') + '>' + esc(custTitle(c)) + '</option>'; }).join('');
    }
    function searchCustomers() {
      api('POST', '/rest/v1/rpc/admin_customers', { body: { p_search: clean(f.cq.value) || null, p_sort: 'recent', p_limit: 8, p_offset: 0 } }).then(function (r) {
        if (!alive(el)) { return; }
        paintCustomers(r.ok && Array.isArray(r.data) ? r.data : []);
      });
    }
    f.cq.oninput = function () { window.clearTimeout(cTimer); cTimer = window.setTimeout(searchCustomers, 300); };
    f.cs.onchange = function () { S.customer = f.cs.value; S.customerLabel = f.cs.options[f.cs.selectedIndex] ? f.cs.options[f.cs.selectedIndex].text : ''; loadCount(); };

    /* ---- destino: loja ou produto */
    function paintStores() {
      f.ss.innerHTML = (stores && stores.length ? '<option value="">Escolhe a loja</option>' : '<option value="">Ainda não há lojas ativas</option>') +
        (stores || []).map(function (s) { return '<option value="' + esc(s.id) + '"' + (s.id === S.store ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('');
    }
    function ensureStores() {
      if (stores) { return; }
      api('GET', '/rest/v1/stores?select=id,name&is_active=eq.true&order=name.asc&limit=200').then(function (r) {
        if (!alive(el)) { return; }
        stores = r.ok && Array.isArray(r.data) ? r.data : [];
        paintStores();
      });
    }
    var pTimer = null;
    function searchProducts() {
      var q = clean(f.pq.value);
      api('GET', '/rest/v1/products?select=id,name,stores(name)&is_available=eq.true' + (q ? '&name=ilike.' + encodeURIComponent('*' + q + '*') : '') + '&order=name.asc&limit=15').then(function (r) {
        if (!alive(el)) { return; }
        var list = r.ok && Array.isArray(r.data) ? r.data : [];
        f.ps.innerHTML = (list.length ? '<option value="">Escolhe um produto</option>' : '<option value="">Nenhum produto encontrado</option>') +
          list.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === S.product ? ' selected' : '') + '>' + esc(p.name + (p.stores && p.stores.name ? ' · ' + p.stores.name : '')) + '</option>'; }).join('');
      });
    }
    f.pq.oninput = function () { window.clearTimeout(pTimer); pTimer = window.setTimeout(searchProducts, 300); };
    f.ps.onchange = function () { S.product = f.ps.value; };
    f.ss.onchange = function () { S.store = f.ss.value; };
    f.dest.onchange = function () {
      S.dest = f.dest.value;
      f.storeBox.hidden = S.dest !== 'store';
      f.prodBox.hidden = S.dest !== 'product';
      if (S.dest === 'store') { ensureStores(); }
      if (S.dest === 'product' && f.ps.options.length < 2) { searchProducts(); }
    };

    /* ---- texto e pré-visualização */
    function paintPreview() {
      $('nt-pt').textContent = S.title.trim() || 'O teu título aparece aqui';
      $('nt-pb').textContent = S.body.trim();
      $('nt-title-n').textContent = String(S.title.length);
      $('nt-body-n').textContent = String(S.body.length);
    }
    f.title.oninput = function () { S.title = f.title.value; paintPreview(); };
    f.body.oninput = function () { S.body = f.body.value; paintPreview(); };
    if (A.aiAttach) {
      A.aiAttach(f.body.closest('.fld'), {
        task: 'notification', needBrief: true, briefLabel: 'Sobre o quê é o aviso?', briefPlaceholder: 'Ex.: entrega grátis hoje no Huambo em pedidos acima de Kz 10.000',
        apply: function (o) { A.aiSetValue(f.title, o.title); A.aiSetValue(f.body, o.body); }
      });
    }
    f.aud.onchange = function () { S.audience = f.aud.value; S.confirm = false; f.confirm.hidden = true; paintAudience(); loadCount(); if (S.audience === 'one' && f.cs.options.length < 2) { searchCustomers(); } };

    function link() {
      if (S.dest === 'store') { return S.store && UUID.test(S.store) ? 'Restaurante.dc.html?loja=' + S.store : null; }
      if (S.dest === 'product') { return S.product && UUID.test(S.product) ? 'Produto.dc.html?produto=' + S.product : null; }
      return 'Main.dc.html';
    }
    function problem() {
      if (!S.title.trim()) { return 'Escreve um título para o aviso.'; }
      if (S.audience === 'one' && !S.customer) { return 'Escolhe o cliente que vai receber o aviso.'; }
      if (S.dest === 'store' && !S.store) { return 'Escolhe a loja que o aviso deve abrir, ou muda para «O início da app».'; }
      if (S.dest === 'product' && !S.product) { return 'Escolhe o produto que o aviso deve abrir, ou muda para «O início da app».'; }
      if (S.count === 0) { return 'Não há clientes neste grupo. Escolhe outro público.'; }
      return '';
    }
    function showErr(msg) { f.err.textContent = msg; f.err.hidden = !msg; if (msg) { f.err.scrollIntoView({ block: 'center', behavior: 'smooth' }); } }

    $('nt-form').onsubmit = function (e) {
      e.preventDefault();
      if (S.sending) { return; }
      var p = problem();
      showErr(p);
      if (p) { return; }
      var who = S.audience === 'one' ? (S.customerLabel || 'o cliente escolhido') : (S.count === null ? 'os clientes' : S.count + (S.count === 1 ? ' cliente' : ' clientes'));
      $('nt-confirm-t').textContent = 'Enviar «' + S.title.trim() + '» a ' + who + ' (' + AUD_LABEL[S.audience].toLowerCase() + ')? Depois de enviado não se pode desfazer.';
      S.confirm = true; f.confirm.hidden = false; f.actions.hidden = true;
      $('nt-yes').focus();
    };
    $('nt-no').onclick = function () { S.confirm = false; f.confirm.hidden = true; f.actions.hidden = false; f.send.focus(); };

    function paintResult() {
      var box = $('nt-result');
      if (!box) { return; }
      if (!result) { box.innerHTML = ''; return; }
      var cls = result.kind === 'ok' ? 'banner-ok' : (result.kind === 'warn' ? 'banner-info' : 'gate-error');
      box.innerHTML = '<div class="' + cls + '" role="status">' + ic(result.kind === 'err' ? 'alert' : (result.kind === 'ok' ? 'check' : 'info'), 20) + '<span>' + result.html + '</span></div>';
    }

    $('nt-yes').onclick = function () {
      if (S.sending) { return; }
      S.sending = true;
      var yes = $('nt-yes'), no = $('nt-no');
      yes.disabled = true; no.disabled = true; yes.textContent = 'A enviar…';
      api('POST', '/rest/v1/rpc/admin_send_notification', { body: { p_title: S.title.trim(), p_body: S.body.trim() || null, p_link: link(), p_audience: S.audience, p_customer: S.audience === 'one' ? S.customer : null } }).then(function (r) {
        if (!alive(el)) { return; }
        if (!r.ok || !r.data || !r.data.campaign_id) {
          S.sending = false; yes.disabled = false; no.disabled = false; yes.textContent = 'Enviar agora';
          S.confirm = false; f.confirm.hidden = true; f.actions.hidden = false;
          showErr(r.error || 'Não foi possível enviar o aviso. Tenta de novo.');
          return;
        }
        var n = r.data.recipients, dentro = '<strong>Aviso enviado a ' + n + (n === 1 ? ' cliente' : ' clientes') + '.</strong> Já aparece dentro da app.';
        result = { kind: 'ok', html: dentro + ' A enviar também para o telemóvel…' }; paintResult();
        api('POST', '/functions/v1/notify-push', { body: { action: 'send', campaign_id: r.data.campaign_id } }).then(function (p) {
          if (!alive(el)) { return; }
          var st = p.ok && p.data ? p.data.push : 'failed';
          if (st === 'sent') { pushConfigured = true; var dv = p.data && p.data.delivered; result = { kind: 'ok', html: dentro + ' Também enviado para ' + (dv ? dv + (dv === 1 ? ' telemóvel' : ' telemóveis') : 'o telemóvel de quem ativou as notificações') + '.' }; }
          else if (st === 'nobody') { pushConfigured = true; pushDevices = 0; result = { kind: 'ok', html: dentro + ' Ainda ninguém tem as notificações do telemóvel ativas, por isso só viram dentro da app.' }; }
          else if (st === 'not_configured') { pushConfigured = false; result = { kind: 'warn', html: dentro + ' O push no telemóvel está indisponível neste momento.' }; }
          else { result = { kind: 'warn', html: dentro + ' O envio para o telemóvel falhou' + (p.data && p.data.detail ? ' (' + esc(p.data.detail) + ')' : '') + '. Os clientes veem o aviso dentro da app.' }; }
          paintPush(); paintResult(); loadHistory();
        });
        // limpa o formulário para o próximo aviso
        S.title = ''; S.body = ''; S.sending = false; S.confirm = false;
        f.title.value = ''; f.body.value = ''; f.confirm.hidden = true; f.actions.hidden = false;
        yes.disabled = false; no.disabled = false; yes.textContent = 'Enviar agora';
        paintPreview(); showErr('');
        $('nt-result').scrollIntoView({ block: 'start', behavior: 'smooth' });
        toast('Aviso enviado a ' + n + (n === 1 ? ' cliente.' : ' clientes.'));
        loadCount();
      });
    };

    /* ---- histórico */
    function loadHistory() {
      api('GET', '/rest/v1/notification_campaigns?select=id,title,body,link,audience,recipients,push_status,created_at&order=created_at.desc&limit=30').then(function (r) {
        var box = $('nt-hist');
        if (!alive(el) || !box) { return; }
        if (!r.ok) { box.innerHTML = '<p class="mod-err">' + esc(r.error || 'Não foi possível carregar o histórico.') + '</p>'; return; }
        var list = Array.isArray(r.data) ? r.data : [];
        if (!list.length) { box.innerHTML = '<p class="muted">Ainda não enviaste nenhum aviso. O primeiro aparece aqui.</p>'; return; }
        box.innerHTML = '<ul class="lst">' + list.map(function (c) {
          var pt = PUSH_TAG[c.push_status] || PUSH_TAG.none;
          return '<li class="li"><div class="li-body"><div class="li-title">' + esc(c.title) + '</div>' + (c.body ? '<div class="li-meta">' + esc(c.body) + '</div>' : '') +
            '<div class="li-tags"><span class="tag tag-brand">' + esc(AUD_LABEL[c.audience] || c.audience) + '</span><span class="tag">' + esc(A.int(c.recipients)) + (c.recipients === 1 ? ' cliente' : ' clientes') + '</span>' +
            '<span class="' + pt[0] + '">' + esc(pt[1]) + '</span><span class="tag">' + esc(fmtWhen(c.created_at)) + '</span></div></div></li>';
        }).join('') + '</ul>';
      });
    }

    /* ---- arranque (com um cliente já escolhido, vindo da lista de clientes) */
    paintAudience(); paintPreview();
    if (sub && UUID.test(sub)) {
      api('GET', '/rest/v1/customers?select=id,full_name,phone&id=eq.' + encodeURIComponent(sub) + '&limit=1').then(function (r) {
        if (!alive(el)) { return; }
        var c = r.ok && Array.isArray(r.data) && r.data[0];
        if (!c) { loadCount(); return; }
        S.audience = 'one'; S.customer = c.id; S.customerLabel = custTitle(c);
        f.aud.value = 'one'; paintAudience();
        f.cs.innerHTML = '<option value="' + esc(c.id) + '" selected>' + esc(custTitle(c)) + '</option>';
        loadCount();
        f.title.focus();
      });
    } else { loadCount(); }
    loadHistory();
  }

  A.register('notificacoes', { mount: function (el, sub) { view(el, sub); } });
})();
