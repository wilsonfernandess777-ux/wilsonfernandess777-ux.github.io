/* MOVA · dados da app do cliente.
   Lê o catálogo REAL do Supabase (categorias, lojas, produtos, opções, banners e secções da página inicial)
   e monta o objeto window.MOVA que os ecrãs já usavam, com a mesma forma. Só depois de os dados chegarem é
   que o motor dos ecrãs (support.js) arranca, por isso os ecrãs nunca veem dados a meio.
   O carrinho vive no navegador (um por cliente) e só vira encomenda no servidor, em /finalizar.

   Cada ecrã inclui este ficheiro com:
     data-needs="orders,me,payments,notifs"   dados extra, só nos ecrãs que precisam deles
     data-runtime="off"                        não arrancar o motor de ecrãs (páginas simples, como /finalizar)
     data-fresh="1"                            nunca usar o catálogo guardado: espera pelos dados atuais (usado em /finalizar)

   Velocidade: o catálogo (público) fica guardado no navegador. Os ecrãs abrem logo com a cópia guardada e,
   em segundo plano, confirmam se algo mudou (ver "catálogo guardado" mais abaixo).
   Sem chaves secretas: só a chave PÚBLICA de /config.js; a proteção está nas políticas RLS. */
(function () {
  'use strict';

  var SCRIPT = document.currentScript;
  var NEEDS = ((SCRIPT && SCRIPT.getAttribute('data-needs')) || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  var RUNTIME = !(SCRIPT && SCRIPT.getAttribute('data-runtime') === 'off');
  var FRESH = !!(SCRIPT && SCRIPT.getAttribute('data-fresh') === '1');
  var CFG = window.MOVA_CONFIG;
  var G = window.MovaCustomer;

  function kz(n) { return 'Kz ' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function num(n) { return String(n).replace('.', ','); }

  var tones = {
    grill:   'linear-gradient(140deg,#3A1006 0%,#C2410C 50%,#FFA24C 100%)',
    pizza:   'linear-gradient(140deg,#4A0A1A 0%,#D1213C 52%,#FF8F6B 100%)',
    stew:    'linear-gradient(140deg,#4A2208 0%,#B45309 52%,#F5B544 100%)',
    fresh:   'linear-gradient(140deg,#0B3B27 0%,#16A06A 52%,#8FE3B5 100%)',
    pharma:  'linear-gradient(140deg,#0B3C58 0%,#0A84C6 52%,#7DD3FC 100%)',
    tech:    'linear-gradient(140deg,#180D32 0%,#4A14C4 52%,#8B6BFF 100%)',
    fashion: 'linear-gradient(140deg,#520F3A 0%,#D6317F 52%,#FFA3CF 100%)',
    beauty:  'linear-gradient(140deg,#3F1559 0%,#9333EA 52%,#E0B4FF 100%)',
    home:    'linear-gradient(140deg,#1E1B4B 0%,#4F5BD5 52%,#A5B4FC 100%)',
    drink:   'linear-gradient(140deg,#5E0E26 0%,#D4163F 52%,#FF9AAE 100%)',
    bakery:  'linear-gradient(140deg,#5B3510 0%,#D97F06 52%,#FBD38A 100%)',
    night:   'linear-gradient(140deg,#180D32 0%,#3A1A8A 52%,#7C55EE 100%)'
  };
  /* Cores vivas dos ícones das categorias (azulejos coloridos) */
  var tileColors = {
    grill: ['#FFA05C', '#F2541B'], pizza: ['#FF6B6B', '#E5233D'], stew: ['#F8C14F', '#E08A12'],
    fresh: ['#4BE0A5', '#12A06A'], pharma: ['#4CC3FA', '#0A84C6'], tech: ['#8B6BFF', '#5415D9'],
    fashion: ['#FF86C0', '#D6317F'], beauty: ['#CC8CFF', '#9333EA'], home: ['#98A2FF', '#4F5BD5'],
    drink: ['#FF6784', '#C8143C'], bakery: ['#FDCB63', '#D97F06'], night: ['#8B6BFF', '#3A1A8A']
  };
  var tileCycle = ['pizza', 'tech', 'fresh', 'pharma', 'fashion', 'grill', 'beauty', 'stew', 'drink', 'home'];
  function tile(tone, i) {
    var key = tileColors[tone] && tone !== 'night' ? tone : tileCycle[(i || 0) % tileCycle.length];
    var c = tileColors[key];
    return { bg: 'linear-gradient(145deg,' + c[0] + ',' + c[1] + ')', glow: c[1] };
  }


  var DEFAULT_TITLES = {
    banners: '', categories: 'Categorias', popular: 'Restaurantes populares', mova: 'Produtos da MOVA', ordered: 'Mais pedidos',
    featured: 'Produtos em destaque', promos: 'Promoções especiais', recommended: 'Lojas recomendadas'
  };
  var MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

  var M = {
    kz: kz,
    num: num,
    tones: tones,
    tile: tile,
    brand: { name: 'Mova', slogan: 'Tudo perto. Tudo chega.' },
    city: 'Huambo',
    user: { name: '', phone: '', email: '', address: '', reference: '', lat: null, lng: null, accuracy: null, avatarPath: '', avatar: '' },
    favorites: { products: [], stores: [] },
    categories: [],
    banners: [],
    stores: [],
    shops: [],
    products: [],
    options: {},
    shop: { mode: 'per_store', flatFee: 0, freeFrom: 0, poupe: true, suggestions: true },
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
  /* Produtos de uma categoria: a categoria própria do produto ou, se não tiver, a da sua loja. */
  M.productsOf = function (catId) {
    return M.products.filter(function (p) {
      if (p.cat) { return p.cat === catId; }
      var s = M.store(p.store); return !!s && (s.cat === catId || s.cat2 === catId);
    });
  };
  /* 'products' = produtos primeiro (lojas em cima para escolher); 'stores' = lojas primeiro (restaurantes). */
  M.catLayout = function (catId) {
    var c = M.category(catId), mode = c ? c.layout : 'auto', np = M.productsOf(catId).length;
    var ns = M.shops.filter(function (x) { return x.cat === catId || x.cat2 === catId; }).length;
    if (mode === 'auto') { mode = np > ns ? 'products' : 'stores'; }
    return mode === 'products' && np > 0 ? 'products' : 'stores';
  };
  M.discount = function (p) { return p.old ? Math.round((1 - p.price / p.old) * 100) : 0; };
  /* ---------------------------------------------------------------- regras da loja: aberta/fechada, pedido mínimo, frete, «Poupe» */
  /* Hora de Luanda (UTC+1, sem horário de verão). O servidor aplica as mesmas regras ao fazer a encomenda. */
  function lunaMin() { var d = new Date(Date.now() + 3600000); return d.getUTCHours() * 60 + d.getUTCMinutes(); }
  function toMin(t) { var m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : -1; }
  function hhmm(t) { var m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? ('0' + m[1]).slice(-2) + ':' + m[2] : ''; }
  M.isOpen = function (s) {
    if (!s) { return true; }
    if (s.manualOpen === false) { return false; }
    var a = toMin(s.opensAt), b = toMin(s.closesAt);
    if (a < 0 || b < 0 || a === b) { return true; }
    var t = lunaMin();
    return a < b ? (t >= a && t < b) : (t >= a || t < b);
  };
  M.openNote = function (s) {
    if (!s || s.manualOpen === false) { return 'Fechada de momento'; }
    var a = hhmm(s.opensAt);
    return a ? 'Fechada agora · abre às ' + a : 'Fechada de momento';
  };
  /* Frete desta loja para um subtotal: grátis a partir do valor definido (da loja ou geral). */
  /* Distância em metros entre dois pontos (linha reta). */
  function haversine(la1, ln1, la2, ln2) {
    var r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2), b = Math.sin((ln2 - ln1) * r / 2);
    return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a * a + Math.cos(la1 * r) * Math.cos(la2 * r) * b * b)));
  }
  /* Frete pela distância (as mesmas contas do servidor, que é quem decide): taxa base até «incM» metros, depois «stepP» Kz a cada «stepM» metros.
     Devolve { fee, needsLoc (falta a localização do cliente), tooFar (fora da zona), maxKm, meters }. */
  M.feeQuote = function (s, sub, loc) {
    if (!s) { return { fee: 0 }; }
    if (s.freeFrom > 0 && sub >= s.freeFrom) { return { fee: 0 }; }
    if (!s.byDist) { return { fee: s.fee }; }
    if (!loc || loc.lat == null || loc.lng == null) { return { fee: s.fee, needsLoc: true }; }
    var d = haversine(s.lat, s.lng, Number(loc.lat), Number(loc.lng)) * s.roadF;
    if (s.maxM > 0 && d > s.maxM) { return { fee: s.fee, tooFar: true, maxKm: s.maxM / 1000, meters: d }; }
    return { fee: s.fee + Math.ceil(Math.max(0, d - s.incM) / s.stepM) * s.stepP, meters: d };
  };
  /* Frete desta loja para um subtotal (e, se a loja cobra pela distância, para a localização do cliente). */
  M.feeFor = function (s, sub, loc) { return M.feeQuote(s, sub, loc).fee; };
  /* Texto curto do frete de uma loja nas listas: «Grátis», «Kz 500» ou «Desde Kz 500» (pela distância). */
  M.feeLabel = function (s) { return !s ? '' : (s.byDist ? 'Desde ' + M.kz(s.fee) : (s.fee === 0 ? 'Grátis' : M.kz(s.fee))); };
  /* Texto do que impede a compra desta loja (vazio = pode comprar). */
  M.storeIssue = function (s, sub) {
    if (!s) { return ''; }
    if (!M.isOpen(s)) { return M.openNote(s) + '. Tira os produtos desta loja do carrinho ou volta mais tarde.'; }
    if (s.minOrder > 0 && sub < s.minOrder) { return 'Pedido mínimo nesta loja: ' + M.kz(s.minOrder) + '. Faltam ' + M.kz(s.minOrder - sub) + '.'; }
    return '';
  };
  /* Sugestões para juntar ao pedido: primeiro o produto mais barato que já dá a entrega grátis, depois os mais populares/baratos. */
  M.suggest = function (storeId, sub) {
    var s = M.store(storeId);
    if (!s || !M.shop.suggestions) { return []; }
    var inCart = {};
    M.cart.forEach(function (l) { inCart[l.pid] = true; });
    var missing = s.freeFrom > 0 && sub < s.freeFrom ? s.freeFrom - sub : 0;
    var c = M.products.filter(function (p) { return p.store === storeId && !inCart[p.id] && p.price > 0; });
    var out = [];
    function add(p) { if (p && out.length < 3 && out.indexOf(p) < 0) { out.push(p); } }
    if (missing > 0) {
      c.filter(function (p) { return p.price >= missing; }).sort(function (a, b) { return a.price - b.price; }).slice(0, 1).forEach(add);
    }
    c.slice().sort(function (a, b) { return (b.popular ? 1 : 0) - (a.popular ? 1 : 0) || a.price - b.price; }).forEach(add);
    return out.map(function (p) {
      return { id: p.id, name: p.name, price: p.price, priceText: M.kz(p.price), img: p.img, tone: p.tone, glyph: p.glyph, href: p.href, choose: M.needsChoice(p.id), reaches: missing > 0 && p.price >= missing };
    });
  };
  M.cartCount = function () { var n = 0; for (var i = 0; i < M.cart.length; i++) { n += M.cart[i].qty; } return n; };

  /* Caminho do bucket "catalog", ficheiro do próprio site (/art/…, /media/…) ou endereço https completo. */
  function imgUrl(path) {
    if (!path || !CFG) { return ''; }
    if (/^https:\/\//i.test(path) || path.charAt(0) === '/') { return path; }
    return CFG.supabaseUrl + '/storage/v1/object/public/catalog/' + path;
  }
  function avatarUrl(path) { return path && CFG ? CFG.supabaseUrl + '/storage/v1/object/public/avatars/' + path : ''; }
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
  M.avatarUrl = avatarUrl;

  /* ---------------------------------------------------------------- pedidos à API */
  function rest(path, authed) {
    return G.api('GET', '/rest/v1/' + path, authed ? {} : { anon: true });
  }

  /* ---------------------------------------------------------------- catálogo */
  /* Descarrega as 7 listas do catálogo (em paralelo). Devolve { complete, raw }; só guarda no navegador
     quando veio tudo bem (uma lista opcional em falta não fica gravada como se estivesse vazia). */
  function fetchRaw() {
    return Promise.all([
      rest('categories?select=id,slug,name,glyph,tone,image_path,layout&is_active=eq.true&order=sort_order.asc,name.asc'),
      rest('stores?select=id,slug,name,category_id,kind,description,tone,glyph,logo_path,cover_path,address,phone,hours_text,delivery_fee,eta_min_minutes,eta_max_minutes,is_verified,is_popular,is_recommended,min_order,free_from,is_open,opens_at,closes_at,is_house,category2_id,lat,lng,fee_by_distance,fee_included_m,fee_step_m,fee_step_price,fee_road_factor,max_distance_m&is_active=eq.true&order=name.asc'),
      rest('menu_sections?select=id,store_id,name,sort_order&order=sort_order.asc,name.asc&limit=2000'),
      rest('products?select=id,store_id,section_id,category_id,name,description,price,old_price,tone,glyph,image_path,is_popular,is_featured,sort_order&is_available=eq.true&order=sort_order.asc,name.asc&limit=1000'),
      rest('product_option_groups?select=id,product_id,title,note,is_required,is_multiple,sort_order,product_options(id,label,extra_price,sort_order)&order=sort_order.asc&limit=2000'),
      rest('promotions?select=id,title,text,cta_label,tone,glyph,image_path,sort_order,starts_at,ends_at,advertiser,target_store_id,target_product_id,target_category_id,target_url&is_active=eq.true&order=sort_order.asc,created_at.desc'),
      rest('home_sections?select=key,title,is_visible,sort_order,rotate_seconds'),
      G.api('POST', '/rest/v1/rpc/store_stats', { anon: true, body: {} }),
      rest('shop_settings?select=shipping_mode,flat_fee,free_from,poupe_enabled,suggestions_enabled&limit=1')
    ]).then(function (r) {
      if (!r[0].ok || !r[1].ok || !r[3].ok) {
        throw new Error(r[0].error === 'network' || r[1].error === 'network' ? 'network' : 'catalog');
      }
      var list = function (x) { return x.ok && Array.isArray(x.data) ? x.data : []; };
      return {
        complete: r.slice(0, 7).every(function (x) { return x.ok; }),
        raw: { cats: list(r[0]), stores: list(r[1]), secs: list(r[2]), prods: list(r[3]), groups: list(r[4]), promos: list(r[5]), home: list(r[6]), stats: list(r[7]), settings: list(r[8])[0] || null }
      };
    });
  }

  /* Monta o catálogo (M.categories, M.stores, M.products, ...) a partir das listas. */
  function apply(raw) {
    var cats = raw.cats, stores = raw.stores, secs = raw.secs, prods = raw.prods, groups = raw.groups, promos = raw.promos, home = raw.home;

    M.categories = cats.map(function (c, i) {
      var tl = tile(c.tone, i);
      return { id: c.id, label: c.name, glyph: c.glyph || 'dots', tone: tones[c.tone] ? c.tone : 'night', img: imgUrl(c.image_path), layout: c.layout || 'auto', tileBg: tl.bg, tileGlow: tl.glow };
    });

    var sh = raw.settings || {};
    M.shop = {
      mode: sh.shipping_mode === 'flat' ? 'flat' : 'per_store', flatFee: Number(sh.flat_fee) || 0, freeFrom: sh.free_from != null ? Number(sh.free_from) : 0,
      poupe: sh.poupe_enabled !== false, suggestions: sh.suggestions_enabled !== false
    };
    var statOf = {};
    (raw.stats || []).forEach(function (x) { statOf[x.store_id] = x; });
    M.stores = stores.map(function (s) {
      var q = statOf[s.id] || {}, rt = q.rating != null ? Number(q.rating) : null, nrev = Number(q.reviews_count) || 0, nord = Number(q.orders_count) || 0;
      return {
        rating: rt, hasRating: rt != null, ratingText: rt != null ? rt.toFixed(1).replace('.', ',') : '', reviews: nrev, reviewsInline: nrev > 0 ? '(' + nrev + ')' : '',
        reviewsText: nrev + (nrev === 1 ? ' avaliação' : ' avaliações'), hasReviews: nrev > 0, orders: nord, hasOrders: nord > 0, ordersText: nord + (nord === 1 ? ' pedido' : ' pedidos'), ordersLong: nord + (nord === 1 ? ' pedido feito' : ' pedidos feitos'),
        noLogo: !s.logo_path,
        id: s.id, isHouse: !!s.is_house, name: s.name, initials: initialsOf(s.name), cat: s.category_id, cat2: s.category2_id || '', kind: s.kind || '',
        byDist: M.shop.mode !== 'flat' && !!s.fee_by_distance && s.lat != null && s.lng != null, lat: Number(s.lat), lng: Number(s.lng),
        incM: s.fee_included_m != null ? Number(s.fee_included_m) : 1000, stepM: Number(s.fee_step_m) || 500, stepP: s.fee_step_price != null ? Number(s.fee_step_price) : 150,
        roadF: Number(s.fee_road_factor) || 1.3, maxM: s.max_distance_m != null ? Number(s.max_distance_m) : 0,
        tone: tones[s.tone] ? s.tone : 'grill', glyph: s.glyph || 'utensils',
        eta: etaText(s.eta_min_minutes, s.eta_max_minutes), fee: M.shop.mode === 'flat' ? M.shop.flatFee : (Number(s.delivery_fee) || 0),
        freeFrom: s.free_from != null ? Number(s.free_from) : M.shop.freeFrom, minOrder: Number(s.min_order) || 0,
        manualOpen: s.is_open !== false, opensAt: s.opens_at || '', closesAt: s.closes_at || '',
        hours: s.hours_text || '', address: s.address || '', phone: s.phone || '',
        verified: !!s.is_verified, popular: !!s.is_popular, recommended: !!s.is_recommended,
        desc: s.description || '', img: imgUrl(s.cover_path || s.logo_path), logo: imgUrl(s.logo_path),
        href: 'Restaurante.dc.html?loja=' + s.id
      };
    });
    /* A «loja» MOVA (produtos da própria MOVA) fica fora das listas de lojas; só os seus produtos aparecem. */
    M.shops = M.stores.filter(function (s) { return !s.isHouse; });
    var storeIds = {};
    M.stores.forEach(function (s) { storeIds[s.id] = true; });

    var secInfo = {};
    secs.forEach(function (x) { secInfo[x.id] = x; });
    var plist = prods.filter(function (p) { return storeIds[p.store_id]; }).map(function (p) {
      var sec = p.section_id && secInfo[p.section_id];
      return {
        id: p.id, store: p.store_id, cat: p.category_id || '', sec: sec ? sec.name : 'Menu', _so: sec ? sec.sort_order : 9999, _po: p.sort_order || 0,
        name: p.name, desc: p.description || '', price: Number(p.price) || 0, old: p.old_price ? Number(p.old_price) : 0,
        tone: tones[p.tone] ? p.tone : 'grill', glyph: p.glyph || 'bowl', popular: !!p.is_popular, featured: !!p.is_featured,
        house: false, img: imgUrl(p.image_path), href: 'Produto.dc.html?produto=' + p.id
      };
    });
    M.products = sortBy(plist, function (p) { return String(1e6 + p._so).slice(1) + '|' + p.sec + '|' + String(1e6 + p._po).slice(1) + '|' + p.name; });

    M.options = {};
    groups.forEach(function (g) {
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
    M.banners = promos.filter(function (b) {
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

    home.forEach(function (h) {
      if (!M.home[h.key]) { return; }
      M.home[h.key] = { title: h.title || DEFAULT_TITLES[h.key], visible: !!h.is_visible, order: h.sort_order, rotate: h.rotate_seconds == null ? 6 : Number(h.rotate_seconds) };
    });
  }

  /* ---------------------------------------------------------------- catálogo guardado (stale-while-revalidate)
     O catálogo é público, por isso pode ficar guardado no navegador. Cada ecrã é uma página nova; sem isto,
     cada toque no menu voltava a descarregar tudo. Agora:
       • cópia com menos de 6 horas: o ecrã abre logo com ela e, passado um pouco, confirma em segundo plano;
       • se a cópia mudou e o cliente ainda não tocou em nada, o ecrã recarrega uma vez com os dados novos;
       • cópia mais antiga: espera pelos dados atuais (e usa a cópia só se a rede falhar, até 7 dias);
       • /finalizar (data-fresh) nunca usa a cópia: preços sempre atuais.
     O preço final é sempre recalculado no servidor, qualquer que seja a cópia. */
  var CACHE_KEY = 'mova.catalog.v5';
  var USE_MS = 6 * 3600 * 1000, MAX_MS = 7 * 24 * 3600 * 1000, CHECK_AFTER_MS = 60 * 1000;
  function cacheRead() {
    try {
      var c = JSON.parse(window.localStorage.getItem(CACHE_KEY));
      if (c && c.v === 4 && c.u === CFG.supabaseUrl && typeof c.t === 'number' && c.d && Array.isArray(c.d.cats) && Array.isArray(c.d.stores) && Array.isArray(c.d.prods)) { return c; }
    } catch (e) { /* sem cópia válida */ }
    return null;
  }
  function cacheWrite(raw) {
    try { window.localStorage.setItem(CACHE_KEY, JSON.stringify({ v: 4, u: CFG.supabaseUrl, t: Date.now(), d: raw })); } catch (e) { /* sem espaço: fica só a rede */ }
  }
  var touched = false;
  ['pointerdown', 'touchstart', 'keydown', 'wheel'].forEach(function (ev) {
    window.addEventListener(ev, function () { touched = true; }, { passive: true, once: true });
  });
  function refreshIfIdle() {
    if (touched) { return; }
    try {
      var last = parseInt(window.sessionStorage.getItem('mova.refreshed') || '0', 10);
      if (last && Date.now() - last < 120000) { return; }
      window.sessionStorage.setItem('mova.refreshed', String(Date.now()));
    } catch (e) { return; }
    window.location.reload();
  }
  function revalidate(old) {
    fetchRaw().then(function (r) {
      if (!r.complete) { return; }
      var changed = JSON.stringify(r.raw) !== JSON.stringify(old.d);
      cacheWrite(r.raw);
      if (changed) { refreshIfIdle(); }
    }, function () { /* sem rede: fica a cópia */ });
  }
  function loadCatalog() {
    var c = FRESH ? null : cacheRead();
    var age = c ? Date.now() - c.t : 0;
    if (c && age < USE_MS) {
      try {
        apply(c.d);
        M.fromCache = true;
        if (age > CHECK_AFTER_MS) { M.revalidate = function () { revalidate(c); }; }
        return Promise.resolve();
      } catch (e) { c = null; }
    }
    return fetchRaw().then(function (r) {
      if (r.complete) { cacheWrite(r.raw); }
      apply(r.raw);
    }, function (e) {
      if (c && age < MAX_MS) {
        try { apply(c.d); M.fromCache = true; return; } catch (x) { /* cópia inutilizável */ }
      }
      throw e;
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
    var pend = '';
    try { pend = window.sessionStorage.getItem('mova.cart.notice') || ''; window.sessionStorage.removeItem('mova.cart.notice'); } catch (e) { /* sem armazenamento: sem aviso */ }
    M.cartNotice = pend || (dropped ? 'Alguns itens do carrinho já não estão disponíveis e foram retirados.' : '');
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
  /* «Pedir de novo»: põe no carrinho os itens de um pedido antigo, com os preços e as opções de hoje.
     Opções são encontradas pelo nome (o pedido guarda só o texto); o que já não existe fica de fora. */
  M.reorder = function (order) {
    var added = 0, skipped = 0;
    ((order && order.lines) || []).forEach(function (l) {
      if (!l.pid || !M.product(l.pid)) { skipped += 1; return; }
      var groups = M.options[l.pid] || [], ids = [], ok = true;
      (l.options ? String(l.options).split(' · ') : []).forEach(function (label) {
        var hit = null;
        groups.forEach(function (g) { g.items.forEach(function (it) { if (!hit && it.label === label) { hit = it.id; } }); });
        if (hit) { ids.push(hit); } else { ok = false; }
      });
      var line = ok ? M.cartAdd(l.pid, l.qty, ids, l.note) : null;
      if (line) { added += 1; } else { skipped += 1; }
    });
    return { added: added, skipped: skipped };
  };
  M.setCartNotice = function (msg) {
    try { window.sessionStorage.setItem('mova.cart.notice', String(msg || '')); } catch (e) { /* sem armazenamento: sem aviso */ }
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
    M.user = { name: '', phone: (s && s.user && s.user.phone) || '', email: (s && s.user && s.user.email) || '', emailVerified: false, address: '', reference: '', lat: null, lng: null, accuracy: null, avatarPath: '', avatar: '' };
    if (!(s && s.user)) { return Promise.resolve(); }
    return rest('customers?select=full_name,phone,email,email_verified_at,address,delivery_reference,delivery_lat,delivery_lng,delivery_accuracy_m,avatar_path&id=eq.' + s.user.id, true).then(function (r) {
      var c = r.ok && r.data && r.data[0];
      if (c) {
        M.user = {
          name: c.full_name || '', phone: c.phone || M.user.phone, email: c.email || M.user.email, emailVerified: !!(c.email && c.email_verified_at), address: c.address || '',
          reference: c.delivery_reference || '', lat: c.delivery_lat == null ? null : Number(c.delivery_lat), lng: c.delivery_lng == null ? null : Number(c.delivery_lng),
          accuracy: c.delivery_accuracy_m == null ? null : Number(c.delivery_accuracy_m), avatarPath: c.avatar_path || '', avatar: avatarUrl(c.avatar_path)
        };
      }
    });
  }

  function loadPayments() {
    return rest('payment_methods?select=id,code,name,kind,instructions,account_holder,account_details,requires_proof,logo_url&is_active=eq.true&order=sort_order.asc', true).then(function (r) {
      M.paymentMethods = r.ok && r.data ? r.data.map(function (m) {
        return { id: m.id, code: m.code, name: m.name, kind: m.kind, instructions: m.instructions || '', holder: m.account_holder || '', details: m.account_details || '', requiresProof: !!m.requires_proof, logo: imgUrl(m.logo_url) };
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
    else if (p.provider === 'kambatime') {
      out.state = 'online';
      out.text = ['failed', 'expired', 'cancelled'].indexOf(p.provider_status) > -1 ? 'Pagamento não concluído · tenta de novo' : 'A aguardar o pagamento (Multicaixa)';
      out.canSend = true;
    }
    else if (p.status === 'rejected') { out.state = 'rejected'; out.text = 'Pagamento recusado'; out.canSend = true; }
    else if (p.proof_path) { out.state = 'review'; out.text = 'Comprovativo enviado · a aguardar confirmação'; }
    else if (needsProof) { out.state = 'awaiting'; out.text = 'A aguardar o seu comprovativo de pagamento'; out.canSend = true; }
    else { out.state = 'cash'; out.text = 'Pagamento na entrega'; }
    return out;
  }
  function mapOrder(o) {
    var st = o.stores || {};
    var rv = Array.isArray(o.reviews) ? o.reviews[0] : o.reviews;
    var items = (o.order_items || []).map(function (i) { return i.quantity + '× ' + i.product_name; });
    var lines = (o.order_items || []).filter(function (i) { return i.product_id; }).map(function (i) { return { pid: i.product_id, qty: Number(i.quantity) || 1, options: i.options_summary || '', note: i.note || '' }; });
    var step = { pending: 0, preparing: 1, on_the_way: 2, delivered: 3 }[o.status];
    var steps = STEPS.map(function (label, i) {
      var time = '';
      if (i === 0) { time = fmtWhen(o.created_at); }
      else if (i === step) { time = fmtWhen(o.updated_at); }
      return { label: label, time: time };
    });
    return {
      id: o.code, uuid: o.id, status: o.status, storeName: st.name || 'Loja', storeId: o.store_id, lines: lines, hasCourier: !!o.courier_id,
      reviewed: !!rv, myStars: rv ? Number(rv.store_stars) || 0 : 0, canReview: o.status === 'delivered' && !rv,
      reviewHref: '/avaliar.html?pedido=' + o.id, initials: initialsOf(st.name || 'Loja'),
      eta: etaText(st.eta_min_minutes, st.eta_max_minutes), items: items.join(', '), total: Number(o.total) || 0, discount: Number(o.discount) || 0, couponCode: o.coupon_code || '',
      step: step == null ? 0 : step, steps: steps, date: fmtDay(o.created_at),
      label: o.status === 'cancelled' ? 'Cancelada' : 'Entregue', payment: paymentOf(o),
      received: o.received_answer || '', paid: !!(o.payments || []).length && (o.payments || []).every(function (p) { return p.status === 'confirmed'; })
    };
  }
  function loadOrders() {
    return rest('orders?select=id,code,status,total,discount,coupon_code,created_at,updated_at,checkout_id,received_answer,store_id,courier_id,reviews(store_stars,courier_stars),stores(name,eta_min_minutes,eta_max_minutes),order_items(product_id,product_name,quantity,options_summary,note),payments(id,method,status,proof_path,review_note,provider,provider_status,payment_methods(kind,requires_proof))&order=created_at.desc&limit=60', true).then(function (r) {
      var list = r.ok && r.data ? r.data.map(mapOrder) : [];
      M.orders = {
        active: list.filter(function (o) { return o.status !== 'delivered' && o.status !== 'cancelled'; }),
        past: list.filter(function (o) { return o.status === 'delivered' || o.status === 'cancelled'; })
      };
      M.doneCount = list.filter(function (o) { return o.status === 'delivered'; }).length;
      M.reviewedCount = list.filter(function (o) { return o.reviewed; }).length;
      // cartão do entregador (foto, nome, entregas e estrelas) dos pedidos a caminho ou entregues
      var withCourier = list.some(function (o) { return o.hasCourier && (o.status === 'on_the_way' || o.status === 'delivered'); });
      if (!withCourier) { return null; }
      return G.rpc('my_couriers').then(function (c) {
        var byOrder = {};
        (c.ok && Array.isArray(c.data) ? c.data : []).forEach(function (x) {
          var n = Number(x.deliveries) || 0, rt = x.rating != null ? Number(x.rating) : null, nr = Number(x.reviews) || 0;
          byOrder[x.order_id] = {
            name: x.full_name, vehicle: x.vehicle || '', initials: initialsOf(x.full_name), img: x.avatar_path ? imgUrl(x.avatar_path) : '', noImg: !x.avatar_path,
            deliveries: n, deliveriesText: n > 0 ? n + (n === 1 ? ' entrega' : ' entregas') : '', hasRating: rt != null, ratingText: rt != null ? rt.toFixed(1).replace('.', ',') : '',
            reviewsInline: nr > 0 ? '(' + nr + ')' : ''
          };
        });
        list.forEach(function (o) { o.courier = byOrder[o.uuid] || null; o.hasCourierCard = !!byOrder[o.uuid]; });
      });
    });
  }
  M.doneCount = 0; M.reviewedCount = 0;
  /* Últimos comentários de uma loja (só o primeiro nome de quem avaliou). */
  M.storeReviews = function (storeId, limit) {
    return G.api('POST', '/rest/v1/rpc/store_reviews', { anon: true, body: { p_store: storeId, p_limit: limit || 8 } }).then(function (r) {
      return (r.ok && Array.isArray(r.data) ? r.data : []).map(function (x) {
        return { stars: Number(x.stars) || 0, starsText: '★★★★★☆☆☆☆☆'.slice(5 - (Number(x.stars) || 0), 10 - (Number(x.stars) || 0)), comment: x.comment || '', author: x.author || 'Cliente', when: fmtDay(x.created_at) };
      });
    });
  };
  /* O destino de um aviso é sempre uma página da própria app (a base de dados também só aceita estes formatos). */
  function safeLink(l) {
    return typeof l === 'string' && /^(Main\.dc\.html|Pedidos\.dc\.html|Carrinho\.dc\.html|favoritos\.html|(Restaurante\.dc\.html\?loja|Produto\.dc\.html\?produto)=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.test(l) ? l : '';
  }
  function loadNotifs() {
    return rest('notifications?select=id,title,body,is_read,created_at,order_id,kind,link&order=created_at.desc&limit=60', true).then(function (r) {
      var list = r.ok && r.data ? r.data : [];
      M.notifications = list.map(function (n) { return { id: n.id, title: n.title, body: n.body || '', unread: !n.is_read, when: fmtWhen(n.created_at), kind: n.kind || 'info', orderId: n.order_id || '', href: safeLink(n.link) }; });
      M.unread = list.filter(function (n) { return !n.is_read; }).length;
    });
  }
  /* ---------------------------------------------------------------- favoritos (produtos e lojas) */
  function loadFavorites() {
    return rest('favorites?select=product_id,store_id&order=created_at.desc&limit=300', true).then(function (r) {
      var list = r.ok && r.data ? r.data : [];
      M.favorites = {
        products: list.filter(function (f) { return f.product_id; }).map(function (f) { return f.product_id; }),
        stores: list.filter(function (f) { return f.store_id; }).map(function (f) { return f.store_id; })
      };
    });
  }
  M.isFav = function (kind, id) { return (kind === 'store' ? M.favorites.stores : M.favorites.products).indexOf(id) > -1; };
  /* Liga/desliga o coração. Responde logo (otimista) e volta atrás se o servidor recusar. */
  M.toggleFav = function (kind, id) {
    if (!G.loggedIn()) { G.requireLogin('favoritos'); return Promise.resolve({ ok: false, on: false, login: true }); }
    var list = kind === 'store' ? M.favorites.stores : M.favorites.products, i = list.indexOf(id), on = i === -1;
    if (on) { list.unshift(id); } else { list.splice(i, 1); }
    var col = kind === 'store' ? 'store_id' : 'product_id';
    var req = on ? G.api('POST', '/rest/v1/favorites', { body: (function () { var b = {}; b[col] = id; b.customer_id = G.session().user.id; return b; })(), prefer: 'return=minimal' })
                 : G.api('DELETE', '/rest/v1/favorites?' + col + '=eq.' + encodeURIComponent(id));
    return req.then(function (r) {
      if (!r.ok && !(on && r.status === 409)) { if (on) { list.splice(list.indexOf(id), 1); } else { list.unshift(id); } return { ok: false, on: !on }; }
      return { ok: true, on: on };
    });
  };
  M.markNotificationsRead = function () {
    if (!M.unread) { return Promise.resolve(); }
    return G.api('PATCH', '/rest/v1/notifications?is_read=eq.false', { body: { is_read: true } }).then(function () { M.unread = 0; });
  };

  M.reloadOrders = loadOrders;
  M.reloadNotifs = loadNotifs;
  M.reloadMe = loadMe;

  /* ---------------------------------------------------------------- arranque */
  function css() {
    var st = document.createElement('style');
    st.textContent =
      'x-dc{display:none!important}' +
      '#mv-boot{position:fixed;inset:0;z-index:2147483000;background:linear-gradient(160deg,#4318C9 0%,#5B2BE6 60%,#7C55EE 100%);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;padding:24px;box-sizing:border-box;font-family:"Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#FFFFFF;text-align:center}' +
      '#mv-boot img{width:146px;height:60px;display:block}' +
      '#mv-boot .bar{width:120px;height:4px;border-radius:99px;background:rgba(255,255,255,.16);overflow:hidden;position:relative}' +
      '#mv-boot .bar::after{content:"";position:absolute;top:0;bottom:0;width:40%;background:linear-gradient(90deg,#9D7CFF,#5415D9);border-radius:99px;animation:mvboot 1s ease-in-out infinite}' +
      '@keyframes mvboot{0%{left:-40%}100%{left:100%}}' +
      '#mv-boot p{margin:0;max-width:300px;font-size:14.5px;line-height:1.45;font-weight:600;color:rgba(255,255,255,.88)}' +
      '#mv-boot button{min-height:48px;padding:0 26px;border:0;border-radius:999px;background:linear-gradient(135deg,#7C55EE,#5B2BE6 48%,#4A14C4);color:#FFFFFF;font:800 14.5px inherit;font-family:inherit;cursor:pointer}';
    document.head.appendChild(st);
  }
  var splash = null;
  function showSplash() {
    function put() {
      if (splash || !document.body) { return; }
      splash = document.createElement('div');
      splash.id = 'mv-boot';
      splash.setAttribute('role', 'status');
      splash.innerHTML = '<img src="/brand/mova-logo-360.webp" alt="MOVA" width="146" height="60"><div class="bar" aria-hidden="true"></div>';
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
      splash.innerHTML = '<img src="/brand/mova-logo-360.webp" alt="MOVA" width="146" height="60"><p>' + msg + '</p><button type="button" id="mv-retry">Tentar de novo</button>';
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
    /* Visitante (sem conta): só o catálogo público. Os dados da conta (perfil, pedidos, avisos, favoritos) só com sessão. */
    if (G.loggedIn()) {
      if (NEEDS.indexOf('me') > -1) { jobs.push(loadMe()); }
      if (NEEDS.indexOf('payments') > -1) { jobs.push(loadPayments()); }
      if (NEEDS.indexOf('orders') > -1) { jobs.push(loadOrders()); }
      if (NEEDS.indexOf('notifs') > -1) { jobs.push(loadNotifs()); }
      if (NEEDS.indexOf('favs') > -1) { jobs.push(loadFavorites()); }
    }
    Promise.all(jobs).then(function () {
      loadCart();
      M.ready = true;
      if (RUNTIME) { mountRuntime(); }
      else { hideSplash(); }
      try { document.dispatchEvent(new CustomEvent('mova:ready')); } catch (e) { /* navegadores muito antigos */ }
      if (M.revalidate) { window.setTimeout(M.revalidate, 600); } /* depois de o ecrã aparecer */
    }, function (e) {
      fail(e && e.message === 'network' ? 'network' : 'catalog');
      try { document.dispatchEvent(new CustomEvent('mova:error', { detail: e && e.message })); } catch (x) { /* nada */ }
    });
  }
  boot();
})();
