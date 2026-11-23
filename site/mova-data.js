/* MOVA · dados da app do cliente.
   Lê o catálogo REAL do Supabase (categorias, lojas, produtos, opções, banners e secções da página inicial)
   e monta o objeto window.MOVA que os ecrãs já usavam, com a mesma forma. Só depois de os dados chegarem é
   que o motor dos ecrãs (support.js) arranca, por isso os ecrãs nunca veem dados a meio.
   O carrinho vive no navegador (um por cliente) e só vira encomenda no servidor, em /finalizar.

   Cada ecrã inclui este ficheiro com:
     data-needs="orders,me,payments,notifs"   dados extra, só nos ecrãs que precisam deles
     data-runtime="off"                        não arrancar o motor de ecrãs (páginas simples, como /finalizar)
   Sem chaves secretas: só a chave PÚBLICA de /config.js; a proteção está nas políticas RLS. */
(function () {
  'use strict';

  var SCRIPT = document.currentScript;
  var NEEDS = ((SCRIPT && SCRIPT.getAttribute('data-needs')) || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  var RUNTIME = !(SCRIPT && SCRIPT.getAttribute('data-runtime') === 'off');
  var CFG = window.MOVA_CONFIG;
  var G = window.MovaCustomer;

  function kz(n) { return 'Kz ' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function num(n) { return String(n).replace('.', ','); }

  var tones = {
    grill:   'linear-gradient(140deg,#4A210C 0%,#A8531A 55%,#F0A04B 100%)',
    pizza:   'linear-gradient(140deg,#5C130C 0%,#C23B22 55%,#F4A261 100%)',
    stew:    'linear-gradient(140deg,#4D2410 0%,#9A4A1C 55%,#DDA15E 100%)',
    fresh:   'linear-gradient(140deg,#143D2A 0%,#2F7D52 55%,#9ACD8E 100%)',
    pharma:  'linear-gradient(140deg,#10425A 0%,#2380A0 55%,#8ACDDE 100%)',
    tech:    'linear-gradient(140deg,#180D32 0%,#3C1C96 55%,#7C55EE 100%)',
    fashion: 'linear-gradient(140deg,#561A41 0%,#A93F77 55%,#F0A6C6 100%)',
    beauty:  'linear-gradient(140deg,#4B2160 0%,#8E4DB8 55%,#DDB3F0 100%)',
    home:    'linear-gradient(140deg,#2E2748 0%,#5F5784 55%,#B8B0D8 100%)',
    drink:   'linear-gradient(140deg,#6E1522 0%,#BF3547 55%,#F5A0A6 100%)',
    bakery:  'linear-gradient(140deg,#6B4318 0%,#C98F3F 55%,#F5D79A 100%)',
    night:   'linear-gradient(140deg,#180D32 0%,#2E1A63 55%,#5A3FA8 100%)'
  };

  var DEFAULT_TITLES = {
    banners: '', categories: 'Categorias', popular: 'Restaurantes populares', ordered: 'Mais pedidos',
    featured: 'Produtos em destaque', promos: 'Promoções especiais', recommended: 'Lojas recomendadas'
  };
  var MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

  var M = {
    kz: kz,
    num: num,
    tones: tones,
    brand: { name: 'Mova', slogan: 'Tudo perto. Tudo chega.' },
    city: 'Huambo',
    user: { name: '', phone: '', email: '', address: '' },
    categories: [],
    banners: [],
    stores: [],
    products: [],
    options: {},
    home: {},
    paymentMethods: [],
    notifications: [],
    unread: 0,
    cart: [],
    cartNotice: '',
    orders: { active: [], past: [] }
  };
  window.MOVA = M;

  Object.keys(DEFAULT_TITLES).forEach(function (k, i) { M.home[k] = { title: DEFAULT_TITLES[k], visible: true, order: i }; });

  /* ---------------------------------------------------------------- utilitários */
  function byId(list, id) { for (var i = 0; i < list.length; i++) { if (list[i].id === id) { return list[i]; } } return null; }
  M.store = function (id) { return byId(M.stores, id); };
  M.product = function (id) { return byId(M.products, id); };
  M.category = function (id) { return byId(M.categories, id); };
  M.discount = function (p) { return p.old ? Math.round((1 - p.price / p.old) * 100) : 0; };
  M.cartCount = function () { var n = 0; for (var i = 0; i < M.cart.length; i++) { n += M.cart[i].qty; } return n; };

  function imgUrl(path) { return path && CFG ? CFG.supabaseUrl + '/storage/v1/object/public/catalog/' + path : ''; }
  function initialsOf(name) {
    var w = String(name || '').trim().split(/\s+/).filter(Boolean);
    return ((w[0] || '?').charAt(0) + (w.length > 1 ? w[1].charAt(0) : '')).toUpperCase();
  }
  function etaText(a, b) {
    if (a != null && b != null) { return a === b ? a + ' min' : a + '–' + b + ' min'; }
    if (b != null) { return 'até ' + b + ' min'; }
    if (a != null) { return a + ' min'; }
    return '';
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmtWhen(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) { return ''; }
    var now = new Date();
    var hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
    if (d.toDateString() === now.toDateString()) { return 'Hoje, ' + hm; }
    return pad(d.getDate()) + ' ' + MONTHS[d.getMonth()] + ', ' + hm;
  }
  function fmtDay(iso) {
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '' : pad(d.getDate()) + ' ' + MONTHS[d.getMonth()];
  }
  function sortBy(list, fn) { return list.slice().sort(function (a, b) { var x = fn(a), y = fn(b); return x < y ? -1 : (x > y ? 1 : 0); }); }
  M.fmtWhen = fmtWhen;
  M.imgUrl = imgUrl;

  /* ---------------------------------------------------------------- pedidos à API */
  function rest(path, authed) {
    return G.api('GET', '/rest/v1/' + path, authed ? {} : { anon: true });
  }

  /* ---------------------------------------------------------------- catálogo */
  function loadCatalog() {
    return Promise.all([
      rest('categories?select=id,slug,name,glyph,tone,image_path&is_active=eq.true&order=sort_order.asc,name.asc'),
      rest('stores?select=id,slug,name,category_id,kind,description,tone,glyph,logo_path,cover_path,address,phone,hours_text,delivery_fee,eta_min_minutes,eta_max_minutes,is_verified,is_popular,is_recommended&is_active=eq.true&order=name.asc'),
      rest('menu_sections?select=id,store_id,name,sort_order&order=sort_order.asc,name.asc&limit=2000'),
      rest('products?select=id,store_id,section_id,name,description,price,old_price,tone,glyph,image_path,is_popular,is_featured,sort_order&is_available=eq.true&order=sort_order.asc,name.asc&limit=1000'),
      rest('product_option_groups?select=id,product_id,title,note,is_required,is_multiple,sort_order,product_options(id,label,extra_price,sort_order)&order=sort_order.asc&limit=2000'),
      rest('promotions?select=id,title,text,cta_label,tone,glyph,image_path,sort_order,starts_at,ends_at,advertiser,target_store_id,target_product_id,target_category_id,target_url&is_active=eq.true&order=sort_order.asc,created_at.desc'),
      rest('home_sections?select=key,title,is_visible,sort_order')
    ]).then(function (r) {
      var cats = r[0], stores = r[1], secs = r[2], prods = r[3], groups = r[4], promos = r[5], home = r[6];
      if (!cats.ok || !stores.ok || !prods.ok) {
        var e = new Error(cats.error === 'network' || stores.error === 'network' ? 'network' : 'catalog');
        throw e;
      }

      M.categories = (cats.data || []).map(function (c) {
        return { id: c.id, label: c.name, glyph: c.glyph || 'dots', tone: tones[c.tone] ? c.tone : 'night', img: imgUrl(c.image_path) };
      });

      M.stores = (stores.data || []).map(function (s) {
        return {
          id: s.id, name: s.name, initials: initialsOf(s.name), cat: s.category_id, kind: s.kind || '',
          tone: tones[s.tone] ? s.tone : 'grill', glyph: s.glyph || 'utensils',
          eta: etaText(s.eta_min_minutes, s.eta_max_minutes), fee: Number(s.delivery_fee) || 0,
          hours: s.hours_text || '', address: s.address || '', phone: s.phone || '',
          verified: !!s.is_verified, popular: !!s.is_popular, recommended: !!s.is_recommended,
          desc: s.description || '', img: imgUrl(s.cover_path || s.logo_path), logo: imgUrl(s.logo_path),
          href: 'Restaurante.dc.html?loja=' + s.id
        };
      });
      var storeIds = {};
      M.stores.forEach(function (s) { storeIds[s.id] = true; });

      var secInfo = {};
      (secs.ok && secs.data ? secs.data : []).forEach(function (x) { secInfo[x.id] = x; });
      var plist = (prods.data || []).filter(function (p) { return storeIds[p.store_id]; }).map(function (p) {
        var sec = p.section_id && secInfo[p.section_id];
        return {
          id: p.id, store: p.store_id, sec: sec ? sec.name : 'Menu', _so: sec ? sec.sort_order : 9999, _po: p.sort_order || 0,
          name: p.name, desc: p.description || '', price: Number(p.price) || 0, old: p.old_price ? Number(p.old_price) : 0,
          tone: tones[p.tone] ? p.tone : 'grill', glyph: p.glyph || 'bowl', popular: !!p.is_popular, featured: !!p.is_featured,
          house: false, img: imgUrl(p.image_path), href: 'Produto.dc.html?produto=' + p.id
        };
      });
      M.products = sortBy(plist, function (p) { return String(1e6 + p._so).slice(1) + '|' + p.sec + '|' + String(1e6 + p._po).slice(1) + '|' + p.name; });

      M.options = {};
      (groups.ok && groups.data ? groups.data : []).forEach(function (g) {
        var items = sortBy(g.product_options || [], function (o) { return String(1e6 + (o.sort_order || 0)).slice(1) + '|' + o.label; });
        if (!items.length) { return; }
        (M.options[g.product_id] = M.options[g.product_id] || []).push({
          id: g.id, title: g.title, so: g.sort_order || 0,
          note: g.note || (g.is_required ? (g.is_multiple ? 'Escolhe pelo menos 1' : 'Escolhe 1') : 'Opcional'),
          required: !!g.is_required, multi: !!g.is_multiple,
          items: items.map(function (o) { return { id: o.id, label: o.label, price: Number(o.extra_price) || 0 }; })
        });
      });
      Object.keys(M.options).forEach(function (pid) { M.options[pid] = sortBy(M.options[pid], function (g) { return String(1e6 + g.so).slice(1) + '|' + g.title; }); });

      var nowMs = Date.now();
      M.banners = (promos.ok && promos.data ? promos.data : []).filter(function (b) {
        return (!b.starts_at || new Date(b.starts_at).getTime() <= nowMs) && (!b.ends_at || new Date(b.ends_at).getTime() > nowMs);
      }).map(function (b) {
        var href = 'Categorias.dc.html', external = false;
        if (b.target_store_id && storeIds[b.target_store_id]) { href = 'Restaurante.dc.html?loja=' + b.target_store_id; }
        else if (b.target_product_id && M.product(b.target_product_id)) { href = 'Produto.dc.html?produto=' + b.target_product_id; }
        else if (b.target_category_id && M.category(b.target_category_id)) { href = 'Categorias.dc.html?cat=' + b.target_category_id; }
        else if (b.target_url) { href = b.target_url; external = true; }
        return {
          id: b.id, title: b.title, text: b.text || '', cta: b.cta_label || '', tone: tones[b.tone] ? b.tone : 'tech',
          glyph: b.glyph || 'basket', img: imgUrl(b.image_path), advertiser: b.advertiser || '', href: href,
          hasCta: !!b.cta_label, external: external, rel: external ? 'noopener noreferrer' : '', target: external ? '_blank' : '_self'
        };
      });

      (home.ok && home.data ? home.data : []).forEach(function (h) {
        if (!M.home[h.key]) { return; }
        M.home[h.key] = { title: h.title || DEFAULT_TITLES[h.key], visible: !!h.is_visible, order: h.sort_order };
      });
    });
  }

  /* ---------------------------------------------------------------- carrinho (no navegador, um por cliente) */
  function cartKey() {
    var s = G && G.session();
    return 'mova.cart.v1.' + (s && s.user && s.user.id ? s.user.id : 'anon');
  }
  function readSaved() {
    try {
      var raw = window.localStorage.getItem(cartKey());
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }
  function writeSaved() {
    var slim = M.cart.map(function (l) { return { id: l.id, pid: l.pid, qty: l.qty, opts: l.opts, note: l.note }; });
    try { window.localStorage.setItem(cartKey(), JSON.stringify(slim)); } catch (e) { /* sem armazenamento: o carrinho dura só nesta página */ }
  }
  /* Preço e resumo calculados a partir do catálogo atual (o preço final é sempre recalculado no servidor). */
  function priceLine(pid, optIds) {
    var p = M.product(pid);
    if (!p) { return null; }
    var groups = M.options[pid] || [], extra = 0, labels = [], valid = true, picked = {};
    (optIds || []).forEach(function (oid) {
      var found = null;
      groups.forEach(function (g) { g.items.forEach(function (o) { if (o.id === oid) { found = { g: g, o: o }; } }); });
      if (!found) { valid = false; return; }
      picked[found.g.id] = (picked[found.g.id] || 0) + 1;
      extra += found.o.price;
      labels.push({ so: groups.indexOf(found.g), label: found.o.label });
    });
    groups.forEach(function (g) {
      if (g.required && !picked[g.id]) { valid = false; }
      if (!g.multi && picked[g.id] > 1) { valid = false; }
    });
    if (!valid) { return null; }
    labels.sort(function (a, b) { return a.so - b.so; });
    return { unit: p.price + extra, summary: labels.map(function (x) { return x.label; }).join(' · ') };
  }
  function lineKey(pid, opts, note) { return pid + '|' + (opts || []).slice().sort().join(',') + '|' + (note || ''); }

  function loadCart() {
    var dropped = 0;
    M.cart = [];
    readSaved().forEach(function (l) {
      if (!l || typeof l.pid !== 'string') { return; }
      var calc = priceLine(l.pid, l.opts || []);
      var qty = Math.max(1, Math.min(20, parseInt(l.qty, 10) || 1));
      if (!calc) { dropped += 1; return; }
      M.cart.push({ id: l.id || lineKey(l.pid, l.opts, l.note), pid: l.pid, qty: qty, unit: calc.unit, summary: calc.summary, note: l.note || '', opts: l.opts || [] });
    });
    M.cartNotice = dropped ? 'Alguns itens do carrinho já não estão disponíveis e foram retirados.' : '';
    if (dropped) { writeSaved(); }
  }
  M.cartAdd = function (pid, qty, opts, note) {
    var calc = priceLine(pid, opts || []);
    if (!calc) { return null; }
    note = String(note || '').trim().slice(0, 200);
    var id = lineKey(pid, opts, note), line = byId(M.cart, id);
    if (line) { line.qty = Math.min(20, line.qty + (qty || 1)); line.unit = calc.unit; }
    else {
      line = { id: id, pid: pid, qty: Math.min(20, qty || 1), unit: calc.unit, summary: calc.summary, note: note, opts: (opts || []).slice() };
      M.cart.push(line);
    }
    writeSaved();
    return line;
  };
  M.cartSetQty = function (id, qty) {
    var l = byId(M.cart, id);
    if (l) { l.qty = Math.max(1, Math.min(20, qty)); writeSaved(); }
  };
  M.cartRemove = function (id) {
    var at = -1;
    M.cart.forEach(function (l, i) { if (l.id === id) { at = i; } });
    if (at < 0) { return null; }
    var gone = M.cart.splice(at, 1)[0];
    writeSaved();
    return { line: gone, at: at };
  };
  M.cartRestore = function (line, at) {
    if (!line || byId(M.cart, line.id)) { return; }
    M.cart.splice(Math.min(at, M.cart.length), 0, line);
    writeSaved();
  };
  M.cartClear = function () { M.cart = []; writeSaved(); };
  /* Um produto com opções obrigatórias não se adiciona com um toque: abre-se o produto para escolher. */
  M.needsChoice = function (pid) {
    return (M.options[pid] || []).some(function (g) { return g.required; });
  };

  /* ---------------------------------------------------------------- dados do cliente */
  function loadMe() {
    var s = G.session();
    M.user = { name: '', phone: (s && s.user && s.user.phone) || '', email: (s && s.user && s.user.email) || '', address: '' };
    if (!(s && s.user)) { return Promise.resolve(); }
    return rest('customers?select=full_name,phone,email,address&id=eq.' + s.user.id, true).then(function (r) {
      var c = r.ok && r.data && r.data[0];
      if (c) { M.user = { name: c.full_name || '', phone: c.phone || M.user.phone, email: c.email || M.user.email, address: c.address || '' }; }
    });
  }

  function loadPayments() {
    return rest('payment_methods?select=id,code,name,kind,instructions,account_holder,account_details,requires_proof&is_active=eq.true&order=sort_order.asc', true).then(function (r) {
      M.paymentMethods = r.ok && r.data ? r.data.map(function (m) {
        return { id: m.id, code: m.code, name: m.name, kind: m.kind, instructions: m.instructions || '', holder: m.account_holder || '', details: m.account_details || '', requiresProof: !!m.requires_proof };
      }) : [];
    });
  }

  /* ---------------------------------------------------------------- encomendas e notificações */
  var STEPS = ['Pedido recebido', 'Em preparação', 'A caminho', 'Entregue'];
  function paymentOf(o) {
    var p = (o.payments || [])[0];
    if (!p) { return { state: 'none', text: '', note: '', canSend: false, method: '', checkout: o.checkout_id }; }
    var pm = p.payment_methods;
    var needsProof = pm ? !!pm.requires_proof : true;
    var out = { method: p.method, checkout: o.checkout_id, note: p.review_note || '', canSend: false };
    if (p.status === 'confirmed') { out.state = 'confirmed'; out.text = 'Pagamento confirmado'; }
    else if (p.status === 'rejected') { out.state = 'rejected'; out.text = 'Pagamento recusado'; out.canSend = true; }
    else if (p.proof_path) { out.state = 'review'; out.text = 'Comprovativo enviado · a aguardar confirmação'; }
    else if (needsProof) { out.state = 'awaiting'; out.text = 'A aguardar o seu comprovativo de pagamento'; out.canSend = true; }
    else { out.state = 'cash'; out.text = 'Pagamento na entrega'; }
    return out;
  }
  function mapOrder(o) {
    var st = o.stores || {};
    var items = (o.order_items || []).map(function (i) { return i.quantity + '× ' + i.product_name; });
    var step = { pending: 0, preparing: 1, on_the_way: 2, delivered: 3 }[o.status];
    var steps = STEPS.map(function (label, i) {
      var time = '';
      if (i === 0) { time = fmtWhen(o.created_at); }
      else if (i === step) { time = fmtWhen(o.updated_at); }
      return { label: label, time: time };
    });
    return {
      id: o.code, uuid: o.id, status: o.status, storeName: st.name || 'Loja', initials: initialsOf(st.name || 'Loja'),
      eta: etaText(st.eta_min_minutes, st.eta_max_minutes), items: items.join(', '), total: Number(o.total) || 0,
      step: step == null ? 0 : step, steps: steps, date: fmtDay(o.created_at),
      label: o.status === 'cancelled' ? 'Cancelada' : 'Entregue', payment: paymentOf(o)
    };
  }
  function loadOrders() {
    return rest('orders?select=id,code,status,total,created_at,updated_at,checkout_id,stores(name,eta_min_minutes,eta_max_minutes),order_items(product_name,quantity),payments(id,method,status,proof_path,review_note,payment_methods(kind,requires_proof))&order=created_at.desc&limit=60', true).then(function (r) {
      var list = r.ok && r.data ? r.data.map(mapOrder) : [];
      M.orders = {
        active: list.filter(function (o) { return o.status !== 'delivered' && o.status !== 'cancelled'; }),
        past: list.filter(function (o) { return o.status === 'delivered' || o.status === 'cancelled'; })
      };
    });
  }
  function loadNotifs() {
    return rest('notifications?select=id,title,body,is_read,created_at,order_id&order=created_at.desc&limit=15', true).then(function (r) {
      var list = r.ok && r.data ? r.data : [];
      M.notifications = list.map(function (n) { return { id: n.id, title: n.title, body: n.body || '', unread: !n.is_read, when: fmtWhen(n.created_at) }; });
      M.unread = list.filter(function (n) { return !n.is_read; }).length;
    });
  }
  M.markNotificationsRead = function () {
    if (!M.unread) { return Promise.resolve(); }
    return G.api('PATCH', '/rest/v1/notifications?is_read=eq.false', { body: { is_read: true } }).then(function () { M.unread = 0; });
  };

  /* ---------------------------------------------------------------- arranque */
  function css() {
    var st = document.createElement('style');
    st.textContent =
      'x-dc{display:none!important}' +
      '#mv-boot{position:fixed;inset:0;z-index:2147483000;background:#180D32;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;padding:24px;box-sizing:border-box;font-family:"Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#FFFFFF;text-align:center}' +
      '#mv-boot img{width:146px;height:60px;display:block}' +
      '#mv-boot .bar{width:120px;height:4px;border-radius:99px;background:rgba(255,255,255,.16);overflow:hidden;position:relative}' +
      '#mv-boot .bar::after{content:"";position:absolute;top:0;bottom:0;width:40%;background:#FF8A00;border-radius:99px;animation:mvboot 1s ease-in-out infinite}' +
      '@keyframes mvboot{0%{left:-40%}100%{left:100%}}' +
      '#mv-boot p{margin:0;max-width:300px;font-size:14.5px;line-height:1.45;font-weight:600;color:rgba(255,255,255,.88)}' +
      '#mv-boot button{min-height:48px;padding:0 26px;border:0;border-radius:999px;background:#FF8A00;color:#180D32;font:800 14.5px inherit;font-family:inherit;cursor:pointer}';
    document.head.appendChild(st);
  }
  var splash = null;
  function showSplash() {
    function put() {
      if (splash || !document.body) { return; }
      splash = document.createElement('div');
      splash.id = 'mv-boot';
      splash.setAttribute('role', 'status');
      splash.innerHTML = '<img src="/brand/mova-logo.webp" alt="MOVA" width="146" height="60"><div class="bar" aria-hidden="true"></div>';
      document.body.appendChild(splash);
    }
    if (document.body) { put(); } else { document.addEventListener('DOMContentLoaded', put); }
  }
  function fail(kind) {
    function put() {
      if (!splash) { showSplash(); }
      if (!splash) { return; }
      var msg = kind === 'network'
        ? 'Sem ligação ao servidor. Verifica a internet e tenta de novo.'
        : 'Não foi possível carregar a MOVA agora. Tenta de novo dentro de instantes.';
      splash.innerHTML = '<img src="/brand/mova-logo.webp" alt="MOVA" width="146" height="60"><p>' + msg + '</p><button type="button" id="mv-retry">Tentar de novo</button>';
      var b = document.getElementById('mv-retry');
      if (b) { b.onclick = function () { window.location.reload(); }; }
    }
    if (document.body) { put(); } else { document.addEventListener('DOMContentLoaded', put); }
  }
  function hideSplash() {
    if (splash && splash.parentNode) { splash.parentNode.removeChild(splash); }
    splash = null;
  }
  function mountRuntime() {
    var sc = document.createElement('script');
    sc.src = '/support.js';
    sc.onerror = function () { fail('catalog'); };
    sc.onload = function () {
      var tries = 0;
      (function wait() {
        var root = document.getElementById('dc-root');
        if ((root && root.childNodes.length) || tries++ > 160) { hideSplash(); return; }
        window.setTimeout(wait, 50);
      })();
    };
    document.head.appendChild(sc);
  }

  function boot() {
    if (!CFG || !CFG.supabaseUrl || !CFG.supabaseKey || !G) { fail('catalog'); return; }
    css();
    if (RUNTIME) { showSplash(); }
    var jobs = [loadCatalog()];
    if (NEEDS.indexOf('me') > -1) { jobs.push(loadMe()); }
    if (NEEDS.indexOf('payments') > -1) { jobs.push(loadPayments()); }
    if (NEEDS.indexOf('orders') > -1) { jobs.push(loadOrders()); }
    if (NEEDS.indexOf('notifs') > -1) { jobs.push(loadNotifs()); }
    Promise.all(jobs).then(function () {
      loadCart();
      M.ready = true;
      if (RUNTIME) { mountRuntime(); }
      else { hideSplash(); }
      try { document.dispatchEvent(new CustomEvent('mova:ready')); } catch (e) { /* navegadores muito antigos */ }
    }, function (e) {
      fail(e && e.message === 'network' ? 'network' : 'catalog');
      try { document.dispatchEvent(new CustomEvent('mova:error', { detail: e && e.message })); } catch (x) { /* nada */ }
    });
  }
  boot();
})();
