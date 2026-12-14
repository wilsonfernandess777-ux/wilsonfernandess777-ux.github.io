/* MOVA Administração · módulos de gestão (ligados ao Supabase pela ponte window.MovaAdmin).
   Categorias, Lojas, Produtos e menus, Encomendas (com confirmação de pagamentos), Entregadores,
   Página inicial (banners e secções), Pagamentos e Configurações (métodos de pagamento e webhook).
   Regras:
   - Desativar esconde da app e guarda tudo. «Remover» apaga de vez, mas só depois de confirmar, e recusa-se quando há
     encomendas ligadas (a loja nesse caso fica arquivada) para o histórico nunca se perder.
   - Cada pedido leva a sessão do administrador; quem manda é o RLS do Supabase, não este ecrã.
   - Imagens: reduzidas no navegador e enviadas para o bucket público "catalog" (só administradores escrevem). */
(function () {
  'use strict';
  var A = window.MovaAdmin;
  if (!A) { return; }
  var esc = A.esc, ic = A.ic, kz = A.kz, api = A.api, toast = A.toast;

  /* ---------------------------------------------------------------- utilitários */
  function alive(el) { return !!(el && document.body.contains(el)); }
  function all(root, sel) { return Array.prototype.slice.call(root.querySelectorAll(sel)); }
  function two(n) { return ('0' + n).slice(-2); }
  function fmtDate(iso) {
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '—' : two(d.getDate()) + '/' + two(d.getMonth() + 1) + '/' + d.getFullYear() + ', ' + two(d.getHours()) + ':' + two(d.getMinutes());
  }
  function slugify(s) {
    var t = String(s);
    if (t.normalize) { t = t.normalize('NFD').replace(/[̀-ͯ]/g, ''); }
    t = t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
    return t || 'item';
  }
  /* Valores em Kz: aceita 2500, 2 500, 2.500 e 2500,50. */
  function parseMoney(s) {
    var t = String(s).replace(/\s/g, '').replace(/kz$/i, '');
    if (!t) { return null; }
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) { t = t.replace(/\./g, '').replace(',', '.'); } else { t = t.replace(',', '.'); }
    return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN;
  }
  function parseWhole(s) {
    var t = String(s).trim();
    if (!t) { return null; }
    return /^\d{1,6}$/.test(t) ? Number(t) : NaN;
  }
  /* Nota de 1 a 5 com uma casa decimal (aceita vírgula): 4,8 */
  function parseRating(s) {
    var t = String(s).trim().replace(',', '.');
    if (!t) { return null; }
    if (!/^\d(\.\d)?$/.test(t)) { return NaN; }
    var n = Number(t);
    return n >= 1 && n <= 5 ? n : NaN;
  }
  function isId(s) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s)); }
  function phoneOk(s) { var d = String(s).replace(/[\s()+-]/g, ''); return /^\d{9,15}$/.test(d); }
  function telHref(s) { return 'tel:' + String(s).replace(/[^\d+]/g, ''); }

  /* Slug livre: "burger-house", "burger-house-2", … (o slug é o endereço estável da loja/categoria). */
  function freeSlug(table, base, col) {
    col = col || 'slug';
    return api('GET', '/rest/v1/' + table + '?select=' + col + '&' + col + '=like.' + encodeURIComponent(base + '*') + '&limit=300').then(function (r) {
      var taken = {}, i;
      ((r.ok && r.data) || []).forEach(function (x) { taken[x[col]] = 1; });
      if (!taken[base]) { return base; }
      for (i = 2; i < 500; i++) { if (!taken[base + '-' + i]) { return base + '-' + i; } }
      return base + '-' + Date.now().toString(36);
    });
  }

  /* ---------------------------------------------------------------- listas de opções */
  var GRADS = {
    grill: 'linear-gradient(140deg,#4A210C 0%,#A8531A 55%,#F0A04B 100%)',
    pizza: 'linear-gradient(140deg,#5C130C 0%,#C23B22 55%,#F4A261 100%)',
    stew: 'linear-gradient(140deg,#4D2410 0%,#9A4A1C 55%,#DDA15E 100%)',
    fresh: 'linear-gradient(140deg,#143D2A 0%,#2F7D52 55%,#9ACD8E 100%)',
    pharma: 'linear-gradient(140deg,#10425A 0%,#2380A0 55%,#8ACDDE 100%)',
    tech: 'linear-gradient(140deg,#180D32 0%,#3C1C96 55%,#7C55EE 100%)',
    fashion: 'linear-gradient(140deg,#561A41 0%,#A93F77 55%,#F0A6C6 100%)',
    beauty: 'linear-gradient(140deg,#4B2160 0%,#8E4DB8 55%,#DDB3F0 100%)',
    home: 'linear-gradient(140deg,#2E2748 0%,#5F5784 55%,#B8B0D8 100%)',
    drink: 'linear-gradient(140deg,#6E1522 0%,#BF3547 55%,#F5A0A6 100%)',
    bakery: 'linear-gradient(140deg,#6B4318 0%,#C98F3F 55%,#F5D79A 100%)',
    night: 'linear-gradient(140deg,#180D32 0%,#2E1A63 55%,#5A3FA8 100%)'
  };
  var TONES = [['grill', 'Castanho quente'], ['pizza', 'Vermelho tomate'], ['stew', 'Terra'], ['fresh', 'Verde fresco'], ['pharma', 'Azul saúde'], ['tech', 'Roxo vivo'],
    ['fashion', 'Rosa'], ['beauty', 'Lilás'], ['home', 'Cinza-lilás'], ['drink', 'Vermelho bebida'], ['bakery', 'Dourado'], ['night', 'Roxo escuro']];
  var GLYPHS = [['utensils', 'Restaurante'], ['burger', 'Hambúrguer'], ['pizza', 'Pizza'], ['bowl', 'Prato'], ['fries', 'Batatas fritas'], ['basket', 'Cesto de compras'],
    ['cross', 'Farmácia'], ['pill', 'Comprimido'], ['phone', 'Telemóvel'], ['headphones', 'Auscultadores'], ['shirt', 'Roupa'], ['sparkle', 'Beleza'], ['sofa', 'Casa'],
    ['cup', 'Bebidas'], ['bottle', 'Garrafa'], ['bread', 'Padaria'], ['bag', 'Saco'], ['tag', 'Etiqueta'], ['heart', 'Coração'], ['dots', 'Outros']];
  var VEHICLES = [['Mota', 'Mota'], ['Bicicleta', 'Bicicleta'], ['Carro', 'Carro'], ['A pé', 'A pé']];

  function thumb(path, tone, big) {
    var url = A.publicUrl(path), cls = 'thumb' + (big ? ' thumb-lg' : '');
    if (url) { return '<span class="' + cls + '"><img src="' + esc(url) + '" alt="" loading="lazy" decoding="async"></span>'; }
    return '<span class="' + cls + '" style="background:' + (GRADS[tone] || GRADS.night) + '" aria-hidden="true"></span>';
  }
  function tag(text, kind) { return '<span class="tag' + (kind ? ' tag-' + kind : '') + '">' + esc(text) + '</span>'; }

  /* ---------------------------------------------------------------- blocos de página */
  function head(title, sub, action) {
    return '<div class="mod-head"><div><h2 class="mod-title">' + esc(title) + '</h2>' + (sub ? '<p class="card-sub">' + esc(sub) + '</p>' : '') + '</div>' +
      (action ? '<a class="btn btn-sm" href="' + action.href + '">' + ic('plus', 18) + esc(action.label) + '</a>' : '') + '</div>';
  }
  function loadingHtml() { return '<div class="card mod-state" role="status">A carregar…</div>'; }
  function showError(el, msg, retry) {
    var box = document.createElement('div');
    box.className = 'card mod-state';
    box.innerHTML = '<p class="mod-err">' + esc(msg) + '</p><button class="btn btn-sm" type="button" data-retry>Tentar de novo</button>';
    box.querySelector('[data-retry]').onclick = retry;
    el.innerHTML = '';
    el.appendChild(box);
  }
  function emptyCard(icon, title, text, action) {
    return '<div class="card"><div class="empty"><span class="empty-ico">' + ic(icon, 34) + '</span><h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>' +
      (action ? '<a class="btn" href="' + action.href + '">' + ic('plus', 18) + esc(action.label) + '</a>' : '') + '</div></div>';
  }
  function backLink(href, label) { return '<a class="back" href="' + href + '">' + ic('arrow', 18) + esc(label) + '</a>'; }

  /* ---------------------------------------------------------------- imagens */
  /* Reduz no navegador (máx. maxSide px) e converte para WebP (ou JPEG com fundo branco se o navegador não souber WebP). */
  function resizeImage(file, maxSide) {
    return new Promise(function (resolve, reject) {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { reject(new Error('type')); return; }
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, maxSide / Math.max(w, h)), c = document.createElement('canvas');
        if (!w || !h) { reject(new Error('decode')); return; }
        c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
        var ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (b) {
          if (b && b.type === 'image/webp') { resolve(b); return; }
          ctx.globalCompositeOperation = 'destination-over'; ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, c.width, c.height);
          c.toBlob(function (j) { return j ? resolve(j) : reject(new Error('encode')); }, 'image/jpeg', 0.86);
        }, 'image/webp', 0.86);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }

  /* Biblioteca de imagens da MOVA (/media/library.json): fotos de restaurantes, lojas, perfumarias, comida… para escolher sem enviar ficheiros. */
  var LIB = null;
  function loadLibrary() {
    if (LIB) { return Promise.resolve(LIB); }
    return fetch('/media/library.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      LIB = j && Array.isArray(j.groups) ? j : { groups: [] };
      return LIB;
    }, function () { return { groups: [] }; });
  }
  function openLibrary(onPick) {
    var prev = document.activeElement, ov = document.createElement('div');
    ov.className = 'lib-ov';
    ov.innerHTML = '<div class="lib" role="dialog" aria-modal="true" aria-label="Biblioteca de imagens"><div class="lib-head"><strong>Biblioteca de imagens</strong>' +
      '<button class="alert-x" type="button" data-lib-close aria-label="Fechar">' + ic('x', 18) + '</button></div><div class="lib-tabs" role="tablist"></div><div class="lib-grid" role="list"></div>' +
      '<p class="fhint">Fotos da MOVA para escolher sem enviar ficheiros. Podes trocar a imagem quando quiseres.</p></div>';
    document.body.appendChild(ov);
    var tabs = ov.querySelector('.lib-tabs'), grid = ov.querySelector('.lib-grid'), groups = [];
    function close() { if (ov.parentNode) { ov.parentNode.removeChild(ov); } document.removeEventListener('keydown', onKey); if (prev && prev.focus) { prev.focus(); } }
    function onKey(e) { if (e.key === 'Escape') { close(); } }
    function show(i) {
      all(tabs, 'button').forEach(function (b, k) { b.setAttribute('aria-selected', k === i ? 'true' : 'false'); });
      grid.innerHTML = (groups[i].items || []).map(function (it, k) {
        return '<button class="lib-item" type="button" role="listitem" data-k="' + k + '"><img src="' + esc(A.publicUrl(it.thumb || it.path)) + '" alt="" loading="lazy" decoding="async"><span>' + esc(it.label || '') + '</span></button>';
      }).join('') || '<p class="muted">Sem imagens neste grupo.</p>';
    }
    ov.addEventListener('click', function (e) {
      if (e.target === ov || (e.target.closest && e.target.closest('[data-lib-close]'))) { close(); return; }
      var t = e.target.closest ? e.target.closest('[data-g]') : null;
      if (t) { show(Number(t.getAttribute('data-g'))); return; }
      var b = e.target.closest ? e.target.closest('.lib-item') : null;
      if (b) { var it = groups[Number(tabs.querySelector('[aria-selected=true]').getAttribute('data-g'))].items[Number(b.getAttribute('data-k'))]; close(); onPick(it); }
    });
    document.addEventListener('keydown', onKey);
    grid.innerHTML = '<p class="muted" role="status">A carregar…</p>';
    loadLibrary().then(function (lib) {
      groups = lib.groups.filter(function (g) { return g.items && g.items.length; });
      if (!groups.length) { grid.innerHTML = '<p class="muted">A biblioteca ainda está vazia.</p>'; return; }
      tabs.innerHTML = groups.map(function (g, i) { return '<button type="button" role="tab" data-g="' + i + '" aria-selected="false">' + esc(g.label) + '</button>'; }).join('');
      show(0);
      var first = ov.querySelector('.lib-item') || ov.querySelector('[data-lib-close]'); if (first) { first.focus(); }
    });
  }

  /* ---------------------------------------------------------------- formulários */
  function optionsHtml(f, v) {
    var out = f.blank !== undefined ? '<option value="">' + esc(f.blank) + '</option>' : '', i, o, seen = false;
    for (i = 0; i < f.options.length; i++) {
      o = f.options[i];
      if (String(o[0]) === String(v == null ? '' : v)) { seen = true; }
      out += '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(v == null ? '' : v) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }
    if (v && !seen) { out += '<option value="' + esc(v) + '" selected>' + esc(v) + '</option>'; }
    return out;
  }
  function fieldHtml(f, v, imgs) {
    var id = 'f-' + f.key, req = f.required ? ' <span class="req" aria-hidden="true">*</span>' : '', hint = f.hint ? '<p class="fhint" id="' + id + '-h">' + f.hint + '</p>' : '', body, lab;
    var descr = f.hint ? ' aria-describedby="' + id + '-h"' : '';
    if (f.type === 'check') {
      return '<div class="fld chk-wrap"><label class="chk"><input type="checkbox" id="' + id + '"' + (v ? ' checked' : '') + '><span>' + esc(f.label) + '</span></label>' + hint + '</div>';
    }
    if (f.type === 'image') {
      var st = imgs[f.key];
      return '<div class="fld full imgf" data-img="' + f.key + '"><span class="gate-label" id="' + id + '-l">' + esc(f.label) + '</span>' +
        '<div class="imgf-row"><span class="imgf-prev" id="' + id + '-prev">' + thumb(st.path, f.tone, true) + '</span><div class="imgf-ctl">' +
        '<input class="file-in" type="file" id="' + id + '" accept="image/jpeg,image/png,image/webp" aria-labelledby="' + id + '-l">' +
        '<div class="file-row"><label class="mini" for="' + id + '">' + ic('plus', 16) + 'Escolher imagem</label><span class="file-name" id="' + id + '-name">' + (st.path ? 'Imagem atual' : 'Nenhuma imagem escolhida') + '</span></div>' +
        '<div class="imgf-btns"><button type="button" class="mini" data-img-lib="' + f.key + '" hidden>' + ic('image', 16) + 'Escolher da biblioteca</button>' +
        '<button type="button" class="mini" data-img-clear="' + f.key + '"' + (st.path ? '' : ' hidden') + '>Remover imagem</button></div>' +
        '<p class="fhint">JPG, PNG ou WebP. É reduzida automaticamente antes de enviar.</p></div></div></div>';
    }
    lab = '<label class="gate-label" for="' + id + '">' + esc(f.label) + req + '</label>';
    if (f.type === 'date') {
      body = '<input class="gate-input" id="' + id + '" type="date" value="' + esc(v == null ? '' : v) + '"' + descr + '>';
    } else if (f.type === 'time') {
      body = '<input class="gate-input" id="' + id + '" type="time" value="' + esc(v == null ? '' : String(v).slice(0, 5)) + '"' + descr + '>';
    } else if (f.type === 'textarea') {
      body = '<textarea class="gate-input ta" id="' + id + '" rows="3" maxlength="' + (f.max || 600) + '"' + descr + '>' + esc(v == null ? '' : v) + '</textarea>';
    } else if (f.type === 'select') {
      body = '<select class="gate-input" id="' + id + '"' + descr + '>' + optionsHtml(f, v) + '</select>';
    } else {
      var mode = f.type === 'money' ? ' inputmode="decimal"' : (f.type === 'whole' ? ' inputmode="numeric"' : (f.type === 'rating' ? ' inputmode="decimal"' : (f.type === 'tel' ? ' inputmode="tel" autocomplete="off"' : '')));
      body = '<input class="gate-input" id="' + id + '" type="' + (f.type === 'tel' ? 'tel' : 'text') + '"' + mode + ' maxlength="' + (f.max || 120) + '"' +
        (f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : '') + ' value="' + esc(v == null ? '' : (f.type === 'rating' ? String(v).replace('.', ',') : v)) + '"' + descr + '>';
    }
    return '<div class="fld' + (f.full ? ' full' : '') + '"' + (f.hidden ? ' hidden' : '') + ' data-fld="' + f.key + '">' + lab + body + hint + '</div>';
  }

  /* Lê e valida o formulário. Devolve { vals } ou { error, field }. */
  function readForm(root, fields, imgs) {
    var vals = {}, bad = null;
    function fail(f, msg) { if (!bad) { bad = { field: f, error: msg }; } }
    fields.forEach(function (f) {
      var node = root.querySelector('#f-' + f.key), wrap = root.querySelector('[data-fld="' + f.key + '"]'), raw, v;
      if (f.type === 'image') { vals[f.key] = imgs[f.key]; return; }
      if (!node || (wrap && wrap.hidden)) { vals[f.key] = undefined; return; }
      if (f.type === 'check') { vals[f.key] = node.checked; return; }
      raw = String(node.value).trim();
      if (!raw) {
        if (f.required) { fail(f, 'Preenche o campo «' + f.label + '».'); }
        vals[f.key] = null; return;
      }
      if (f.type === 'date') { if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) { fail(f, 'Escolhe uma data válida em «' + f.label + '».'); } vals[f.key] = raw; return; }
      if (f.type === 'time') { if (!/^\d{2}:\d{2}/.test(raw)) { fail(f, 'Escolhe uma hora válida em «' + f.label + '».'); } vals[f.key] = raw.slice(0, 5); return; }
      if (f.type === 'money') { v = parseMoney(raw); if (isNaN(v)) { fail(f, 'Escreve um valor válido em «' + f.label + '» (por exemplo 2500).'); } vals[f.key] = v; return; }
      if (f.type === 'whole') { v = parseWhole(raw); if (isNaN(v)) { fail(f, 'Em «' + f.label + '» escreve só um número inteiro (por exemplo 30).'); } vals[f.key] = v; return; }
      if (f.type === 'rating') { v = parseRating(raw); if (isNaN(v)) { fail(f, 'Em «' + f.label + '» escreve uma nota de 1 a 5 (por exemplo 4,8).'); } vals[f.key] = v; return; }
      if (f.type === 'tel' && !phoneOk(raw)) { fail(f, 'Escreve um número de telemóvel válido em «' + f.label + '» (por exemplo 923 000 000).'); }
      vals[f.key] = raw;
    });
    return bad ? bad : { vals: vals };
  }

  /* ---------------------------------------------------------------- motor de lista + formulário (Categorias, Lojas, Produtos, Entregadores)
     cfg: { route, table, title, singular, newLabel, listPath(), renderItem(item), search(item), toggle:{key,on,off},
            empty:{icon,title,text}, prepare(item, ctx) → Promise<data>, fields(data, item) → [..], defaults(data),
            afterRender(form, data, item), beforeSave(vals, item, data) → Promise<vals>, slug:true|false, toolbar(data) } */
  function makeModule(cfg) {
    var S = { q: '' };

    function listView(el) {
      el.innerHTML = head(cfg.title, cfg.sub, { href: '#' + cfg.route + '/novo', label: cfg.newLabel }) + loadingHtml();
      var pre = cfg.listPrepare ? cfg.listPrepare(S) : Promise.resolve(null);
      pre.then(function () { return api('GET', cfg.listPath(S)); }).then(function (r) {
        if (!alive(el)) { return; }
        if (!r.ok) { showError(el, r.error || 'Não foi possível carregar a lista.', function () { listView(el); }); return; }
        drawList(el, r.data || []);
      });
    }

    function itemHtml(it) {
      var d = cfg.renderItem(it), t = cfg.toggle, on = it[t.key];
      return '<li class="li"><div class="li-thumb">' + d.thumb + '</div><div class="li-body"><div class="li-title">' + esc(d.title) + '</div><div class="li-meta">' + d.meta + '</div>' +
        '<div class="li-tags">' + d.tags + '</div></div><div class="li-act"><a class="mini" href="#' + cfg.route + '/' + it.id + '">' + ic('edit', 16) + 'Editar</a>' +
        '<button class="mini" type="button" data-toggle="' + it.id + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(on ? t.on : t.off) + '</button>' +
        ((cfg.removable || cfg.remove) ? '<button class="mini mini-danger" type="button" data-remove="' + it.id + '">' + ic('trash', 16) + 'Remover</button>' : '') + '</div></li>';
    }

    /* Remover de vez. Com registos ligados (encomendas…) a base de dados recusa e o ecrã explica; a loja fica arquivada. */
    function removeItem(it) {
      if (cfg.remove) { return cfg.remove(it); }
      return api('DELETE', '/rest/v1/' + cfg.table + '?id=eq.' + encodeURIComponent(it.id), { prefer: 'return=representation' }).then(function (r) {
        if (r.ok && r.data && r.data.length) { return { ok: true, msg: 'Removido.' }; }
        if (r.ok) { return { ok: false, error: 'Não foi possível remover (sem permissão ou já não existe).' }; }
        if (r.data && r.data.code === '23503') { return { ok: false, error: 'Não pode ser removido porque está ligado a encomendas ou a outros registos. Usa «' + cfg.toggle.on + '» para o esconder da app.' }; }
        return { ok: false, error: r.error || 'Não foi possível remover. Tenta de novo.' };
      });
    }

    function drawList(el, items) {
      var extra = cfg.toolbar ? cfg.toolbar(S) : '';
      var shell = head(cfg.title, cfg.sub, { href: '#' + cfg.route + '/novo', label: cfg.newLabel });
      if (!items.length && !S.q && !(cfg.hasFilter && cfg.hasFilter(S))) {
        el.innerHTML = shell + emptyCard(cfg.empty.icon, cfg.empty.title, cfg.empty.text, { href: '#' + cfg.route + '/novo', label: cfg.newLabel });
        return;
      }
      el.innerHTML = shell + '<div class="toolbar">' + extra +
        '<input class="gate-input" id="mq" type="search" placeholder="Pesquisar" aria-label="Pesquisar em ' + esc(cfg.title) + '" value="' + esc(S.q) + '"></div>' +
        '<ul class="lst" id="lst"></ul><p class="mod-count" id="cnt" role="status"></p>';
      function paint() {
        var q = S.q.toLowerCase(), shown = items.filter(function (it) { return !q || cfg.search(it).toLowerCase().indexOf(q) > -1; });
        el.querySelector('#lst').innerHTML = shown.map(itemHtml).join('');
        el.querySelector('#cnt').textContent = shown.length === items.length ? items.length + (items.length === 1 ? ' registo' : ' registos') : shown.length + ' de ' + items.length + ' registos';
        if (!shown.length) { el.querySelector('#lst').innerHTML = '<li class="card mod-state">Nada encontrado para esta pesquisa.</li>'; }
      }
      paint();
      el.querySelector('#mq').oninput = function () { S.q = this.value; paint(); };
      if (cfg.bindToolbar) { cfg.bindToolbar(el, S, function () { listView(el); }); }
      el.querySelector('#lst').onclick = function (e) {
        var rm = e.target.closest ? e.target.closest('[data-remove],[data-remove-yes],[data-remove-no]') : null;
        if (rm) {
          var li = rm.closest('li'), act = li.querySelector('.li-act'), rid = rm.getAttribute('data-remove') || rm.getAttribute('data-remove-yes') || rm.getAttribute('data-remove-no');
          var rit = items.filter(function (x) { return x.id === rid; })[0];
          if (!rit) { return; }
          if (rm.hasAttribute('data-remove')) {
            li.setAttribute('data-act-html', act.innerHTML);
            act.innerHTML = '<span class="rm-ask">Remover «' + esc(cfg.renderItem(rit).title) + '» para sempre?</span><button class="mini mini-danger" type="button" data-remove-yes="' + rid + '">Sim, remover</button><button class="mini" type="button" data-remove-no="' + rid + '">Não</button>';
            act.querySelector('[data-remove-no]').focus();
          } else if (rm.hasAttribute('data-remove-no')) {
            act.innerHTML = li.getAttribute('data-act-html') || ''; li.removeAttribute('data-act-html');
          } else {
            act.querySelectorAll('button').forEach(function (x) { x.disabled = true; });
            removeItem(rit).then(function (res) {
              if (!alive(el)) { return; }
              if (!res.ok) { act.innerHTML = li.getAttribute('data-act-html') || ''; toast(res.error); return; }
              if (res.archived) { rit[cfg.toggle.key] = false; } else { items.splice(items.indexOf(rit), 1); }
              toast(res.msg || 'Removido.');
              var pos0 = window.pageYOffset;
              if (!items.length) { drawList(el, items); } else { paint(); }
              window.scrollTo(0, pos0);
            });
          }
          return;
        }
        var b = e.target.closest ? e.target.closest('[data-toggle]') : null;
        if (!b || b.disabled) { return; }
        var id = b.getAttribute('data-toggle'), it = items.filter(function (x) { return x.id === id; })[0], body = {};
        if (!it) { return; }
        body[cfg.toggle.key] = !it[cfg.toggle.key];
        b.disabled = true;
        api('PATCH', '/rest/v1/' + cfg.table + '?id=eq.' + encodeURIComponent(id), { body: body, prefer: 'return=representation' }).then(function (r) {
          if (!alive(el)) { return; }
          if (!r.ok || !r.data || !r.data.length) { b.disabled = false; toast(r.error || 'Não foi possível alterar. Tenta de novo.'); return; }
          it[cfg.toggle.key] = body[cfg.toggle.key];
          toast(body[cfg.toggle.key] ? (cfg.toggle.msgOn || 'Ativado.') : (cfg.toggle.msgOff || 'Desativado. Os dados ficam guardados.'));
          var pos = window.pageYOffset;
          paint();
          window.scrollTo(0, pos);
        });
      };
    }

    function formView(el, id) {
      var isNew = id === 'novo';
      if (!isNew && !isId(id)) { el.innerHTML = backLink('#' + cfg.route, 'Voltar') + emptyCard('info', 'Registo não encontrado', 'O endereço não corresponde a nenhum registo.'); return; }
      el.innerHTML = loadingHtml();
      var itemP = isNew ? Promise.resolve({ ok: true, data: null }) : api('GET', '/rest/v1/' + cfg.table + '?select=*&id=eq.' + encodeURIComponent(id));
      itemP.then(function (r) {
        if (!alive(el)) { return; }
        if (!r.ok) { showError(el, r.error || 'Não foi possível carregar.', function () { formView(el, id); }); return; }
        var item = isNew ? null : (r.data && r.data[0]);
        if (!isNew && !item) { el.innerHTML = backLink('#' + cfg.route, 'Voltar') + emptyCard('info', 'Registo não encontrado', 'Este registo já não existe ou não tens acesso a ele.'); return; }
        return cfg.prepare(item, { id: id }).then(function (data) {
          if (!alive(el)) { return; }
          drawForm(el, item, data);
        });
      });
    }

    function drawForm(el, item, data) {
      var fields = cfg.fields(data, item), vals = item || cfg.defaults(data), imgs = {}, saving = false, html = '', i, f;
      fields.forEach(function (x) { if (x.type === 'image') { imgs[x.key] = { path: item ? item[x.key] : null, blob: null, url: null, cleared: false }; } });
      for (i = 0; i < fields.length; i++) { f = fields[i]; html += (f.group && f.group !== (fields[i - 1] || {}).group ? '<div class="fgroup">' + esc(f.group) + '</div>' : '') + fieldHtml(f, vals[f.key], imgs); }
      el.innerHTML = backLink('#' + cfg.route, cfg.backLabel || ('Voltar a ' + cfg.title.toLowerCase())) +
        '<section class="card" aria-labelledby="h-form"><div class="card-head"><div><h2 class="card-title" id="h-form">' + esc(item ? 'Editar ' + cfg.singular : cfg.newLabel) + '</h2>' +
        (cfg.formSub ? '<p class="card-sub">' + esc(cfg.formSub) + '</p>' : '') + '</div></div>' +
        '<form class="form" id="mod-form" novalidate><div class="gate-error form-error" id="form-error" role="alert" hidden></div>' + html +
        '<div class="form-actions"><button class="btn gate-btn-inline" type="submit" id="save">' + esc(item ? 'Guardar alterações' : 'Guardar') + '</button><a class="btn btn-ghost" href="#' + cfg.route + '">Cancelar</a></div></form></section>';
      var form = el.querySelector('#mod-form'), errBox = el.querySelector('#form-error'), saveBtn = el.querySelector('#save');
      function showErr(msg, field) {
        errBox.textContent = msg; errBox.hidden = false;
        errBox.scrollIntoView({ block: 'center', behavior: 'smooth' });
        var n = field && form.querySelector('#f-' + field.key);
        if (n) { n.setAttribute('aria-invalid', 'true'); n.focus({ preventScroll: true }); }
      }
      /* Imagens */
      form.addEventListener('change', function (e) {
        var inp = e.target, wrap = inp && inp.closest ? inp.closest('[data-img]') : null;
        if (!wrap || inp.type !== 'file' || !inp.files || !inp.files[0]) { return; }
        var key = wrap.getAttribute('data-img'), fdef = fields.filter(function (x) { return x.key === key; })[0];
        resizeImage(inp.files[0], fdef.maxSide || 1024).then(function (blob) {
          if (!alive(el)) { return; }
          if (imgs[key].url) { URL.revokeObjectURL(imgs[key].url); }
          imgs[key].blob = blob; imgs[key].url = URL.createObjectURL(blob); imgs[key].cleared = false;
          wrap.querySelector('.imgf-prev').innerHTML = '<span class="thumb thumb-lg"><img src="' + imgs[key].url + '" alt="Pré-visualização"></span>';
          wrap.querySelector('[data-img-clear]').hidden = false;
          wrap.querySelector('.file-name').textContent = 'Nova imagem pronta: ' + inp.files[0].name;
          errBox.hidden = true;
        }, function () { inp.value = ''; showErr('Não consegui ler esta imagem. Escolhe um ficheiro JPG, PNG ou WebP.'); });
      });
      form.addEventListener('click', function (e) {
        var b = e.target.closest ? e.target.closest('[data-img-clear]') : null;
        if (!b) { return; }
        var key = b.getAttribute('data-img-clear'), fdef = fields.filter(function (x) { return x.key === key; })[0], wrap = form.querySelector('[data-img="' + key + '"]');
        imgs[key].blob = null; imgs[key].cleared = true; imgs[key].path = null;
        if (imgs[key].url) { URL.revokeObjectURL(imgs[key].url); imgs[key].url = null; }
        wrap.querySelector('input[type=file]').value = '';
        wrap.querySelector('.file-name').textContent = 'Nenhuma imagem escolhida';
        wrap.querySelector('.imgf-prev').innerHTML = thumb(null, fdef.tone, true);
        b.hidden = true;
      });
      form.addEventListener('click', function (e) {
        var b = e.target.closest ? e.target.closest('[data-img-lib]') : null;
        if (!b) { return; }
        var key = b.getAttribute('data-img-lib'), fdef = fields.filter(function (x) { return x.key === key; })[0], wrap = form.querySelector('[data-img="' + key + '"]');
        openLibrary(function (it) {
          if (!alive(el)) { return; }
          if (imgs[key].url) { URL.revokeObjectURL(imgs[key].url); imgs[key].url = null; }
          imgs[key].blob = null; imgs[key].cleared = false; imgs[key].path = it.path;
          wrap.querySelector('input[type=file]').value = '';
          wrap.querySelector('.imgf-prev').innerHTML = thumb(it.path, fdef.tone, true);
          wrap.querySelector('.file-name').textContent = 'Da biblioteca: ' + (it.label || 'imagem');
          wrap.querySelector('[data-img-clear]').hidden = false;
          errBox.hidden = true;
        });
      });
      form.addEventListener('input', function (e) { if (e.target && e.target.removeAttribute) { e.target.removeAttribute('aria-invalid'); } });
      form.addEventListener('change', function (e) { if (e.target && e.target.removeAttribute) { e.target.removeAttribute('aria-invalid'); } });
      /* O botão da biblioteca só aparece quando a biblioteca tem imagens. */
      loadLibrary().then(function (lib) {
        if (alive(el) && lib.groups.some(function (g) { return g.items && g.items.length; })) { all(form, '[data-img-lib]').forEach(function (b) { b.hidden = false; }); }
      });
      if (cfg.afterRender) { cfg.afterRender(form, data, item); }

      form.onsubmit = function (e) {
        e.preventDefault();
        if (saving) { return; }
        all(form, '[aria-invalid]').forEach(function (n) { n.removeAttribute('aria-invalid'); });
        errBox.hidden = true;
        var res = readForm(form, fields, imgs);
        if (res.error) { showErr(res.error, res.field); return; }
        var v = res.vals;
        if (cfg.validate) { var msg = cfg.validate(v, data); if (msg) { showErr(msg.error || msg, msg.field && fields.filter(function (x) { return x.key === msg.field; })[0]); return; } }
        saving = true; saveBtn.disabled = true; saveBtn.textContent = 'A guardar…';
        function stop(msg) { saving = false; saveBtn.disabled = false; saveBtn.textContent = item ? 'Guardar alterações' : 'Guardar'; if (alive(el)) { showErr(msg); } }

        /* 1) enviar imagens novas; 2) passos próprios do módulo; 3) gravar */
        var folder = cfg.imageFolder || cfg.route, base = slugify(v.name || v.title || v.full_name || cfg.singular);
        var keys = fields.filter(function (x) { return x.type === 'image'; }).map(function (x) { return x.key; });
        var chain = Promise.resolve(), out = {};
        keys.forEach(function (k) {
          chain = chain.then(function () {
            var st = v[k];
            if (st.blob) {
              var ext = st.blob.type === 'image/webp' ? 'webp' : 'jpg', path = folder + '/' + base + '-' + k.replace(/_path$/, '') + '-' + Date.now().toString(36) + '.' + ext;
              return A.uploadImage(path, st.blob).then(function (u) { if (!u.ok) { throw new Error(u.error); } out[k] = path; });
            }
            out[k] = st.cleared ? null : (st.path || null);
          });
        });
        chain.then(function () {
          keys.forEach(function (k) { v[k] = out[k]; });
          return cfg.beforeSave ? cfg.beforeSave(v, item, data) : v;
        }).then(function (vv) {
          var payload = {};
          fields.forEach(function (x) { if (!x.skip && vv[x.key] !== undefined) { payload[x.key] = vv[x.key]; } });
          if (cfg.payload) { payload = cfg.payload(payload, vv, item); }
          var slugP = (!item && cfg.slug) ? freeSlug(cfg.table, slugify(vv.name), cfg.slugCol).then(function (s) { payload[cfg.slugCol || 'slug'] = s; }) : Promise.resolve();
          return slugP.then(function () {
            return item ? api('PATCH', '/rest/v1/' + cfg.table + '?id=eq.' + encodeURIComponent(item.id), { body: payload, prefer: 'return=representation' })
              : api('POST', '/rest/v1/' + cfg.table, { body: payload, prefer: 'return=representation' });
          });
        }).then(function (r) {
          if (!r.ok || !r.data || !r.data.length) { stop(r.error || 'Não foi possível guardar (sem permissão ou o registo já não existe).'); return; }
          toast(item ? 'Alterações guardadas.' : cfg.createdMsg);
          var after = cfg.afterSave ? cfg.afterSave(r.data[0], item) : null;
          Promise.resolve(after).then(function () { A.go(cfg.route); }, function () { A.go(cfg.route); });
        }, function (err) { stop((err && err.message) || 'Não foi possível guardar. Tenta de novo.'); });
      };
    }

    return {
      mount: function (el, sub) {
        if (sub) { formView(el, sub); } else { S.q = ''; listView(el); }
      }
    };
  }

  /* ---------------------------------------------------------------- Categorias */
  A.register('categorias', makeModule({
    route: 'categorias', removable: true, table: 'categories', title: 'Categorias', sub: 'Agrupam as lojas no marketplace (restaurantes, farmácias…).', singular: 'categoria',
    newLabel: 'Adicionar categoria', createdMsg: 'Categoria adicionada.', slug: true, imageFolder: 'categories',
    listPath: function () { return '/rest/v1/categories?select=*&order=sort_order.asc,name.asc'; },
    search: function (c) { return c.name + ' ' + c.slug; },
    toggle: { key: 'is_active', on: 'Desativar', off: 'Ativar' },
    empty: { icon: 'grid', title: 'Ainda não há categorias', text: 'Cria a primeira categoria (por exemplo Restaurantes). As lojas escolhem uma categoria ao serem adicionadas.' },
    renderItem: function (c) {
      return { thumb: thumb(c.image_path, c.tone), title: c.name, meta: 'Ordem ' + c.sort_order + ' · ' + esc(c.slug), tags: tag(c.is_active ? 'Ativa' : 'Inativa', c.is_active ? 'ok' : 'off') };
    },
    prepare: function () {
      return api('GET', '/rest/v1/categories?select=sort_order&order=sort_order.desc&limit=1').then(function (r) { return { next: ((r.ok && r.data && r.data[0]) ? r.data[0].sort_order : 0) + 1 }; });
    },
    defaults: function (d) { return { glyph: 'dots', tone: 'night', sort_order: d.next, is_active: true, layout: 'auto' }; },
    fields: function () {
      return [
        { key: 'name', label: 'Nome da categoria', type: 'text', required: true, max: 60, placeholder: 'Ex.: Restaurantes', full: true },
        { key: 'layout', label: 'O que aparece primeiro', type: 'select', full: true,
          options: [['auto', 'Automático: produtos primeiro se houver mais produtos do que lojas'], ['products', 'Produtos primeiro (lojas em cima para escolher)'], ['stores', 'Lojas primeiro (como os restaurantes)']] },
        { key: 'glyph', label: 'Ícone', type: 'select', options: GLYPHS },
        { key: 'tone', label: 'Cor', type: 'select', options: TONES },
        { key: 'sort_order', label: 'Ordem de apresentação', type: 'whole', hint: 'Números menores aparecem primeiro.' },
        { key: 'image_path', label: 'Imagem (opcional)', type: 'image', maxSide: 800 },
        { key: 'is_active', label: 'Categoria ativa (visível para os clientes)', type: 'check' }
      ];
    },
    payload: function (p) { if (p.sort_order == null) { p.sort_order = 0; } return p; }
  }));

  /* ---------------------------------------------------------------- Lojas */
  A.register('lojas', makeModule({
    route: 'lojas', table: 'stores',
    remove: function (it) {
      return api('POST', '/rest/v1/rpc/admin_remove_store', { body: { p_id: it.id } }).then(function (r) {
        if (!r.ok) { return { ok: false, error: r.error || 'Não foi possível remover a loja.' }; }
        if (r.data && r.data.action === 'archived') { return { ok: true, archived: true, msg: 'Esta loja tem ' + r.data.orders + ' encomenda(s), por isso foi arquivada: já não aparece na app e o histórico ficou guardado.' }; }
        return { ok: true, msg: 'Loja removida, com os seus menus e produtos.' };
      });
    }, title: 'Lojas', sub: 'Lojas e restaurantes que vendem na MOVA.', singular: 'loja', formSub: 'Os campos com * são obrigatórios.',
    newLabel: 'Adicionar loja', createdMsg: 'Loja adicionada.', slug: true, imageFolder: 'stores',
    listPath: function () { return '/rest/v1/stores?select=*,categories(name)&order=created_at.desc&limit=500'; },
    search: function (s) { return s.name + ' ' + (s.kind || '') + ' ' + ((s.categories && s.categories.name) || '') + ' ' + (s.address || ''); },
    toggle: { key: 'is_active', on: 'Desativar', off: 'Ativar' },
    empty: { icon: 'store', title: 'Ainda não há lojas', text: 'Adiciona a primeira loja ou restaurante. Depois podes criar os produtos e o menu dela.' },
    renderItem: function (s) {
      var tags = tag(s.is_active ? 'Ativa' : 'Inativa', s.is_active ? 'ok' : 'off') + (s.is_house ? tag('Loja da MOVA · produtos próprios', 'brand') : '') + (s.is_verified ? tag('Verificada', 'brand') : '') + (s.is_popular ? tag('Popular') : '') + (s.is_recommended ? tag('Recomendada') : '') + (s.is_open === false ? tag('Fechada', 'off') : '') + (s.min_order > 0 ? tag('Mínimo ' + A.kz(s.min_order)) : '') + (s.fee_by_distance ? tag(s.lat != null ? 'Frete pela distância' : 'Frete pela distância · falta a localização', s.lat != null ? '' : 'off') : '');
      var bits = [s.kind, s.categories && s.categories.name, s.delivery_fee > 0 ? 'Entrega ' + kz(s.delivery_fee) : 'Entrega grátis'].filter(Boolean).map(esc);
      return { thumb: thumb(s.logo_path, s.tone), title: s.name, meta: bits.join(' · '), tags: tags };
    },
    prepare: function () {
      return api('GET', '/rest/v1/categories?select=id,name&order=sort_order.asc,name.asc').then(function (r) { return { cats: (r.ok && r.data) || [] }; });
    },
    defaults: function () { return { glyph: 'utensils', tone: 'grill', delivery_fee: 0, min_order: 0, fee_included_m: 1000, fee_step_m: 500, fee_step_price: 150, is_open: true, is_active: true, is_verified: false, is_popular: false, is_recommended: false }; },
    afterRender: function (form) {
      if (!A.aiAttach) { return; }
      A.aiAttach(form.querySelector('[data-fld="description"]'), {
        task: 'store', briefLabel: 'Pontos a destacar (opcional)', briefPlaceholder: 'Ex.: especialistas em frango assado, aberto até tarde',
        collect: function () {
          var name = form.querySelector('#f-name').value.trim();
          if (!name) { return { error: 'Escreve primeiro o nome da loja.', focus: form.querySelector('#f-name') }; }
          return { name: name, kind: form.querySelector('#f-kind').value.trim(), address: form.querySelector('#f-address').value.trim() };
        },
        apply: function (o) { A.aiSetValue(form.querySelector('#f-description'), o.description); }
      });
    },
    fields: function (d) {
      return [
        { key: 'name', label: 'Nome da loja', type: 'text', required: true, max: 80, placeholder: 'Ex.: Burger House', full: true, group: 'Informação' },
        { key: 'category_id', label: 'Categoria', type: 'select', blank: '— Sem categoria —', options: d.cats.map(function (c) { return [c.id, c.name]; }),
          hint: d.cats.length ? '' : 'Ainda não há categorias. <a href="#categorias/novo">Cria uma categoria</a> primeiro.' },
        { key: 'category2_id', label: 'Segunda categoria (opcional)', type: 'select', blank: '— Nenhuma —', options: d.cats.map(function (c) { return [c.id, c.name]; }),
          hint: 'A loja aparece nas duas abas de categorias (por exemplo Restaurantes e Fast food).' },
        { key: 'kind', label: 'Tipo de loja', type: 'text', max: 60, placeholder: 'Ex.: Hambúrgueres' },
        { key: 'description', label: 'Descrição', type: 'textarea', max: 400, full: true },
        { key: 'address', label: 'Morada', type: 'text', max: 160, placeholder: 'Rua, bairro, Huambo' },
        { key: 'phone', label: 'Telefone', type: 'tel', max: 30, placeholder: '923 000 000' },
        { key: 'hours_text', label: 'Horário', type: 'text', max: 80, placeholder: 'Ex.: Aberto até às 23:00', full: true },
        { key: 'delivery_fee', label: 'Taxa de entrega (Kz)', type: 'money', required: true, hint: 'Escreve 0 para entrega grátis.', group: 'Entrega', full: true },
        { key: 'fee_by_distance', label: 'Cobrar a entrega pela distância até ao cliente', type: 'check', full: true,
          hint: 'A taxa acima é o valor base. Depois dos metros incluídos, soma o acréscimo a cada bloco de metros. Precisa das coordenadas da loja.' },
        { key: 'lat', label: 'Latitude da loja', type: 'text', max: 20, placeholder: 'Ex.: -12.7761',
          hint: 'No Google Maps, toca sem largar no sítio da loja e copia os dois números (latitude e longitude).' },
        { key: 'lng', label: 'Longitude da loja', type: 'text', max: 20, placeholder: 'Ex.: 15.7392' },
        { key: 'fee_included_m', label: 'Metros incluídos na taxa base', type: 'whole', placeholder: '1000', hint: '1000 = o primeiro quilómetro está incluído.' },
        { key: 'fee_step_m', label: 'Acrescenta a cada (metros)', type: 'whole', placeholder: '500' },
        { key: 'fee_step_price', label: 'Acréscimo por bloco (Kz)', type: 'money', placeholder: '150', hint: '150 a cada 500 m = 300 Kz por quilómetro a mais.' },
        { key: 'max_distance_m', label: 'Distância máxima de entrega (metros)', type: 'whole', placeholder: 'Vazio = sem limite',
          hint: 'Medida pelas ruas (já com a margem de 30 % sobre a linha reta). Vazio = sem limite.' },
        { key: 'eta_min_minutes', label: 'Tempo mínimo (min)', type: 'whole', placeholder: '25' },
        { key: 'eta_max_minutes', label: 'Tempo máximo (min)', type: 'whole', placeholder: '35' },
        { key: 'tone', label: 'Cor do cartão', type: 'select', options: TONES, group: 'Aparência' },
        { key: 'glyph', label: 'Ícone', type: 'select', options: GLYPHS },
        { key: 'logo_path', label: 'Logótipo', type: 'image', maxSide: 600, tone: 'grill' },
        { key: 'cover_path', label: 'Imagem de capa', type: 'image', maxSide: 1400, tone: 'grill' },
        { key: 'is_active', label: 'Loja ativa (visível para os clientes)', type: 'check', group: 'Estado' },
        { key: 'is_verified', label: 'Loja verificada', type: 'check' },
        { key: 'is_popular', label: 'Mostrar nos populares do Início (restaurantes e lojas populares)', type: 'check' },
        { key: 'is_recommended', label: 'Mostrar como recomendada', type: 'check' },
        { key: 'min_order', label: 'Pedido mínimo (Kz)', type: 'money', placeholder: '0 = sem mínimo', group: 'Entrega e horário',
          hint: 'Valor mínimo dos produtos para esta loja aceitar o pedido. 0 = sem mínimo.' },
        { key: 'free_from', label: 'Entrega grátis a partir de (Kz)', type: 'money', placeholder: 'Vazio = regra geral',
          hint: 'Só para esta loja. Vazio = usa a regra geral (em «Entrega e frete»). O frete desta loja pode ser diferente do geral conforme o modo escolhido em «Entrega e frete».' },
        { key: 'is_open', label: 'Loja aberta (desliga para fechar já)', type: 'check', full: true },
        { key: 'opens_at', label: 'Abre às (opcional)', type: 'time', hint: 'Hora de Luanda. Com «Fecha às», a loja só recebe encomendas neste horário.' },
        { key: 'closes_at', label: 'Fecha às (opcional)', type: 'time', hint: 'Se for antes da hora de abertura, passa da meia-noite (por exemplo das 18:00 às 02:00).' },
        { key: 'shown_orders', label: 'Pedidos feitos (número mostrado)', type: 'whole', placeholder: 'Deixa vazio para usar o real', group: 'Números mostrados aos clientes', full: true,
          hint: 'Os números reais (pedidos entregues e estrelas dos clientes) já aparecem sozinhos. Só preenche estes campos se a loja já vendia antes da MOVA, e escreve apenas números verdadeiros. Vazio = usa o real.' },
        { key: 'shown_rating', label: 'Estrelas (nota média de 1 a 5)', type: 'rating', placeholder: 'Ex.: 4,8' },
        { key: 'shown_reviews', label: 'Número de avaliações', type: 'whole', placeholder: 'Ex.: 23' }
      ];
    },
    validate: function (v) {
      if (v.eta_min_minutes != null && v.eta_max_minutes != null && v.eta_max_minutes < v.eta_min_minutes) { return { error: 'O tempo máximo tem de ser igual ou maior que o mínimo.', field: 'eta_max_minutes' }; }
      if (v.min_order == null) { v.min_order = 0; }
      if (!(v.free_from > 0)) { v.free_from = null; }
      var cd = function (x) { var t = String(x == null ? '' : x).trim().replace(',', '.'); if (!t) { return null; } return /^-?\d{1,3}(\.\d{1,8})?$/.test(t) ? Number(t) : NaN; };
      var la = cd(v.lat), ln = cd(v.lng);
      if (isNaN(la) || isNaN(ln) || (la == null) !== (ln == null) || (la != null && (Math.abs(la) > 90 || Math.abs(ln) > 180))) { return { error: 'As coordenadas têm de ser dois números (latitude e longitude), por exemplo -12.7761 e 15.7392.', field: 'lat' }; }
      v.lat = la; v.lng = ln;
      if (v.fee_by_distance && la == null) { return { error: 'Para cobrar a entrega pela distância, escreve a latitude e a longitude da loja.', field: 'lat' }; }
      if (v.fee_included_m == null) { v.fee_included_m = 1000; }
      if (!(v.fee_step_m >= 100)) { v.fee_step_m = 500; }
      if (v.fee_step_price == null) { v.fee_step_price = 150; }
      if (!(v.max_distance_m > 0)) { v.max_distance_m = null; }
      if (!v.category2_id) { v.category2_id = null; }
      if (!v.opens_at !== !v.closes_at) { return { error: 'Para ter horário, preenche «Abre às» e «Fecha às» (ou deixa os dois vazios).', field: v.opens_at ? 'closes_at' : 'opens_at' }; }
      return null;
    }
  }));

  /* ---------------------------------------------------------------- Produtos e menus */
  var PS = { store: '' }; /* loja escolhida no filtro da lista */
  A.register('produtos-e-menus', makeModule({
    route: 'produtos-e-menus', removable: true, table: 'products', title: 'Produtos e menus', sub: 'Produtos de cada loja, organizados por secções do menu.', singular: 'produto', formSub: 'Os campos com * são obrigatórios.',
    newLabel: 'Adicionar produto', createdMsg: 'Produto adicionado.', imageFolder: 'products',
    hasFilter: function () { return !!PS.store; },
    listPrepare: function () {
      return api('GET', '/rest/v1/stores?select=id,name,is_house&order=is_house.desc,name.asc&limit=500').then(function (r) { PS.stores = (r.ok && r.data) || []; });
    },
    listPath: function () {
      return '/rest/v1/products?select=*,stores(name),menu_sections(name)&order=created_at.desc&limit=1000' + (PS.store ? '&store_id=eq.' + encodeURIComponent(PS.store) : '');
    },
    toolbar: function () {
      return '<select class="gate-input" id="pf-store" aria-label="Filtrar por loja"><option value="">Todas as lojas</option>' +
        (PS.stores || []).map(function (s) { return '<option value="' + esc(s.id) + '"' + (s.id === PS.store ? ' selected' : '') + '>' + esc(s.is_house ? 'MOVA · produtos próprios' : s.name) + '</option>'; }).join('') + '</select>';
    },
    bindToolbar: function (el, S, reload) {
      var sel = el.querySelector('#pf-store');
      if (sel) { sel.onchange = function () { PS.store = this.value; reload(); }; }
    },
    search: function (p) { return p.name + ' ' + ((p.stores && p.stores.name) || '') + ' ' + ((p.menu_sections && p.menu_sections.name) || ''); },
    toggle: { key: 'is_available', on: 'Marcar esgotado', off: 'Marcar disponível', msgOn: 'Marcado como disponível.', msgOff: 'Marcado como esgotado. O produto fica guardado.' },
    empty: { icon: 'box', title: 'Ainda não há produtos', text: 'Adiciona o primeiro produto. Precisas de ter pelo menos uma loja criada.' },
    renderItem: function (p) {
      var price = '<strong class="num">' + kz(p.price) + '</strong>' + (p.old_price ? ' <s class="muted num">' + kz(p.old_price) + '</s>' : '');
      var meta = esc((p.stores && p.stores.name) || '—') + ((p.menu_sections && p.menu_sections.name) ? ' · ' + esc(p.menu_sections.name) : '') + ' · ' + price;
      var tags = tag(p.is_available ? 'Disponível' : 'Esgotado', p.is_available ? 'ok' : 'off') + (p.is_popular ? tag('Popular') : '') + (p.is_featured ? tag('Destaque', 'brand') : '');
      return { thumb: thumb(p.image_path, p.tone), title: p.name, meta: meta, tags: tags };
    },
    prepare: function (item) {
      return api('GET', '/rest/v1/stores?select=id,name,is_active,is_house&order=is_house.desc,name.asc&limit=500').then(function (r) {
        var stores = (r.ok && r.data) || [], sid = item ? item.store_id : (PS.store || (stores[0] && stores[0].id) || '');
        var secP = sid ? api('GET', '/rest/v1/menu_sections?select=id,name&store_id=eq.' + encodeURIComponent(sid) + '&order=sort_order.asc,name.asc') : Promise.resolve({ ok: true, data: [] });
        var catP = api('GET', '/rest/v1/categories?select=id,name&order=sort_order.asc,name.asc');
        return Promise.all([secP, catP]).then(function (rs) { return { stores: stores, sections: (rs[0].ok && rs[0].data) || [], store: sid, cats: (rs[1].ok && rs[1].data) || [] }; });
      });
    },
    defaults: function (d) { return { store_id: d.store, glyph: 'burger', tone: 'grill', sort_order: 0, is_available: true, is_popular: false, is_featured: false }; },
    fields: function (d) {
      return [
        { key: 'store_id', label: 'Loja', type: 'select', required: true, options: d.stores.map(function (s) { return [s.id, s.is_house ? 'MOVA · produto da própria MOVA (sem loja)' : s.name + (s.is_active ? '' : ' (inativa)')]; }), full: true, group: 'Produto',
          hint: d.stores.length ? '' : 'Ainda não há lojas. <a href="#lojas/novo">Adiciona uma loja</a> primeiro.' },
        { key: 'name', label: 'Nome do produto', type: 'text', required: true, max: 100, placeholder: 'Ex.: Hambúrguer Clássico', full: true },
        { key: 'section_id', label: 'Secção do menu', type: 'select', blank: '— Sem secção —', options: d.sections.map(function (s) { return [s.id, s.name]; }).concat([['__new', '＋ Nova secção…']]) },
        { key: 'new_section', label: 'Nome da nova secção', type: 'text', max: 60, placeholder: 'Ex.: Combos', hidden: true, skip: true },
        { key: 'category_id', label: 'Categoria do produto', type: 'select', blank: '— Usa a categoria da loja —', options: (d.cats || []).map(function (c) { return [c.id, c.name]; }),
          hint: 'É nesta categoria que o cliente encontra o produto. Para produtos da MOVA, escolhe sempre uma categoria.' },
        { key: 'description', label: 'Descrição', type: 'textarea', max: 400, full: true },
        { key: 'price', label: 'Preço (Kz)', type: 'money', required: true, placeholder: '5000', group: 'Preço', hint: 'Se mudares o preço aqui, ele fica fixo e a margem geral deixa de o mexer. Para pôr uma percentagem em todos os preços, usa «Preços e margem».' },
        { key: 'old_price', label: 'Preço antigo (Kz)', type: 'money', hint: 'Opcional. Se preencheres, aparece riscado (tem de ser maior que o preço).' },
        { key: 'tone', label: 'Cor do cartão', type: 'select', options: TONES, group: 'Aparência' },
        { key: 'glyph', label: 'Ícone', type: 'select', options: GLYPHS },
        { key: 'image_path', label: 'Imagem do produto', type: 'image', maxSide: 1000, tone: 'grill' },
        { key: 'sort_order', label: 'Ordem no menu', type: 'whole', hint: 'Números menores aparecem primeiro.', group: 'Estado' },
        { key: 'is_available', label: 'Disponível para encomendar', type: 'check' },
        { key: 'is_popular', label: 'Mostrar nos «mais pedidos» do Início', type: 'check' },
        { key: 'is_featured', label: 'Mostrar em destaque', type: 'check' }
      ];
    },
    afterRender: function (form, data) {
      var storeSel = form.querySelector('#f-store_id'), secSel = form.querySelector('#f-section_id'), newWrap = form.querySelector('[data-fld="new_section"]');
      if (A.aiAttach) {
        A.aiAttach(form.querySelector('[data-fld="description"]'), {
          task: 'product', briefLabel: 'Ingredientes ou pontos a destacar (opcional)', briefPlaceholder: 'Ex.: carne de vaca, queijo, pão fresco',
          collect: function () {
            var name = form.querySelector('#f-name').value.trim();
            if (!name) { return { error: 'Escreve primeiro o nome do produto.', focus: form.querySelector('#f-name') }; }
            return { name: name, store: A.aiSelectedText(storeSel), section: A.aiSelectedText(secSel) };
          },
          apply: function (o) { A.aiSetValue(form.querySelector('#f-description'), o.description); }
        });
      }
      function syncNew() { newWrap.hidden = secSel.value !== '__new'; if (!newWrap.hidden) { form.querySelector('#f-new_section').focus(); } }
      secSel.onchange = syncNew;
      storeSel.onchange = function () {
        var sid = storeSel.value;
        secSel.disabled = true;
        (sid ? api('GET', '/rest/v1/menu_sections?select=id,name&store_id=eq.' + encodeURIComponent(sid) + '&order=sort_order.asc,name.asc') : Promise.resolve({ ok: true, data: [] })).then(function (r) {
          if (!document.body.contains(form)) { return; }
          var list = (r.ok && r.data) || [];
          secSel.innerHTML = optionsHtml({ blank: '— Sem secção —', options: list.map(function (s) { return [s.id, s.name]; }).concat([['__new', '＋ Nova secção…']]) }, '');
          secSel.disabled = false; newWrap.hidden = true;
        });
      };
    },
    validate: function (v) {
      if (v.section_id === '__new' && !v.new_section) { return { error: 'Escreve o nome da nova secção.', field: 'new_section' }; }
      if (v.old_price != null && v.price != null && v.old_price <= v.price) { return { error: 'O preço antigo tem de ser maior que o preço atual.', field: 'old_price' }; }
      return null;
    },
    beforeSave: function (v) {
      if (v.section_id !== '__new') { return v; }
      return api('POST', '/rest/v1/menu_sections', { body: { store_id: v.store_id, name: v.new_section }, prefer: 'return=representation' }).then(function (r) {
        if (!r.ok || !r.data || !r.data.length) { throw new Error(r.error || 'Não foi possível criar a secção.'); }
        v.section_id = r.data[0].id;
        return v;
      });
    },
    payload: function (p) { if (p.sort_order == null) { p.sort_order = 0; } if (!p.category_id) { p.category_id = null; } return p; },
    afterSave: function (row) { PS.store = row.store_id; }
  }));

  /* ---------------------------------------------------------------- Entregadores */
  A.register('entregadores', makeModule({
    route: 'entregadores', removable: true, table: 'couriers', imageFolder: 'couriers', title: 'Entregadores', sub: 'Quem faz as entregas da MOVA.', singular: 'entregador', formSub: 'Os campos com * são obrigatórios.',
    newLabel: 'Cadastrar entregador', createdMsg: 'Entregador cadastrado.',
    listPath: function () { return '/rest/v1/couriers?select=*&order=created_at.desc&limit=500'; },
    search: function (c) { return c.full_name + ' ' + (c.phone || '') + ' ' + (c.vehicle || ''); },
    toggle: { key: 'is_active', on: 'Desativar', off: 'Ativar' },
    empty: { icon: 'bike', title: 'Ainda não há entregadores', text: 'Cadastra o primeiro entregador. Depois podes atribuí-lo às encomendas.' },
    renderItem: function (c) {
      var initials = c.full_name.split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0); }).join('').toUpperCase();
      var meta = [c.vehicle ? esc(c.vehicle) : '', c.phone ? '<a href="' + telHref(c.phone) + '">' + esc(c.phone) + '</a>' : ''].filter(Boolean).join(' · ') || 'Sem contacto';
      var photo = A.publicUrl(c.avatar_path);
      return { thumb: photo ? '<span class="thumb"><img src="' + esc(photo) + '" alt="" loading="lazy" decoding="async"></span>' : '<span class="thumb thumb-ini" aria-hidden="true">' + esc(initials) + '</span>', title: c.full_name, meta: meta, tags: tag(c.is_active ? 'Ativo' : 'Inativo', c.is_active ? 'ok' : 'off') };
    },
    prepare: function () { return Promise.resolve({}); },
    defaults: function () { return { vehicle: 'Mota', is_active: true }; },
    fields: function () {
      return [
        { key: 'full_name', label: 'Nome completo', type: 'text', required: true, max: 80, full: true },
        { key: 'phone', label: 'Telemóvel', type: 'tel', required: true, max: 30, placeholder: '923 000 000' },
        { key: 'vehicle', label: 'Veículo', type: 'select', options: VEHICLES },
        { key: 'avatar_path', label: 'Foto de perfil (aparece ao cliente junto ao nome)', type: 'image', maxSide: 400, tone: 'night' },
        { key: 'is_active', label: 'Entregador ativo (pode receber encomendas)', type: 'check' },
        { key: 'shown_deliveries', label: 'Entregas feitas (número mostrado)', type: 'whole', placeholder: 'Deixa vazio para usar o real', group: 'Números mostrados aos clientes', full: true,
          hint: 'O número real de entregas e as estrelas dos clientes aparecem sozinhos. Só preenche se o entregador já trabalhava antes da MOVA, com números verdadeiros. Vazio = usa o real.' },
        { key: 'shown_rating', label: 'Estrelas (nota média de 1 a 5)', type: 'rating', placeholder: 'Ex.: 4,9' },
        { key: 'shown_reviews', label: 'Número de avaliações', type: 'whole', placeholder: 'Ex.: 40' }
      ];
    }
  }));

  /* ---------------------------------------------------------------- Encomendas */
  var ORDER_ST = { pending: ['pend', 'Pendente'], preparing: ['prep', 'Em preparação'], on_the_way: ['way', 'A caminho'], delivered: ['done', 'Entregue'], cancelled: ['cancel', 'Cancelada'] };
  var NEXT = { pending: { to: 'preparing', label: 'Confirmar e preparar' }, preparing: { to: 'on_the_way', label: 'Saiu para entrega' }, on_the_way: { to: 'delivered', label: 'Marcar como entregue' } };
  var FILTERS = [['', 'Todas'], ['pending', 'Pendentes'], ['preparing', 'Em preparação'], ['on_the_way', 'A caminho'], ['delivered', 'Entregues'], ['cancelled', 'Canceladas']];
  var PAY_STATUS = { pending: 'Pagamento pendente', confirmed: 'Pagamento confirmado', rejected: 'Pagamento recusado' };
  var PAY_CHIP = { pending: ['pend', 'Pendente'], confirmed: ['done', 'Confirmado'], rejected: ['cancel', 'Recusado'] };
  var PAY_METHOD = { cash: 'Dinheiro na entrega', transfer: 'Transferência bancária', bank_transfer: 'Transferência bancária', multicaixa: 'Multicaixa Express', express: 'Multicaixa Express' };
  var OF = { status: '' };

  function orderChip(st) { var s = ORDER_ST[st] || ORDER_ST.pending; return '<span class="chip st-' + s[0] + '">' + s[1] + '</span>'; }
  function payChip(st) { var s = PAY_CHIP[st] || PAY_CHIP.pending; return '<span class="chip st-' + s[0] + '">' + s[1] + '</span>'; }
  function one(x) { return Array.isArray(x) ? x[0] : x; }
  function mapUrl(lat, lng) { return 'https://www.google.com/maps?q=' + encodeURIComponent(lat + ',' + lng); }
  /* Há comprovativo à espera de decisão? */
  function needsReview(payments) {
    return (payments || []).some(function (p) { return p.status === 'pending' && !!p.proof_path; });
  }

  function ordersList(el) {
    el.innerHTML = head('Encomendas', 'Pedidos feitos pelos clientes. Abre uma encomenda para ver os detalhes e mudar o estado.') + loadingHtml();
    api('GET', '/rest/v1/orders?select=id,code,status,total,created_at,customers(full_name,email,phone),stores(name),couriers(full_name),payments(status,proof_path)&order=created_at.desc&limit=200' + (OF.status ? '&status=eq.' + OF.status : '')).then(function (r) {
      if (!alive(el)) { return; }
      if (!r.ok) { showError(el, r.error || 'Não foi possível carregar as encomendas.', function () { ordersList(el); }); return; }
      var items = r.data || [];
      var chips = FILTERS.map(function (f) {
        return '<button class="fchip" type="button" data-f="' + f[0] + '" aria-pressed="' + (OF.status === f[0] ? 'true' : 'false') + '">' + f[1] + '</button>';
      }).join('');
      var body;
      if (!items.length) {
        body = emptyCard('inbox', OF.status ? 'Nenhuma encomenda neste estado' : 'Ainda não há encomendas', OF.status ? 'Escolhe outro filtro para ver as restantes.' : 'Quando os clientes fizerem pedidos, aparecem aqui por ordem de chegada.');
      } else {
        body = '<ul class="lst">' + items.map(function (o) {
          var c = o.customers || {}, who = c.full_name || c.phone || c.email || 'Cliente';
          return '<li><a class="li li-link li-order" href="#encomendas/' + esc(o.id) + '"><div class="li-body"><div class="li-title">' + esc(o.code) + ' · ' + esc((o.stores && o.stores.name) || 'Loja') + '</div>' +
            '<div class="li-meta">' + esc(who) + ' · ' + esc(fmtDate(o.created_at)) + (o.couriers ? ' · Entregador: ' + esc(o.couriers.full_name) : '') + '</div>' +
            (needsReview(o.payments) ? '<div class="li-tags">' + tag('Comprovativo por rever', 'brand') + '</div>' : '') + '</div>' +
            '<div class="li-side"><strong class="num">' + kz(o.total) + '</strong>' + orderChip(o.status) + '</div></a></li>';
        }).join('') + '</ul>';
      }
      el.innerHTML = head('Encomendas', 'Pedidos feitos pelos clientes. Abre uma encomenda para ver os detalhes e mudar o estado.') + '<div class="fchips" role="group" aria-label="Filtrar por estado">' + chips + '</div>' + body;
      el.querySelector('.fchips').onclick = function (e) {
        var b = e.target.closest ? e.target.closest('[data-f]') : null;
        if (!b) { return; }
        OF.status = b.getAttribute('data-f'); ordersList(el);
      };
    });
  }

  function orderDetail(el, id) {
    if (!isId(id)) { el.innerHTML = backLink('#encomendas', 'Voltar às encomendas') + emptyCard('info', 'Encomenda não encontrada', 'O endereço não corresponde a nenhuma encomenda.'); return; }
    el.innerHTML = loadingHtml();
    Promise.all([
      api('GET', '/rest/v1/orders?select=*,customers(full_name,email,phone,address),stores(name,phone),couriers(full_name,phone),order_items(*),payments(*,payment_methods(kind,requires_proof))&id=eq.' + encodeURIComponent(id)),
      api('GET', '/rest/v1/couriers?select=id,full_name,is_active&order=full_name.asc&limit=300')
    ]).then(function (res) {
      if (!alive(el)) { return; }
      var r = res[0], cr = res[1];
      if (!r.ok) { showError(el, r.error || 'Não foi possível carregar a encomenda.', function () { orderDetail(el, id); }); return; }
      var o = r.data && r.data[0];
      if (!o) { el.innerHTML = backLink('#encomendas', 'Voltar às encomendas') + emptyCard('info', 'Encomenda não encontrada', 'Esta encomenda não existe ou não tens acesso a ela.'); return; }
      /* Uma compra pode ter várias encomendas (uma por loja): o pagamento é decidido para todas. */
      var sibP = o.checkout_id ? api('GET', '/rest/v1/orders?select=id,code,total&checkout_id=eq.' + encodeURIComponent(o.checkout_id) + '&order=code.asc') : Promise.resolve({ ok: true, data: [] });
      return sibP.then(function (sr) {
        if (!alive(el)) { return; }
        drawOrder(el, o, (cr.ok && cr.data) || [], (sr.ok && sr.data && sr.data.length) ? sr.data : [{ id: o.id, code: o.code, total: o.total }]);
      });
    });
  }

  function drawOrder(el, o, couriers, sibs) {
    var c = o.customers || {}, pay = one(o.payments), pm = pay && one(pay.payment_methods), items = o.order_items || [], next = NEXT[o.status], closed = !next;
    var copts = '<option value="">— Sem entregador —</option>' + couriers.filter(function (x) { return x.is_active || x.id === o.courier_id; }).map(function (x) {
      return '<option value="' + esc(x.id) + '"' + (x.id === o.courier_id ? ' selected' : '') + '>' + esc(x.full_name) + (x.is_active ? '' : ' (inativo)') + '</option>';
    }).join('');
    var lines = items.length ? '<ul class="items">' + items.map(function (it) {
      return '<li><div><div class="it-name">' + esc(it.quantity) + '× ' + esc(it.product_name) + '</div>' +
        (it.options_summary ? '<div class="it-note">' + esc(it.options_summary) + '</div>' : '') + (it.note ? '<div class="it-note">Nota: ' + esc(it.note) + '</div>' : '') + '</div>' +
        '<div class="num it-val">' + kz(Number(it.unit_price) * Number(it.quantity)) + '</div></li>';
    }).join('') + '</ul>' : '<p class="muted">Esta encomenda não tem artigos registados.</p>';

    /* Pagamento: dados, comprovativo e decisão da MOVA. */
    var cashLike = !!((pm && pm.kind === 'cash') || (pay && (pay.method === 'cash' || /entrega/i.test(pay.method || ''))));
    var canReview = !!pay && pay.status !== 'confirmed' && o.status !== 'cancelled';
    var sibTotal = sibs.reduce(function (n, x) { return n + Number(x.total || 0); }, 0);
    var sibNote = sibs.length > 1 ? '<p class="fhint">Esta compra tem ' + sibs.length + ' encomendas (' + esc(sibs.map(function (x) { return x.code; }).join(', ')) + '), no total de ' + kz(sibTotal) + '. A decisão sobre o pagamento aplica-se a todas.</p>' : '';
    var payHtml;
    if (!pay) {
      payHtml = '<p class="muted">Sem pagamento registado.</p>';
    } else {
      payHtml = '<div class="kv"><span>Método</span><strong>' + esc(PAY_METHOD[pay.method] || pay.method || '—') + '</strong></div>' +
        '<div class="kv"><span>Valor</span><strong class="num">' + kz(pay.amount) + '</strong></div>' +
        '<div class="kv"><span>Estado</span><strong>' + payChip(pay.status) + '</strong></div>' +
        (pay.status === 'confirmed' && pay.confirmed_at ? '<div class="kv"><span>Confirmado em</span><strong>' + esc(fmtDate(pay.confirmed_at)) + '</strong></div>' : '') +
        (pay.status === 'rejected' && pay.review_note ? '<div class="kv"><span>Motivo da recusa</span><strong>' + esc(pay.review_note) + '</strong></div>' : '') +
        (pay.provider === 'kambatime' ? '<div class="kv"><span>Pagamento online</span><strong>Kambatime · ' + (pay.provider_kind === 'reference' ? 'Referência' : 'Express') + ' · ' + esc({ paid: 'pago', pending: 'à espera do cliente', expired: 'expirou', failed: 'falhou', cancelled: 'cancelado' }[pay.provider_status] || (pay.provider_status ? pay.provider_status : 'cobrança ainda não criada')) + '</strong></div>' +
          (pay.gw_reference ? '<div class="kv"><span>Entidade / Referência</span><strong>' + esc((pay.gw_entity || '') + ' / ' + pay.gw_reference) + '</strong></div>' : '') : '') +
        (pay.proof_path ? '<div class="kv"><span>Comprovativo</span><strong><button class="mini" type="button" id="p-view">Ver comprovativo</button></strong></div><div id="p-proof" class="proof" aria-live="polite"></div>'
          : (cashLike ? '<p class="fhint">Pagamento em dinheiro: confirma quando o entregador receber o valor.</p>' : (pay.provider === 'kambatime' ? '' : '<div class="kv"><span>Comprovativo</span><strong>Ainda não enviado</strong></div>'))) +
        sibNote;
      if (canReview) {
        payHtml += '<div class="gate-error form-error" id="p-error" role="alert" hidden></div>' +
          (pay.provider === 'kambatime' ? '<p class="fhint">Pagamento online: fica confirmado sozinho quando a Kambatime avisar. Só confirmes à mão se já viste o dinheiro na tua conta da Kambatime.</p>' : (!pay.proof_path && !cashLike ? '<p class="fhint">O cliente ainda não enviou o comprovativo. Só confirmes se já recebeste o dinheiro.</p>' : '')) +
          '<div class="o-actions" id="p-actions"><button class="btn btn-sm" type="button" id="p-ok">Confirmar pagamento</button><button class="btn btn-sm btn-danger" type="button" id="p-no">Recusar</button></div>' +
          '<div class="o-confirm" id="p-reject" hidden><label class="gate-label" for="p-note">Motivo da recusa (o cliente vê esta mensagem)</label>' +
          '<textarea class="gate-input ta" id="p-note" rows="2" maxlength="200" placeholder="Ex.: O valor não confere com o total"></textarea>' +
          '<div class="o-actions"><button class="btn btn-sm btn-danger" type="button" id="p-no-yes">Recusar pagamento</button><button class="btn btn-sm btn-ghost" type="button" id="p-no-cancel">Voltar</button></div></div>';
      }
    }

    var actions = closed ? '<p class="muted">Esta encomenda está ' + (o.status === 'delivered' ? 'entregue' : 'cancelada') + ' e já não pode mudar de estado.</p>' :
      '<div class="gate-error form-error" id="o-error" role="alert" hidden></div>' +
      '<label class="gate-label" for="o-courier">Entregador</label><select class="gate-input" id="o-courier">' + copts + '</select>' +
      '<div class="o-actions"><button class="btn btn-sm" type="button" id="o-next">' + esc(next.label) + '</button>' +
      '<button class="btn btn-sm btn-ghost" type="button" id="o-courier-save">Guardar entregador</button>' +
      '<button class="btn btn-sm btn-danger" type="button" id="o-cancel">Cancelar encomenda</button></div>' +
      '<div class="o-confirm" id="o-confirm" hidden><p>Cancelar esta encomenda? O cliente deixa de poder acompanhá-la como ativa. Os dados ficam guardados.</p>' +
      '<div class="o-actions"><button class="btn btn-sm btn-danger" type="button" id="o-cancel-yes">Sim, cancelar</button><button class="btn btn-sm btn-ghost" type="button" id="o-cancel-no">Não</button></div></div>';

    var who = o.contact_name || c.full_name || '—', phone = o.contact_phone || c.phone;
    var recvHtml = o.received_answer === 'yes' ? '<div class="banner-ok" role="status">' + ic('check', 20) + '<span><strong>O cliente confirmou que recebeu a encomenda.</strong>' + (o.received_at ? ' ' + esc(fmtDate(o.received_at)) : '') + '</span></div>' :
      (o.received_answer === 'no' ? '<div class="banner-warn" role="alert">' + ic('alert', 20) + '<span><strong>O cliente diz que NÃO recebeu esta encomenda.</strong> ' + (o.received_at ? esc(fmtDate(o.received_at)) + '. ' : '') + (phone ? 'Liga-lhe: <a href="' + telHref(phone) + '">' + esc(phone) + '</a>.' : '') + '</span></div>' : '');
    var hasGeo = o.delivery_lat != null && o.delivery_lng != null;
    el.innerHTML = backLink('#encomendas', 'Voltar às encomendas') + recvHtml +
      '<section class="card" aria-labelledby="h-o"><div class="card-head"><div><h2 class="card-title" id="h-o">Encomenda ' + esc(o.code) + '</h2><p class="card-sub">' + esc(fmtDate(o.created_at)) + '</p></div>' + orderChip(o.status) + '</div>' +
      '<div class="dgrid"><div><h3 class="sec">Cliente e entrega</h3><div class="kv"><span>Nome</span><strong>' + esc(who) + '</strong></div>' +
      (c.email ? '<div class="kv"><span>Gmail (conta antiga)</span><strong>' + esc(c.email) + '</strong></div>' : '') +
      '<div class="kv"><span>Telemóvel</span><strong>' + (phone ? '<a href="' + telHref(phone) + '">' + esc(phone) + '</a>' : '—') + '</strong></div>' +
      '<div class="kv"><span>Entregar em</span><strong>' + esc(o.delivery_address || c.address || '—') + '</strong></div>' +
      (o.delivery_reference ? '<div class="kv"><span>Referência</span><strong>' + esc(o.delivery_reference) + '</strong></div>' : '') +
      (hasGeo ? '<div class="kv"><span>Ponto no mapa</span><strong><a href="' + esc(mapUrl(o.delivery_lat, o.delivery_lng)) + '" target="_blank" rel="noopener noreferrer">Abrir no mapa</a>' + (o.delivery_accuracy_m ? ' <span class="muted">(± ' + esc(o.delivery_accuracy_m) + ' m)</span>' : '') + '</strong></div>' : '') +
      (o.notes ? '<div class="kv"><span>Notas</span><strong>' + esc(o.notes) + '</strong></div>' : '') + '</div>' +
      '<div><h3 class="sec">Loja</h3><div class="kv"><span>Nome</span><strong>' + esc((o.stores && o.stores.name) || '—') + '</strong></div>' +
      '<div class="kv"><span>Telefone</span><strong>' + ((o.stores && o.stores.phone) ? '<a href="' + telHref(o.stores.phone) + '">' + esc(o.stores.phone) + '</a>' : '—') + '</strong></div>' +
      '<h3 class="sec">Pagamento</h3>' + payHtml + '</div></div></section>' +
      '<section class="card" aria-labelledby="h-it"><div class="card-head"><h2 class="card-title" id="h-it">Artigos</h2></div>' + lines +
      '<div class="totals"><div class="kv"><span>Subtotal</span><strong class="num">' + kz(o.subtotal) + '</strong></div><div class="kv"><span>Entrega</span><strong class="num">' + kz(o.delivery_fee) + '</strong></div>' +
      (Number(o.discount) > 0 ? '<div class="kv kv-disc"><span>Desconto' + (o.coupon_code ? ' (' + esc(o.coupon_code) + ')' : '') + '</span><strong class="num">−' + kz(o.discount) + '</strong></div>' : '') +
      '<div class="kv kv-total"><span>Total</span><strong class="num">' + kz(o.total) + '</strong></div></div></section>' +
      '<section class="card" aria-labelledby="h-st"><div class="card-head"><h2 class="card-title" id="h-st">Estado e entrega</h2></div>' + actions + '</section>';

    bindPayment(el, o, pay);
    if (closed) { return; }
    var errBox = el.querySelector('#o-error'), btns = all(el, '.o-actions button');
    function busy(on) { btns.forEach(function (b) { b.disabled = on; }); }
    function fail(msg) { busy(false); errBox.textContent = msg; errBox.hidden = false; errBox.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    function patch(body, okMsg) {
      busy(true); errBox.hidden = true;
      api('PATCH', '/rest/v1/orders?id=eq.' + encodeURIComponent(o.id), { body: body, prefer: 'return=representation' }).then(function (r) {
        if (!alive(el)) { return; }
        if (!r.ok || !r.data || !r.data.length) { fail(r.error || 'Não foi possível alterar a encomenda (sem permissão ou já não existe).'); return; }
        toast(okMsg); A.refreshBell(); orderDetail(el, o.id);
      });
    }
    function courierValue() { return el.querySelector('#o-courier').value || null; }
    el.querySelector('#o-courier-save').onclick = function () { patch({ courier_id: courierValue() }, 'Entregador guardado.'); };
    el.querySelector('#o-next').onclick = function () {
      if (next.to === 'on_the_way' && !courierValue()) { fail('Escolhe o entregador antes de enviar a encomenda.'); el.querySelector('#o-courier').focus({ preventScroll: true }); return; }
      patch({ status: next.to, courier_id: courierValue() }, 'Estado atualizado: ' + ORDER_ST[next.to][1] + '.');
    };
    el.querySelector('#o-cancel').onclick = function () { el.querySelector('#o-confirm').hidden = false; this.hidden = true; el.querySelector('#o-cancel-no').focus(); };
    el.querySelector('#o-cancel-no').onclick = function () { el.querySelector('#o-confirm').hidden = true; el.querySelector('#o-cancel').hidden = false; el.querySelector('#o-cancel').focus(); };
    el.querySelector('#o-cancel-yes').onclick = function () { patch({ status: 'cancelled' }, 'Encomenda cancelada.'); };
  }

  /* Comprovativo (ficheiro privado, endereço assinado de 5 minutos) e decisão sobre o pagamento. */
  function bindPayment(el, o, pay) {
    if (!pay) { return; }
    var view = el.querySelector('#p-view');
    if (view) {
      view.onclick = function () {
        var box = el.querySelector('#p-proof');
        view.disabled = true; view.textContent = 'A abrir…';
        A.signedUrl('payment-proofs', pay.proof_path).then(function (r) {
          if (!alive(el)) { return; }
          view.disabled = false; view.textContent = 'Ver comprovativo';
          if (!r.ok) { box.innerHTML = '<p class="mod-err">' + esc(r.error) + '</p>'; return; }
          if (/\.pdf$/i.test(pay.proof_path)) {
            box.innerHTML = '<a class="btn btn-sm" href="' + esc(r.url) + '" target="_blank" rel="noopener noreferrer">Abrir o PDF</a>';
          } else {
            box.innerHTML = '<a href="' + esc(r.url) + '" target="_blank" rel="noopener noreferrer" aria-label="Abrir o comprovativo em tamanho real"><img class="proof-img" src="' + esc(r.url) + '" alt="Comprovativo de pagamento enviado pelo cliente"></a>';
          }
        });
      };
    }
    var ok = el.querySelector('#p-ok');
    if (!ok) { return; }
    var errBox = el.querySelector('#p-error'), btns = all(el, '#p-actions button, #p-reject button');
    function busy(on) { btns.forEach(function (b) { b.disabled = on; }); }
    function fail(msg, focus) { busy(false); errBox.textContent = msg; errBox.hidden = false; if (focus) { focus.focus({ preventScroll: true }); } else { errBox.scrollIntoView({ block: 'center', behavior: 'smooth' }); } }
    function review(decision, note) {
      busy(true); errBox.hidden = true;
      api('POST', '/rest/v1/rpc/review_payment', { body: { p_order: o.id, p_decision: decision, p_note: note || null } }).then(function (r) {
        if (!alive(el)) { return; }
        if (!r.ok) { fail(r.error || 'Não foi possível guardar a decisão.'); return; }
        toast(decision === 'confirmed' ? 'Pagamento confirmado. O cliente foi avisado.' : 'Pagamento recusado. O cliente foi avisado.');
        A.refreshBell();
        orderDetail(el, o.id);
      });
    }
    ok.onclick = function () { review('confirmed', null); };
    el.querySelector('#p-no').onclick = function () { el.querySelector('#p-reject').hidden = false; el.querySelector('#p-actions').hidden = true; el.querySelector('#p-note').focus(); };
    el.querySelector('#p-no-cancel').onclick = function () { el.querySelector('#p-reject').hidden = true; el.querySelector('#p-actions').hidden = false; el.querySelector('#p-no').focus(); };
    el.querySelector('#p-no-yes').onclick = function () {
      var note = el.querySelector('#p-note').value.trim();
      if (!note) { fail('Escreve o motivo da recusa para o cliente saber o que corrigir.', el.querySelector('#p-note')); return; }
      review('rejected', note);
    };
  }

  A.register('encomendas', { mount: function (el, sub) { if (sub) { orderDetail(el, sub); } else { ordersList(el); } } });

  /* ---------------------------------------------------------------- Pagamentos (o que falta rever, confirmar ou recusar) */
  var PF = { f: 'review' };
  var PAY_FILTERS = [['review', 'Por rever', '&status=eq.pending&proof_path=not.is.null'], ['waiting', 'Sem comprovativo', '&status=eq.pending&proof_path=is.null'],
    ['confirmed', 'Confirmados', '&status=eq.confirmed'], ['rejected', 'Recusados', '&status=eq.rejected'], ['all', 'Todos', '']];
  function paymentsList(el) {
    var cur = PAY_FILTERS.filter(function (f) { return f[0] === PF.f; })[0] || PAY_FILTERS[0];
    el.innerHTML = head('Pagamentos', 'Comprovativos enviados pelos clientes. Abre uma linha para ver o comprovativo e confirmar ou recusar.') + loadingHtml();
    api('GET', '/rest/v1/payments?select=id,amount,status,proof_path,method,created_at,orders(id,code,customers(full_name),stores(name))&order=created_at.desc&limit=200' + cur[2]).then(function (r) {
      if (!alive(el)) { return; }
      if (!r.ok) { showError(el, r.error || 'Não foi possível carregar os pagamentos.', function () { paymentsList(el); }); return; }
      var items = r.data || [];
      var chips = PAY_FILTERS.map(function (f) { return '<button class="fchip" type="button" data-f="' + f[0] + '" aria-pressed="' + (PF.f === f[0] ? 'true' : 'false') + '">' + f[1] + '</button>'; }).join('');
      var body;
      if (!items.length) {
        body = emptyCard('wallet', 'Nada nesta lista', PF.f === 'review' ? 'Quando um cliente enviar um comprovativo, aparece aqui para confirmares.' : 'Escolhe outro filtro para ver os restantes pagamentos.');
      } else {
        body = '<ul class="lst">' + items.map(function (p) {
          var od = one(p.orders) || {}, c = od.customers || {};
          return '<li><a class="li li-link li-order" href="#encomendas/' + esc(od.id || '') + '"><div class="li-body"><div class="li-title">' + esc(od.code || '—') + ' · ' + esc((od.stores && od.stores.name) || 'Loja') + '</div>' +
            '<div class="li-meta">' + esc(c.full_name || 'Cliente') + ' · ' + esc(PAY_METHOD[p.method] || p.method || '—') + ' · ' + esc(fmtDate(p.created_at)) + '</div></div>' +
            '<div class="li-side"><strong class="num">' + kz(p.amount) + '</strong>' + payChip(p.status) + '</div></a></li>';
        }).join('') + '</ul><p class="mod-count" role="status">' + items.length + (items.length === 1 ? ' pagamento' : ' pagamentos') + '</p>';
      }
      el.innerHTML = head('Pagamentos', 'Comprovativos enviados pelos clientes. Abre uma linha para ver o comprovativo e confirmar ou recusar.') + '<div class="fchips" role="group" aria-label="Filtrar pagamentos">' + chips + '</div>' + body;
      el.querySelector('.fchips').onclick = function (e) {
        var b = e.target.closest ? e.target.closest('[data-f]') : null;
        if (!b) { return; }
        PF.f = b.getAttribute('data-f'); paymentsList(el);
      };
    });
  }
  A.register('pagamentos', { mount: function (el) { paymentsList(el); } });

  /* ---------------------------------------------------------------- Página inicial (banners publicitários e secções) */
  var HOME_INFO = {
    banners: ['Banners publicitários', 'Cartões grandes no topo do ecrã principal. Ficam sempre no topo; gere-os na lista abaixo.'],
    categories: ['Categorias', 'Todas as categorias ativas (gere em Categorias).'],
    popular: ['Restaurantes populares', 'Lojas marcadas como «popular» (em Lojas).'],
    mova: ['Produtos da MOVA', 'Produtos que a própria MOVA vende, sem loja parceira (em Produtos e menus, escolhe a loja «MOVA»).'],
    ordered: ['Mais pedidos', 'Produtos marcados como «popular» (em Produtos e menus).'],
    featured: ['Produtos em destaque', 'Produtos marcados como «destaque» (em Produtos e menus).'],
    promos: ['Promoções especiais', 'Produtos com preço antigo preenchido (desconto).'],
    recommended: ['Lojas recomendadas', 'Lojas marcadas como «recomendada» (em Lojas).']
  };
  function bannerState(b) {
    var now = Date.now();
    if (!b.is_active) { return ['off', 'Inativo']; }
    if (b.starts_at && new Date(b.starts_at).getTime() > now) { return ['brand', 'Agendado']; }
    if (b.ends_at && new Date(b.ends_at).getTime() <= now) { return ['off', 'Terminado']; }
    return ['ok', 'No ar'];
  }
  function bannerTarget(b) {
    if (b.store) { return 'Abre a loja ' + b.store.name; }
    if (b.product) { return 'Abre o produto ' + b.product.name; }
    if (b.category) { return 'Abre a categoria ' + b.category.name; }
    if (b.target_url) { return 'Abre ' + b.target_url; }
    return 'Sem destino (o botão não aparece)';
  }
  function localDay(iso, minusMs) {
    if (!iso) { return ''; }
    var d = new Date(new Date(iso).getTime() - (minusMs || 0));
    return isNaN(d.getTime()) ? '' : d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
  }
  function dayStart(s) { var p = s.split('-'); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 0, 0, 0).toISOString(); }
  function dayAfter(s) { var p = s.split('-'); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + 1, 0, 0, 0).toISOString(); }

  /* Formulário do banner (reutiliza o motor das listas): #pagina-inicial/novo e #pagina-inicial/<id> */
  var bannerForm = makeModule({
    route: 'pagina-inicial', table: 'promotions', title: 'Página inicial', singular: 'banner', backLabel: 'Voltar à página inicial', newLabel: 'Adicionar banner', createdMsg: 'Banner adicionado.',
    formSub: 'Os campos com * são obrigatórios.', imageFolder: 'banners',
    toggle: { key: 'is_active', on: 'Desativar', off: 'Ativar' },
    prepare: function (item) {
      return Promise.all([
        api('GET', '/rest/v1/stores?select=id,name&order=name.asc&limit=500'),
        api('GET', '/rest/v1/products?select=id,name,stores(name)&order=name.asc&limit=1000'),
        api('GET', '/rest/v1/categories?select=id,name&order=sort_order.asc,name.asc&limit=200'),
        api('GET', '/rest/v1/promotions?select=sort_order&order=sort_order.desc&limit=1')
      ]).then(function (r) {
        if (item) {
          item.target_kind = item.target_store_id ? 'store' : (item.target_product_id ? 'product' : (item.target_category_id ? 'category' : (item.target_url ? 'url' : '')));
          item.starts_day = localDay(item.starts_at); item.ends_day = localDay(item.ends_at, 1);
        }
        return { stores: (r[0].ok && r[0].data) || [], products: (r[1].ok && r[1].data) || [], cats: (r[2].ok && r[2].data) || [], next: ((r[3].ok && r[3].data && r[3].data[0]) ? r[3].data[0].sort_order : 0) + 1 };
      });
    },
    defaults: function (d) { return { cta_label: 'Ver mais', tone: 'tech', glyph: 'bike', sort_order: d.next, is_active: true, target_kind: '', starts_day: '', ends_day: '' }; },
    fields: function (d) {
      return [
        { key: 'title', label: 'Título do banner', type: 'text', required: true, max: 60, placeholder: 'Ex.: Entrega super rápida!', full: true, group: 'Conteúdo' },
        { key: 'text', label: 'Texto (opcional)', type: 'textarea', max: 140, full: true },
        { key: 'cta_label', label: 'Texto do botão', type: 'text', max: 24, placeholder: 'Ver mais', hint: 'O botão só aparece se o banner tiver um destino.' },
        { key: 'advertiser', label: 'Anunciante (opcional)', type: 'text', max: 60, placeholder: 'Ex.: Farmácia Vida', hint: 'Se preencheres, o banner mostra «Publicidade · nome».' },
        { key: 'image_path', label: 'Imagem do banner', type: 'image', maxSide: 1400, tone: 'tech' },
        { key: 'tone', label: 'Cor (usada quando não há imagem)', type: 'select', options: TONES },
        { key: 'glyph', label: 'Ícone (usado quando não há imagem)', type: 'select', options: GLYPHS },
        { key: 'target_kind', label: 'Para onde leva o botão', type: 'select', skip: true, group: 'Destino',
          options: [['', 'Sem destino'], ['store', 'Uma loja'], ['product', 'Um produto'], ['category', 'Uma categoria'], ['url', 'Um site (endereço https)']] },
        { key: 'target_store_id', label: 'Loja', type: 'select', blank: '— Escolhe a loja —', options: d.stores.map(function (s) { return [s.id, s.name]; }), hidden: true },
        { key: 'target_product_id', label: 'Produto', type: 'select', blank: '— Escolhe o produto —', options: d.products.map(function (p) { return [p.id, p.name + ((p.stores && p.stores.name) ? ' · ' + p.stores.name : '')]; }), hidden: true },
        { key: 'target_category_id', label: 'Categoria', type: 'select', blank: '— Escolhe a categoria —', options: d.cats.map(function (c) { return [c.id, c.name]; }), hidden: true },
        { key: 'target_url', label: 'Endereço do site', type: 'text', max: 500, placeholder: 'https://…', hint: 'Tem de começar por https://. Abre noutro separador.', hidden: true },
        { key: 'starts_day', label: 'Começa em (opcional)', type: 'date', skip: true, group: 'Período e estado' },
        { key: 'ends_day', label: 'Termina em (opcional)', type: 'date', skip: true, hint: 'O banner sai do ar no fim deste dia.' },
        { key: 'sort_order', label: 'Ordem no carrossel', type: 'whole', hint: 'Números menores aparecem primeiro.' },
        { key: 'is_active', label: 'Banner ativo (visível para os clientes)', type: 'check' }
      ];
    },
    afterRender: function (form) {
      if (A.aiAttach) {
        A.aiAttach(form.querySelector('[data-fld="text"]'), {
          task: 'banner', needBrief: true, briefLabel: 'Sobre o quê é o banner?', briefPlaceholder: 'Ex.: entrega grátis este fim de semana nas compras acima de Kz 10.000',
          collect: function () { return { advertiser: form.querySelector('#f-advertiser').value.trim() }; },
          apply: function (o) {
            A.aiSetValue(form.querySelector('#f-title'), o.title);
            A.aiSetValue(form.querySelector('#f-text'), o.text);
            if (o.cta_label) { A.aiSetValue(form.querySelector('#f-cta_label'), o.cta_label); }
          }
        });
      }
      var kind = form.querySelector('#f-target_kind'), map = { store: 'target_store_id', product: 'target_product_id', category: 'target_category_id', url: 'target_url' };
      function sync() {
        Object.keys(map).forEach(function (k) {
          var w = form.querySelector('[data-fld="' + map[k] + '"]');
          if (w) { w.hidden = kind.value !== k; }
        });
      }
      kind.addEventListener('change', sync);
      sync();
    },
    validate: function (v) {
      var k = v.target_kind || '';
      if (k === 'store' && !v.target_store_id) { return { error: 'Escolhe a loja de destino.', field: 'target_store_id' }; }
      if (k === 'product' && !v.target_product_id) { return { error: 'Escolhe o produto de destino.', field: 'target_product_id' }; }
      if (k === 'category' && !v.target_category_id) { return { error: 'Escolhe a categoria de destino.', field: 'target_category_id' }; }
      if (k === 'url') {
        if (!v.target_url) { return { error: 'Escreve o endereço do site.', field: 'target_url' }; }
        if (!/^https:\/\/[^\s]{4,}$/i.test(v.target_url) || v.target_url.length > 500) { return { error: 'O endereço do site tem de começar por https:// e não pode ter espaços.', field: 'target_url' }; }
      }
      if (v.starts_day && v.ends_day && v.ends_day < v.starts_day) { return { error: 'A data de fim não pode ser antes da data de início.', field: 'ends_day' }; }
      return null;
    },
    payload: function (p, vv) {
      var k = vv.target_kind || '';
      p.target_store_id = k === 'store' ? vv.target_store_id : null;
      p.target_product_id = k === 'product' ? vv.target_product_id : null;
      p.target_category_id = k === 'category' ? vv.target_category_id : null;
      p.target_url = k === 'url' ? vv.target_url : null;
      p.starts_at = vv.starts_day ? dayStart(vv.starts_day) : null;
      p.ends_at = vv.ends_day ? dayAfter(vv.ends_day) : null;
      if (p.sort_order == null) { p.sort_order = 0; }
      p.cta_label = p.cta_label || 'Ver mais';
      return p;
    }
  });

  function homeView(el) {
    el.innerHTML = head('Página inicial', 'O que os clientes veem no ecrã principal da app: banners publicitários e secções.') + loadingHtml();
    Promise.all([
      api('GET', '/rest/v1/home_sections?select=key,title,is_visible,sort_order,rotate_seconds&order=sort_order.asc'),
      api('GET', '/rest/v1/promotions?select=*,store:stores!target_store_id(name),product:products!target_product_id(name),category:categories!target_category_id(name)&order=sort_order.asc,created_at.desc&limit=200')
    ]).then(function (res) {
      if (!alive(el)) { return; }
      if (!res[0].ok || !res[1].ok) { showError(el, res[0].error || res[1].error || 'Não foi possível carregar a página inicial.', function () { homeView(el); }); return; }
      drawHome(el, res[0].data || [], res[1].data || []);
    });
  }

  function drawHome(el, sections, banners) {
    var ban = sections.filter(function (s) { return s.key === 'banners'; })[0];
    var rest = sections.filter(function (s) { return s.key !== 'banners' && HOME_INFO[s.key]; });

    /* ---- Secções: título, visibilidade e ordem (guarda tudo de uma vez) */
    function sectionRow(s, i, n) {
      var info = HOME_INFO[s.key];
      return '<li class="hs-row" data-key="' + esc(s.key) + '"><div class="hs-main"><div class="hs-name">' + esc(info[0]) + '</div><p class="fhint">' + esc(info[1]) + ' Só aparece quando há conteúdo.</p>' +
        '<label class="gate-label" for="hs-t-' + esc(s.key) + '">Título na app</label>' +
        '<input class="gate-input" id="hs-t-' + esc(s.key) + '" type="text" maxlength="60" value="' + esc(s.title || '') + '" placeholder="' + esc(info[0]) + '"></div>' +
        '<div class="hs-ctl"><label class="chk"><input type="checkbox" data-vis' + (s.is_visible ? ' checked' : '') + '><span>Visível</span></label>' +
        '<div class="hs-move"><button class="mini" type="button" data-up aria-label="Subir ' + esc(info[0]) + '"' + (i === 0 ? ' disabled' : '') + '>▲</button>' +
        '<button class="mini" type="button" data-down aria-label="Descer ' + esc(info[0]) + '"' + (i === n - 1 ? ' disabled' : '') + '>▼</button></div></div></li>';
    }
    function bannerRow(b, i, n) {
      var st = bannerState(b);
      var meta = [b.advertiser ? 'Publicidade · ' + esc(b.advertiser) : '', esc(bannerTarget(b))].filter(Boolean).join(' · ');
      var per = (b.starts_at || b.ends_at) ? ' · ' + (b.starts_at ? 'de ' + esc(fmtDate(b.starts_at).split(',')[0]) : '') + (b.ends_at ? ' até ' + esc(fmtDate(new Date(new Date(b.ends_at).getTime() - 1).toISOString()).split(',')[0]) : '') : '';
      return '<li class="li" data-id="' + esc(b.id) + '"><div class="li-thumb">' + thumb(b.image_path, b.tone) + '</div><div class="li-body"><div class="li-title">' + esc(b.title) + '</div>' +
        '<div class="li-meta">' + meta + per + '</div><div class="li-tags">' + tag(st[1], st[0]) + '</div></div>' +
        '<div class="li-act"><button class="mini" type="button" data-bup aria-label="Subir ' + esc(b.title) + '"' + (i === 0 ? ' disabled' : '') + '>▲</button>' +
        '<button class="mini" type="button" data-bdown aria-label="Descer ' + esc(b.title) + '"' + (i === n - 1 ? ' disabled' : '') + '>▼</button>' +
        '<a class="mini" href="#pagina-inicial/' + esc(b.id) + '">' + ic('edit', 16) + 'Editar</a>' +
        '<button class="mini" type="button" data-btoggle aria-pressed="' + (b.is_active ? 'true' : 'false') + '">' + (b.is_active ? 'Desativar' : 'Ativar') + '</button>' +
        '<button class="mini mini-danger" type="button" data-bremove>' + ic('trash', 16) + 'Remover</button></div></li>';
    }
    function paintSections() {
      el.querySelector('#hs-list').innerHTML = rest.map(function (s, i) { return sectionRow(s, i, rest.length); }).join('');
    }
    function paintBanners() {
      var box = el.querySelector('#bn-list');
      box.innerHTML = banners.length ? banners.map(function (b, i) { return bannerRow(b, i, banners.length); }).join('') :
        '<li class="card mod-state">Ainda não há banners. Adiciona o primeiro para aparecer no topo da app.</li>';
    }

    el.innerHTML = head('Página inicial', 'O que os clientes veem no ecrã principal da app: banners publicitários e secções.', { href: '#pagina-inicial/novo', label: 'Adicionar banner' }) +
      '<p><a class="mini" href="/" target="_blank" rel="noopener">Ver a app (abre noutro separador)</a></p>' +
      '<section class="card" aria-labelledby="h-bn"><div class="card-head"><div><h2 class="card-title" id="h-bn">Banners publicitários</h2>' +
      '<p class="card-sub">Aparecem no topo, em carrossel. Cada banner pode abrir uma loja, um produto, uma categoria ou um site.</p>' +
      (ban ? '<div class="fld" style="margin-top:10px;max-width:280px"><label class="gate-label" for="bn-rot">Passar ao banner seguinte a cada</label><select class="gate-input" id="bn-rot">' +
        [[0, 'Não deslizar sozinho'], [3, '3 segundos'], [5, '5 segundos'], [6, '6 segundos'], [8, '8 segundos'], [10, '10 segundos'], [15, '15 segundos'], [20, '20 segundos'], [30, '30 segundos']].map(function (o) {
          return '<option value="' + o[0] + '"' + (Number(ban.rotate_seconds == null ? 6 : ban.rotate_seconds) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select></div>' : '') + '</div>' +
      (ban ? '<label class="chk"><input type="checkbox" id="bn-vis"' + (ban.is_visible ? ' checked' : '') + '><span>Mostrar banners</span></label>' : '') + '</div>' +
      '<ul class="lst" id="bn-list"></ul></section>' +
      '<section class="card" aria-labelledby="h-hs"><div class="card-head"><div><h2 class="card-title" id="h-hs">Secções do ecrã principal</h2>' +
      '<p class="card-sub">Escolhe o que aparece, com que título e em que ordem. As alterações só chegam à app depois de guardares.</p></div></div>' +
      '<div class="gate-error form-error" id="hs-error" role="alert" hidden></div><ul class="hs-list" id="hs-list"></ul>' +
      '<div class="form-actions"><button class="btn gate-btn-inline" type="button" id="hs-save">Guardar secções</button></div></section>';
    paintBanners(); paintSections();

    /* banners: ativar/desativar e reordenar (grava logo) */
    var bnList = el.querySelector('#bn-list');
    function renumber() {
      /* Guarda a ordem 1..n; só envia as linhas que mudaram. */
      var jobs = [];
      banners.forEach(function (b, i) { if (b.sort_order !== i + 1) { b.sort_order = i + 1; jobs.push(api('PATCH', '/rest/v1/promotions?id=eq.' + encodeURIComponent(b.id), { body: { sort_order: i + 1 }, prefer: 'return=representation' })); } });
      return Promise.all(jobs).then(function (rs) { return rs.every(function (r) { return r.ok && r.data && r.data.length; }); });
    }
    bnList.onclick = function (e) {
      var b = e.target.closest ? e.target.closest('button') : null, li = e.target.closest ? e.target.closest('li[data-id]') : null;
      if (!b || !li || b.disabled) { return; }
      var id = li.getAttribute('data-id'), idx = banners.map(function (x) { return x.id; }).indexOf(id), it = banners[idx];
      if (b.hasAttribute('data-bremove')) {
        if (!b.hasAttribute('data-sure')) { b.setAttribute('data-sure', '1'); b.textContent = 'Confirmar remoção'; window.setTimeout(function () { if (b.parentNode) { b.removeAttribute('data-sure'); b.innerHTML = ic('trash', 16) + 'Remover'; } }, 5000); return; }
        b.disabled = true;
        api('DELETE', '/rest/v1/promotions?id=eq.' + encodeURIComponent(id), { prefer: 'return=representation' }).then(function (r) {
          if (!alive(el)) { return; }
          if (!r.ok || !r.data || !r.data.length) { b.disabled = false; toast(r.error || 'Não foi possível remover o banner.'); return; }
          banners.splice(idx, 1); toast('Banner removido.'); paintBanners();
        });
      } else if (b.hasAttribute('data-btoggle')) {
        b.disabled = true;
        api('PATCH', '/rest/v1/promotions?id=eq.' + encodeURIComponent(id), { body: { is_active: !it.is_active }, prefer: 'return=representation' }).then(function (r) {
          if (!alive(el)) { return; }
          if (!r.ok || !r.data || !r.data.length) { b.disabled = false; toast(r.error || 'Não foi possível alterar. Tenta de novo.'); return; }
          it.is_active = !it.is_active; toast(it.is_active ? 'Banner ativado.' : 'Banner desativado. Fica guardado.'); paintBanners();
        });
      } else if (b.hasAttribute('data-bup') || b.hasAttribute('data-bdown')) {
        var to = b.hasAttribute('data-bup') ? idx - 1 : idx + 1;
        if (to < 0 || to >= banners.length) { return; }
        var tmp = banners[idx]; banners[idx] = banners[to]; banners[to] = tmp;
        paintBanners();
        renumber().then(function (okAll) { if (alive(el)) { toast(okAll ? 'Ordem dos banners guardada.' : 'Não foi possível guardar a ordem. Recarrega a página.'); } });
      }
    };
    var br = el.querySelector('#bn-rot');
    if (br) {
      br.onchange = function () {
        var sec = parseInt(br.value, 10); br.disabled = true;
        api('PATCH', '/rest/v1/home_sections?key=eq.banners', { body: { rotate_seconds: sec }, prefer: 'return=representation' }).then(function (r) {
          if (!alive(el)) { return; }
          br.disabled = false;
          if (!r.ok || !r.data || !r.data.length) { toast(r.error || 'Não foi possível guardar o tempo.'); return; }
          ban.rotate_seconds = sec; try { localStorage.removeItem('mova.catalog.v5'); } catch (e) { /* sem armazenamento */ }
          toast(sec === 0 ? 'Os banners deixam de deslizar sozinhos.' : 'Os banners passam a deslizar a cada ' + sec + ' segundos.');
        });
      };
    }
    var bv = el.querySelector('#bn-vis');
    if (bv) {
      bv.onchange = function () {
        var on = bv.checked; bv.disabled = true;
        api('PATCH', '/rest/v1/home_sections?key=eq.banners', { body: { is_visible: on }, prefer: 'return=representation' }).then(function (r) {
          if (!alive(el)) { return; }
          bv.disabled = false;
          if (!r.ok || !r.data || !r.data.length) { bv.checked = !on; toast(r.error || 'Não foi possível alterar.'); return; }
          toast(on ? 'Os banners aparecem na app.' : 'Os banners ficam escondidos na app.');
        });
      };
    }

    /* secções: edição local e um só botão Guardar */
    var hsList = el.querySelector('#hs-list'), hsErr = el.querySelector('#hs-error'), save = el.querySelector('#hs-save');
    function readRows() {
      all(hsList, '.hs-row').forEach(function (row) {
        var s = rest.filter(function (x) { return x.key === row.getAttribute('data-key'); })[0];
        s.title = row.querySelector('input[type=text]').value.trim() || null;
        s.is_visible = row.querySelector('[data-vis]').checked;
      });
    }
    hsList.onclick = function (e) {
      var b = e.target.closest ? e.target.closest('button') : null, row = e.target.closest ? e.target.closest('.hs-row') : null;
      if (!b || !row || b.disabled) { return; }
      var key = row.getAttribute('data-key'), i = rest.map(function (x) { return x.key; }).indexOf(key), to = b.hasAttribute('data-up') ? i - 1 : (b.hasAttribute('data-down') ? i + 1 : -1);
      if (to < 0 || to >= rest.length) { return; }
      readRows();
      var tmp = rest[i]; rest[i] = rest[to]; rest[to] = tmp;
      paintSections();
      var again = hsList.querySelector('[data-key="' + key + '"] ' + (b.hasAttribute('data-up') ? '[data-up]' : '[data-down]'));
      if (again && !again.disabled) { again.focus(); }
    };
    save.onclick = function () {
      readRows(); hsErr.hidden = true;
      for (var i = 0; i < rest.length; i++) {
        if (rest[i].title && (rest[i].title.length < 2 || rest[i].title.length > 60)) { hsErr.textContent = 'O título de «' + HOME_INFO[rest[i].key][0] + '» tem de ter entre 2 e 60 letras (ou fica vazio para usar o nome padrão).'; hsErr.hidden = false; return; }
      }
      save.disabled = true; save.textContent = 'A guardar…';
      var jobs = rest.map(function (s, i) {
        return api('PATCH', '/rest/v1/home_sections?key=eq.' + encodeURIComponent(s.key), { body: { title: s.title, is_visible: s.is_visible, sort_order: i + 1 }, prefer: 'return=representation' });
      });
      Promise.all(jobs).then(function (rs) {
        if (!alive(el)) { return; }
        save.disabled = false; save.textContent = 'Guardar secções';
        var bad = rs.filter(function (r) { return !r.ok || !r.data || !r.data.length; })[0];
        if (bad) { hsErr.textContent = bad.error || 'Não foi possível guardar todas as secções. Tenta de novo.'; hsErr.hidden = false; return; }
        toast('Página inicial guardada. Os clientes já veem as alterações.');
      });
    };
  }
  A.register('pagina-inicial', { mount: function (el, sub) { if (sub) { bannerForm.mount(el, sub); } else { homeView(el); } } });

  /* ---------------------------------------------------------------- Configurações (métodos de pagamento e webhook) */
  var KINDS = [['transfer', 'Transferência bancária'], ['mobile', 'Pagamento móvel (Multicaixa Express…)'], ['reference', 'Pagamento por referência (entidade + referência)'], ['cash', 'Dinheiro na entrega'], ['gateway_mcx', 'Multicaixa Express automático (Kambatime)'], ['gateway_reference', 'Referência automática (Kambatime)']];
  var KIND_NAME = { transfer: 'Transferência bancária', mobile: 'Pagamento móvel', cash: 'Dinheiro na entrega', gateway_mcx: 'Multicaixa Express automático', gateway_reference: 'Referência automática' };
  function isGateway(kind) { return kind === 'gateway_mcx' || kind === 'gateway_reference'; }

  var methodForm = makeModule({
    route: 'configuracoes', table: 'payment_methods', title: 'Configurações', singular: 'método de pagamento', backLabel: 'Voltar às configurações', newLabel: 'Adicionar método de pagamento',
    createdMsg: 'Método de pagamento adicionado.', slug: true, slugCol: 'code',
    formSub: 'Os dados para pagar aparecem ao cliente depois de ele confirmar a encomenda.',
    toggle: { key: 'is_active', on: 'Desativar', off: 'Ativar' },
    prepare: function () {
      return api('GET', '/rest/v1/payment_methods?select=sort_order&order=sort_order.desc&limit=1').then(function (r) { return { next: ((r.ok && r.data && r.data[0]) ? r.data[0].sort_order : 0) + 1 }; });
    },
    defaults: function (d) { return { kind: 'transfer', sort_order: d.next, is_active: false }; },
    fields: function () {
      return [
        { key: 'name', label: 'Nome do método', type: 'text', required: true, max: 60, placeholder: 'Ex.: Transferência BAI', full: true },
        { key: 'kind', label: 'Tipo', type: 'select', options: KINDS },
        { key: 'account_holder', label: 'Titular da conta', type: 'text', max: 100, placeholder: 'Nome que aparece na conta' },
        { key: 'account_details', label: 'Dados para pagar', type: 'textarea', max: 300, full: true, hint: 'IBAN, número de conta ou número do Multicaixa Express. Obrigatório para ativar transferência ou pagamento móvel.' },
        { key: 'instructions', label: 'Instruções para o cliente', type: 'textarea', max: 500, full: true, hint: 'Ex.: Faz a transferência e envia o comprovativo.' },
        { key: 'logo_url', label: 'Logótipo na escolha do cliente', type: 'select', blank: 'Sem logótipo', options: [['/art/pay-express.webp', 'Multicaixa Express'], ['/art/pay-multicaixa.webp', 'Multicaixa (referência)']] },
        { key: 'sort_order', label: 'Ordem na lista', type: 'whole', hint: 'Números menores aparecem primeiro.' },
        { key: 'is_active', label: 'Método ativo (os clientes podem escolher)', type: 'check' }
      ];
    },
    validate: function (v) {
      if (v.is_active && v.kind !== 'cash' && !isGateway(v.kind) && !v.account_details) { return { error: 'Para ativar este método, preenche os «Dados para pagar» (IBAN ou número).', field: 'account_details' }; }
      return null;
    },
    payload: function (p, vv) {
      if (p.sort_order == null) { p.sort_order = 0; }
      p.requires_proof = vv.kind !== 'cash' && !isGateway(vv.kind);
      return p;
    }
  });

  function settingsView(el) {
    el.innerHTML = head('Configurações', 'Pagamentos e avisos da plataforma.') + loadingHtml();
    Promise.all([
      api('GET', '/rest/v1/payment_methods?select=*&order=sort_order.asc,name.asc'),
      api('GET', '/rest/v1/app_settings?select=*&limit=1'),
      api('GET', '/rest/v1/help_info?select=*&limit=1')
    ]).then(function (res) {
      if (!alive(el)) { return; }
      if (!res[0].ok || !res[1].ok) { showError(el, res[0].error || res[1].error || 'Não foi possível carregar as configurações.', function () { settingsView(el); }); return; }
      drawSettings(el, res[0].data || [], (res[1].data && res[1].data[0]) || { webhook_url: null, webhook_enabled: false }, res[2].ok && res[2].data && res[2].data[0] ? res[2].data[0] : null);
    });
  }

  function drawSettings(el, methods, cfg, help) {
    var SAMPLE = '{\n  "event": "order.created",\n  "text": "🛒 Nova encomenda MV-1001 · Burger House · Kz 8.500",\n  "content": "🛒 Nova encomenda MV-1001 · Burger House · Kz 8.500",\n  "sent_at": "2026-11-23T08:00:00Z",\n  "data": { "orders": "MV-1001", "total": 8500, "customer": "…", "phone": "…", "address": "…", "map": "…" }\n}';
    function methodItem(m) {
      var meta = [KIND_NAME[m.kind] || m.kind, m.account_holder ? 'Titular: ' + m.account_holder : '', m.kind === 'cash' || isGateway(m.kind) ? '' : (m.account_details ? 'Dados preenchidos' : 'Sem dados para pagar')].filter(Boolean).map(esc).join(' · ');
      return '<li class="li" data-id="' + esc(m.id) + '"><div class="li-body"><div class="li-title">' + esc(m.name) + '</div><div class="li-meta">' + meta + '</div><div class="li-tags">' +
        tag(m.is_active ? 'Ativo' : 'Inativo', m.is_active ? 'ok' : 'off') + (isGateway(m.kind) ? tag('Automático · sem comprovativo', 'ok') : (m.requires_proof ? tag('Pede comprovativo') : tag('Paga na entrega'))) + '</div></div>' +
        '<div class="li-act"><a class="mini" href="#configuracoes/' + esc(m.id) + '">' + ic('edit', 16) + 'Editar</a>' +
        '<button class="mini" type="button" data-mtoggle aria-pressed="' + (m.is_active ? 'true' : 'false') + '">' + (m.is_active ? 'Desativar' : 'Ativar') + '</button></div></li>';
    }
    var anyActive = methods.some(function (m) { return m.is_active; });
    el.innerHTML = head('Configurações', 'Pagamentos e avisos da plataforma.') +
      '<div id="gw-card"></div>' +
      '<section class="card" aria-labelledby="h-pm"><div class="card-head"><div><h2 class="card-title" id="h-pm">Métodos de pagamento</h2>' +
      '<p class="card-sub">O cliente escolhe um destes métodos ao finalizar a compra. Nos métodos com comprovativo, confirmas tu o pagamento; nos «automáticos», a encomenda fica paga sozinha. Podes ligar e desligar qualquer método, sem apagar.</p></div>' +
      '<a class="btn btn-sm" href="#configuracoes/novo">' + ic('plus', 18) + 'Adicionar método</a></div>' +
      (anyActive ? '' : '<p class="notice-warn" role="status">Nenhum método está ativo. Os clientes não conseguem finalizar compras até ativares pelo menos um. Preenche os dados para pagar e ativa.</p>') +
      '<ul class="lst" id="pm-list">' + (methods.length ? methods.map(methodItem).join('') : '<li class="card mod-state">Ainda não há métodos de pagamento.</li>') + '</ul></section>' +

      (help ? '<section class="card" aria-labelledby="h-help"><div class="card-head"><div><h2 class="card-title" id="h-help">Ajuda e contacto</h2>' +
      '<p class="card-sub">É o que o cliente vê no ecrã «Ajuda» da app (Perfil > Ajuda). Só aparece o que preencheres.</p></div></div>' +
      '<form class="form" id="help-form" novalidate><div class="gate-error form-error" id="help-error" role="alert" hidden></div>' +
      '<div class="fld"><label class="gate-label" for="hp-wa">WhatsApp</label><input class="gate-input" id="hp-wa" type="tel" inputmode="tel" autocomplete="off" maxlength="18" placeholder="+244 923 000 000" value="' + esc(help.whatsapp || '') + '"></div>' +
      '<div class="fld"><label class="gate-label" for="hp-tel">Telefone para ligar</label><input class="gate-input" id="hp-tel" type="tel" inputmode="tel" autocomplete="off" maxlength="18" placeholder="+244 923 000 000" value="' + esc(help.phone || '') + '"></div>' +
      '<div class="fld"><label class="gate-label" for="hp-mail">E-mail de apoio</label><input class="gate-input" id="hp-mail" type="email" autocomplete="off" maxlength="200" placeholder="apoio@…" value="' + esc(help.email || '') + '"></div>' +
      '<div class="fld"><label class="gate-label" for="hp-hrs">Horário de atendimento</label><input class="gate-input" id="hp-hrs" type="text" autocomplete="off" maxlength="120" placeholder="Todos os dias, das 8h às 20h" value="' + esc(help.hours || '') + '"></div>' +
      '<div class="fld full"><label class="gate-label" for="hp-intro">Texto de boas-vindas (opcional)</label><textarea class="gate-input" id="hp-intro" rows="3" maxlength="600" placeholder="Diz como podemos ajudar.">' + esc(help.intro || '') + '</textarea></div>' +
      '<div class="fld full"><label class="gate-label" for="hp-abt">«Quem somos» (aparece no fim do ecrã Ajuda)</label><input class="gate-input" id="hp-abt" type="text" autocomplete="off" maxlength="80" placeholder="Título (por defeito: Quem somos)" value="' + esc(help.about_title || '') + '"></div>' +
      '<div class="fld full"><textarea class="gate-input" id="hp-abtx" rows="5" maxlength="2000" aria-label="Texto de Quem somos" placeholder="Conta quem é a MOVA, de onde vem e o que prometes aos clientes.">' + esc(help.about_text || '') + '</textarea></div>' +
      '<div class="form-actions"><button class="btn gate-btn-inline" type="submit" id="hp-save">Guardar</button></div></form></section>' : '') +

      '<div id="legal-card"></div>' +

      '<section class="card" aria-labelledby="h-wh"><div class="card-head"><div><h2 class="card-title" id="h-wh">Notificações por webhook</h2>' +
      '<p class="card-sub">Quando há uma encomenda nova ou um comprovativo recebido, a MOVA envia uma mensagem para o endereço que indicares (Make, Zapier, n8n, Slack, Discord…).</p></div></div>' +
      '<form class="form" id="wh-form" novalidate><div class="gate-error form-error" id="wh-error" role="alert" hidden></div>' +
      '<div class="fld full"><label class="gate-label" for="wh-url">Endereço do webhook</label><input class="gate-input" id="wh-url" type="text" inputmode="url" autocomplete="off" maxlength="1000" placeholder="https://…" value="' + esc(cfg.webhook_url || '') + '" aria-describedby="wh-url-h">' +
      '<p class="fhint" id="wh-url-h">Tem de começar por https://. Endereços internos (localhost, redes privadas) não são aceites.</p></div>' +
      '<div class="fld chk-wrap"><label class="chk"><input type="checkbox" id="wh-on"' + (cfg.webhook_enabled ? ' checked' : '') + '><span>Enviar avisos para este endereço</span></label></div>' +
      '<div class="form-actions"><button class="btn gate-btn-inline" type="submit" id="wh-save">Guardar</button><button class="btn btn-ghost" type="button" id="wh-test">Enviar mensagem de teste</button></div></form>' +
      '<p class="wh-status" id="wh-status" role="status">' + (cfg.webhook_last_status ? 'Último envio: ' + esc(cfg.webhook_last_status) + (cfg.webhook_last_at ? ' (' + esc(fmtDate(cfg.webhook_last_at)) + ')' : '') : 'Ainda não houve envios.') + '</p>' +
      '<details class="wh-how"><summary>O que é enviado</summary><p class="fhint">Um pedido POST com JSON. Os campos «text» e «content» têm a mesma frase (servem para Slack, Make, Zapier, n8n e Discord); «data» traz os detalhes. A mensagem inclui o nome, o telemóvel e a morada do cliente: usa só serviços em que confias.</p><pre class="wh-pre" tabindex="0">' + esc(SAMPLE) + '</pre></details></section>';

    // gateway.js carrega depois deste ficheiro: se o painel abrir logo em Configurações, espera pelo fim do carregamento.
    var gwHost = el.querySelector('#gw-card');
    function mountGateway() { if (window.MovaGateway && gwHost && document.body.contains(gwHost) && !gwHost.firstChild) { window.MovaGateway.mount(gwHost, function () { settingsView(el); }); } }
    if (window.MovaGateway) { mountGateway(); } else { window.addEventListener('load', mountGateway, { once: true }); }
    var lgHost = el.querySelector('#legal-card');
    function mountLegal() { if (window.MovaLegal && lgHost && document.body.contains(lgHost) && !lgHost.firstChild) { window.MovaLegal.mount(lgHost); } }
    if (window.MovaLegal) { mountLegal(); } else { window.addEventListener('load', mountLegal, { once: true }); }

    /* métodos: ativar/desativar */
    el.querySelector('#pm-list').onclick = function (e) {
      var b = e.target.closest ? e.target.closest('[data-mtoggle]') : null, li = e.target.closest ? e.target.closest('li[data-id]') : null;
      if (!b || !li || b.disabled) { return; }
      var id = li.getAttribute('data-id'), m = methods.filter(function (x) { return x.id === id; })[0];
      b.disabled = true;
      api('PATCH', '/rest/v1/payment_methods?id=eq.' + encodeURIComponent(id), { body: { is_active: !m.is_active }, prefer: 'return=representation' }).then(function (r) {
        if (!alive(el)) { return; }
        if (!r.ok || !r.data || !r.data.length) {
          b.disabled = false;
          toast(r.error || 'Não foi possível alterar. Tenta de novo.');
          return;
        }
        toast(m.is_active ? 'Método desativado. Fica guardado.' : 'Método ativado: os clientes já o podem escolher.');
        settingsView(el);
      });
    };

    /* ajuda e contacto */
    var hform = el.querySelector('#help-form');
    if (hform) {
      var herr = el.querySelector('#help-error'), hsave = el.querySelector('#hp-save');
      hform.onsubmit = function (e) {
        e.preventDefault();
        var v = function (id) { return el.querySelector(id).value.trim(); };
        var body = { whatsapp: v('#hp-wa') || null, phone: v('#hp-tel') || null, email: v('#hp-mail') || null, hours: v('#hp-hrs') || null, intro: v('#hp-intro') || null, about_title: v('#hp-abt') || null, about_text: v('#hp-abtx') || null };
        var bad = '';
        if (body.whatsapp && !/^\+?[0-9 ]{9,18}$/.test(body.whatsapp)) { bad = 'O WhatsApp só pode ter números e espaços (por exemplo +244 923 000 000).'; }
        else if (body.phone && !/^\+?[0-9 ]{9,18}$/.test(body.phone)) { bad = 'O telefone só pode ter números e espaços (por exemplo +244 923 000 000).'; }
        else if (body.email && !/^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/.test(body.email)) { bad = 'Escreve um e-mail válido (por exemplo apoio@exemplo.com).'; }
        if (bad) { herr.textContent = bad; herr.hidden = false; return; }
        herr.hidden = true; hsave.disabled = true; hsave.textContent = 'A guardar…';
        api('PATCH', '/rest/v1/help_info?id=eq.true', { body: body, prefer: 'return=representation' }).then(function (r) {
          if (!alive(el)) { return; }
          hsave.disabled = false; hsave.textContent = 'Guardar';
          if (!r.ok || !r.data || !r.data.length) { herr.textContent = r.error || 'Não foi possível guardar. Tenta de novo.'; herr.hidden = false; return; }
          toast('Ajuda e contacto guardados. Já aparecem na app.');
        });
      };
    }

    /* webhook */
    var form = el.querySelector('#wh-form'), err = el.querySelector('#wh-error'), urlIn = el.querySelector('#wh-url'), on = el.querySelector('#wh-on'), save = el.querySelector('#wh-save'), test = el.querySelector('#wh-test'), status = el.querySelector('#wh-status');
    function readHook() {
      var url = urlIn.value.trim();
      if (url && (!/^https:\/\/[^\s]+$/i.test(url) || url.length < 12 || url.length > 1000)) { return { error: 'O endereço do webhook tem de começar por https:// e não pode ter espaços.' }; }
      if (/^https:\/\/(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|0\.|\[)/i.test(url)) { return { error: 'Este endereço é interno e não é aceite. Usa o endereço público do serviço.' }; }
      if (on.checked && !url) { return { error: 'Escreve o endereço do webhook antes de ativar os avisos.' }; }
      return { url: url || null, on: on.checked && !!url };
    }
    function saveHook() {
      var h = readHook();
      if (h.error) { err.textContent = h.error; err.hidden = false; urlIn.focus(); return Promise.resolve(false); }
      err.hidden = true;
      return api('PATCH', '/rest/v1/app_settings?id=eq.true', { body: { webhook_url: h.url, webhook_enabled: h.on }, prefer: 'return=representation' }).then(function (r) {
        if (!r.ok || !r.data || !r.data.length) { err.textContent = r.error || 'Não foi possível guardar. Tenta de novo.'; err.hidden = false; return false; }
        return true;
      });
    }
    form.onsubmit = function (e) {
      e.preventDefault();
      save.disabled = true; test.disabled = true; save.textContent = 'A guardar…';
      saveHook().then(function (okSave) {
        if (!alive(el)) { return; }
        save.disabled = false; test.disabled = false; save.textContent = 'Guardar';
        if (okSave) { toast(readHook().on ? 'Webhook guardado e ativo.' : 'Webhook guardado (avisos desligados).'); }
      });
    };
    test.onclick = function () {
      var h0 = readHook();
      if (h0.error) { err.textContent = h0.error; err.hidden = false; urlIn.focus(); return; }
      err.hidden = true;
      if (!h0.url) { status.textContent = 'Escreve primeiro o endereço do webhook para poder testar.'; urlIn.focus(); return; }
      save.disabled = true; test.disabled = true; test.textContent = 'A enviar…'; status.textContent = 'A enviar a mensagem de teste…';
      function done(msg) { if (!alive(el)) { return; } save.disabled = false; test.disabled = false; test.textContent = 'Enviar mensagem de teste'; status.textContent = msg; }
      saveHook().then(function (okSave) {
        if (!okSave) { done('Corrige o endereço e tenta de novo.'); return; }
        return api('POST', '/rest/v1/rpc/send_test_webhook', { body: {} }).then(function (r) {
          if (!r.ok || r.data == null) { done(r.error || 'Não foi possível enviar o teste.'); return; }
          var id = r.data, tries = 0;
          (function poll() {
            tries++;
            api('POST', '/rest/v1/rpc/webhook_result', { body: { p_id: id } }).then(function (q) {
              if (!alive(el)) { return; }
              if (q.ok && q.data) { done((q.data.ok ? '✓ ' : '✗ ') + q.data.message + ' (agora)'); return; }
              if (!q.ok) { done(q.error || 'Não foi possível ler a resposta.'); return; }
              if (tries >= 10) { done('O teste foi enviado, mas o destino ainda não respondeu. Verifica no serviço e tenta de novo.'); return; }
              window.setTimeout(poll, 1000);
            });
          })();
        });
      });
    };
  }

  /* ---------------------------------------------------------------- Promoções: cupões de desconto
     O cliente NÃO escreve códigos: ao finalizar a compra vê os cupões que pode usar (grandes, com «Usar cupão»).
     O público é «todos os clientes» ou «só os escolhidos»; ao criar, o painel pode avisar esses clientes por notificação.
     O SERVIDOR confirma as regras e calcula o desconto. Quem paga o desconto é a loja ou a MOVA: o valor dos produtos desce, a taxa de entrega não muda. */
  var couponUse = {};
  var cpSel = {};          // clientes escolhidos (id → true) no formulário aberto
  var cpNotify = false;    // «avisar agora» do formulário aberto
  function couponWhen(c) {
    var now = Date.now();
    if (!c.is_active) { return ['off', 'Inativo']; }
    if (c.starts_at && new Date(c.starts_at).getTime() > now) { return ['brand', 'Agendado']; }
    if (c.ends_at && new Date(c.ends_at).getTime() <= now) { return ['off', 'Terminado']; }
    var u = couponUse[c.id];
    if (c.max_uses && u && u.uses >= c.max_uses) { return ['off', 'Esgotado']; }
    return ['ok', 'Ativo'];
  }
  function couponValueText(c) {
    return c.kind === 'percent' ? Number(c.value) + '%' + (c.max_discount ? ' (até ' + kz(c.max_discount) + ')' : '') : kz(c.value);
  }
  var couponForm = makeModule({
    route: 'promocoes', table: 'coupons', title: 'Promoções', singular: 'cupão', backLabel: 'Voltar às promoções', newLabel: 'Criar cupão', createdMsg: 'Cupão criado.',
    sub: 'Cupões de desconto que aparecem ao cliente na hora de pagar (ele só toca em «Usar cupão»). O desconto sai do valor dos produtos; a taxa de entrega não muda.',
    formSub: 'Os campos com * são obrigatórios.',
    remove: function (it) {
      var u = couponUse[it.id];
      if (u && u.uses > 0) { return Promise.resolve({ ok: false, error: 'Este código já foi usado em ' + u.uses + (u.uses === 1 ? ' compra' : ' compras') + ', por isso não pode ser removido (o histórico fica guardado). Usa «Desativar» para o tirar de uso.' }); }
      return api('DELETE', '/rest/v1/coupons?id=eq.' + encodeURIComponent(it.id), { prefer: 'return=representation' }).then(function (r) {
        if (r.ok && r.data && r.data.length) { return { ok: true, msg: 'Código removido.' }; }
        return { ok: false, error: r.error || 'Não foi possível remover (sem permissão ou já não existe).' };
      });
    },
    toggle: { key: 'is_active', on: 'Desativar', off: 'Ativar' },
    empty: { icon: 'percent', title: 'Ainda não há cupões', text: 'Cria o primeiro cupão (por exemplo BEMVINDO, 10% no primeiro pedido). Os clientes escolhidos recebem um aviso e veem-no ao finalizar a compra.' },
    listPrepare: function () {
      return api('POST', '/rest/v1/rpc/admin_coupon_usage', { body: {} }).then(function (r) {
        couponUse = {};
        ((r.ok && Array.isArray(r.data)) ? r.data : []).forEach(function (x) { couponUse[x.coupon_id] = { uses: Number(x.uses) || 0, discount: Number(x.discount) || 0 }; });
      });
    },
    listPath: function () { return '/rest/v1/coupons?select=*,stores(name),coupon_audience(count)&order=created_at.desc&limit=500'; },
    search: function (c) { return c.code + ' ' + (c.title || '') + ' ' + ((c.stores && c.stores.name) || ''); },
    renderItem: function (c) {
      var st = couponWhen(c), u = couponUse[c.id] || { uses: 0, discount: 0 };
      var meta = esc(couponValueText(c)) + ' · ' + (c.stores && c.stores.name ? 'só ' + esc(c.stores.name) : 'todas as lojas') + (Number(c.min_order) > 0 ? ' · mínimo ' + esc(kz(c.min_order)) : '');
      var nSel = c.coupon_audience && c.coupon_audience[0] ? Number(c.coupon_audience[0].count) || 0 : 0;
      var tags = tag(st[1], st[0]) + tag(c.audience === 'selected' ? 'Só ' + nSel + (nSel === 1 ? ' cliente' : ' clientes') : 'Todos os clientes', c.audience === 'selected' ? 'brand' : '') + tag('Usado ' + u.uses + (c.max_uses ? ' de ' + c.max_uses : '') + (u.uses === 1 ? ' vez' : ' vezes'), '') +
        (u.discount > 0 ? tag('Descontado ' + kz(u.discount), '') : '') +
        (c.ends_at ? tag('Até ' + localDay(c.ends_at, 1).split('-').reverse().join('/'), '') : '');
      return { thumb: '<span class="cp-ico" aria-hidden="true">%</span>', title: c.code + (c.title ? ' · ' + c.title : ''), meta: meta, tags: tags };
    },
    prepare: function (item) {
      return Promise.all([
        api('GET', '/rest/v1/stores?select=id,name&order=name.asc&limit=500'),
        api('GET', '/rest/v1/customers?select=id,full_name,phone&order=full_name.asc&limit=500'),
        item ? api('GET', '/rest/v1/coupon_audience?select=customer_id&coupon_id=eq.' + encodeURIComponent(item.id) + '&limit=2000') : Promise.resolve({ ok: true, data: [] })
      ]).then(function (rs) {
        if (item) { item.starts_day = localDay(item.starts_at); item.ends_day = localDay(item.ends_at, 1); }
        cpSel = {};
        ((rs[2].ok && rs[2].data) || []).forEach(function (x) { cpSel[x.customer_id] = true; });
        return { stores: (rs[0].ok && rs[0].data) || [], customers: (rs[1].ok && rs[1].data) || [] };
      });
    },
    defaults: function () { return { kind: 'percent', min_order: 0, per_customer: 1, is_active: true, starts_day: '', ends_day: '', audience: 'all', notify: true }; },
    fields: function (d) {
      return [
        { key: 'code', label: 'Nome interno (código)', type: 'text', required: true, max: 20, placeholder: 'Ex.: BEMVINDO', group: 'O cupão', hint: 'De 3 a 20 letras, números, - ou _. É só para ti: o cliente não escreve nada, vê o cupão e toca em «Usar cupão».' },
        { key: 'title', label: 'Nome que o cliente vê', type: 'text', max: 80, placeholder: 'Ex.: 10% no primeiro pedido', full: true },
        { key: 'kind', label: 'Tipo de desconto', type: 'select', group: 'Desconto', options: [['percent', 'Percentagem (%) dos produtos'], ['fixed', 'Valor fixo (Kz)']] },
        { key: 'value', label: 'Valor *', type: 'money', required: true, placeholder: 'Ex.: 10', hint: 'Em percentagem: de 1 a 100. Em valor fixo: o desconto em Kz.' },
        { key: 'max_discount', label: 'Desconto máximo (Kz)', type: 'money', placeholder: 'Vazio = sem limite', hint: 'Só para percentagens: o desconto nunca passa deste valor.' },
        { key: 'min_order', label: 'Pedido mínimo (Kz)', type: 'money', placeholder: '0 = sem mínimo', hint: 'Valor mínimo dos produtos para o cupão valer.' },
        { key: 'store_id', label: 'Vale para', type: 'select', blank: 'Todas as lojas', options: d.stores.map(function (s) { return [s.id, 'Só a loja ' + s.name]; }), group: 'Onde e quando', hint: 'Com uma loja escolhida, só os produtos dessa loja têm desconto.' },
        { key: 'starts_day', label: 'Começa em (opcional)', type: 'date', skip: true },
        { key: 'ends_day', label: 'Termina em (opcional)', type: 'date', skip: true, hint: 'O cupão deixa de valer no fim deste dia.' },
        { key: 'max_uses', label: 'Limite total de usos (opcional)', type: 'whole', group: 'Limites', placeholder: 'Vazio = sem limite', hint: 'Número máximo de compras que podem usar este cupão.' },
        { key: 'per_customer', label: 'Usos por cliente *', type: 'whole', required: true, hint: '1 = cada cliente só pode usar uma vez.' },
        { key: 'is_active', label: 'Cupão ativo (os clientes podem usar)', type: 'check' },
        { key: 'audience', label: 'Quem pode usar', type: 'select', group: 'Quem recebe', options: [['all', 'Todos os clientes'], ['selected', 'Só clientes escolhidos']], hint: 'Com «só clientes escolhidos», os outros nem veem este cupão.' },
        { key: 'notify', label: 'Avisar agora os clientes por notificação (dentro da app e no ecrã do telemóvel)', type: 'check', skip: true }
      ];
    },
    afterRender: function (form, data) {
      var codeIn = form.querySelector('#f-code'), kindSel = form.querySelector('#f-kind');
      codeIn.addEventListener('input', function () { var p = this.selectionStart; this.value = this.value.toUpperCase().replace(/\s/g, ''); try { this.setSelectionRange(p, p); } catch (e) { /* nada */ } });
      function sync() {
        var w = form.querySelector('[data-fld="max_discount"]');
        if (w) { w.hidden = kindSel.value !== 'percent'; }
      }
      kindSel.addEventListener('change', sync);
      sync();

      /* ---- escolher clientes (só quando o público é «só clientes escolhidos») */
      var audSel = form.querySelector('#f-audience'), audWrap = form.querySelector('[data-fld="audience"]');
      var pick = document.createElement('div');
      pick.className = 'fld full cpk'; pick.hidden = true;
      pick.innerHTML = '<span class="gate-label">Escolhe os clientes <strong id="cpk-n"></strong></span>' +
        '<input class="gate-input" id="cpk-q" type="search" placeholder="Pesquisar por nome ou telemóvel" aria-label="Pesquisar clientes">' +
        '<div class="cpk-bar"><button type="button" class="mini" id="cpk-all">Marcar os que aparecem</button><button type="button" class="mini" id="cpk-none">Limpar escolha</button></div>' +
        '<div class="cpk-list" id="cpk-list" role="group" aria-label="Clientes"></div>';
      audWrap.parentNode.insertBefore(pick, audWrap.nextSibling);
      var list = pick.querySelector('#cpk-list'), qIn = pick.querySelector('#cpk-q'), nBox = pick.querySelector('#cpk-n');
      function shown() {
        var q = qIn.value.trim().toLowerCase();
        return data.customers.filter(function (c) { return !q || ((c.full_name || '') + ' ' + (c.phone || '')).toLowerCase().indexOf(q) > -1; });
      }
      function count() { var n = Object.keys(cpSel).length; nBox.textContent = n ? '· ' + n + (n === 1 ? ' escolhido' : ' escolhidos') : ''; }
      function paintPick() {
        var rows = shown();
        list.innerHTML = rows.length ? rows.map(function (c) {
          return '<label class="chk cpk-row"><input type="checkbox" data-c="' + esc(c.id) + '"' + (cpSel[c.id] ? ' checked' : '') + '><span>' + esc(c.full_name || 'Cliente sem nome') + (c.phone ? ' · ' + esc(c.phone) : '') + '</span></label>';
        }).join('') : '<p class="card-sub">Nenhum cliente encontrado.</p>';
        count();
      }
      list.addEventListener('change', function (e) {
        var id = e.target && e.target.getAttribute && e.target.getAttribute('data-c');
        if (!id) { return; }
        if (e.target.checked) { cpSel[id] = true; } else { delete cpSel[id]; }
        count();
      });
      qIn.addEventListener('input', paintPick);
      pick.querySelector('#cpk-all').addEventListener('click', function () { shown().forEach(function (c) { cpSel[c.id] = true; }); paintPick(); });
      pick.querySelector('#cpk-none').addEventListener('click', function () { cpSel = {}; paintPick(); });
      function syncAud() { pick.hidden = audSel.value !== 'selected'; }
      audSel.addEventListener('change', syncAud);
      syncAud(); paintPick();
    },
    validate: function (v) {
      var code = String(v.code || '').toUpperCase();
      if (!/^[A-Z0-9_-]{3,20}$/.test(code)) { return { error: 'O código deve ter de 3 a 20 caracteres: letras sem acentos, números, - ou _ (sem espaços).', field: 'code' }; }
      if (!(v.value > 0)) { return { error: 'Escreve o valor do desconto (maior que 0).', field: 'value' }; }
      if (v.kind === 'percent' && v.value > 100) { return { error: 'Uma percentagem não pode passar de 100.', field: 'value' }; }
      if (v.max_uses != null && v.max_uses < 1) { return { error: 'O limite total de usos tem de ser 1 ou mais (ou deixa vazio).', field: 'max_uses' }; }
      if (!(v.per_customer >= 1)) { return { error: 'Os usos por cliente têm de ser 1 ou mais.', field: 'per_customer' }; }
      if (v.starts_day && v.ends_day && v.ends_day < v.starts_day) { return { error: 'A data de fim não pode ser antes da data de início.', field: 'ends_day' }; }
      if (v.audience === 'selected' && !Object.keys(cpSel).length) { return { error: 'Escolhe pelo menos um cliente para este cupão (ou muda para «Todos os clientes»).', field: 'audience' }; }
      return null;
    },
    payload: function (p, vv) {
      p.code = String(p.code || '').toUpperCase().trim();
      p.title = p.title || null;
      p.store_id = p.store_id || null;
      if (p.kind !== 'percent') { p.max_discount = null; }
      if (p.min_order == null) { p.min_order = 0; }
      p.starts_at = vv.starts_day ? dayStart(vv.starts_day) : null;
      p.ends_at = vv.ends_day ? dayAfter(vv.ends_day) : null;
      cpNotify = !!vv.notify;
      return p;
    },
    /* Depois de guardar: grava o público e, se pedido, avisa os clientes (o servidor cria o aviso e envia para o telemóvel). */
    afterSave: function (row) {
      var notify = cpNotify;
      return api('POST', '/rest/v1/rpc/admin_coupon_audience', { body: { p_coupon: row.id, p_audience: row.audience, p_customers: row.audience === 'selected' ? Object.keys(cpSel) : [], p_notify: notify } }).then(function (r) {
        if (!r.ok) { toast('O cupão foi guardado, mas não consegui definir quem o recebe: ' + (r.error || 'abre-o e guarda de novo') + '.'); return; }
        var d = r.data || {};
        if (notify && d.notified > 0) { toast('Cupão guardado. Aviso enviado a ' + d.notified + (d.notified === 1 ? ' cliente.' : ' clientes.')); }
        else if (notify && d.notify_error) { toast('Cupão guardado. O aviso não foi enviado: ' + d.notify_error); }
      });
    }
  });
  A.register('promocoes', couponForm);

  A.register('configuracoes', { mount: function (el, sub) { if (sub) { methodForm.mount(el, sub); } else { settingsView(el); } } });
})();
