/* MOVA Administração · módulos de gestão (ligados ao Supabase pela ponte window.MovaAdmin).
   Categorias, Lojas, Produtos e menus, Encomendas e Entregadores.
   Regras:
   - Nada se apaga. As listas só ativam/desativam (a base de dados guarda tudo).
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
  function isId(s) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s)); }
  function phoneOk(s) { var d = String(s).replace(/[\s()+-]/g, ''); return /^\d{9,15}$/.test(d); }
  function telHref(s) { return 'tel:' + String(s).replace(/[^\d+]/g, ''); }

  /* Slug livre: "burger-house", "burger-house-2", … (o slug é o endereço estável da loja/categoria). */
  function freeSlug(table, base) {
    return api('GET', '/rest/v1/' + table + '?select=slug&slug=like.' + encodeURIComponent(base + '*') + '&limit=300').then(function (r) {
      var taken = {}, i;
      ((r.ok && r.data) || []).forEach(function (x) { taken[x.slug] = 1; });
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
        '<button type="button" class="mini" data-img-clear="' + f.key + '"' + (st.path ? '' : ' hidden') + '>Remover imagem</button>' +
        '<p class="fhint">JPG, PNG ou WebP. É reduzida automaticamente antes de enviar.</p></div></div></div>';
    }
    lab = '<label class="gate-label" for="' + id + '">' + esc(f.label) + req + '</label>';
    if (f.type === 'textarea') {
      body = '<textarea class="gate-input ta" id="' + id + '" rows="3" maxlength="' + (f.max || 600) + '"' + descr + '>' + esc(v == null ? '' : v) + '</textarea>';
    } else if (f.type === 'select') {
      body = '<select class="gate-input" id="' + id + '"' + descr + '>' + optionsHtml(f, v) + '</select>';
    } else {
      var mode = f.type === 'money' ? ' inputmode="decimal"' : (f.type === 'whole' ? ' inputmode="numeric"' : (f.type === 'tel' ? ' inputmode="tel" autocomplete="off"' : ''));
      body = '<input class="gate-input" id="' + id + '" type="' + (f.type === 'tel' ? 'tel' : 'text') + '"' + mode + ' maxlength="' + (f.max || 120) + '"' +
        (f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : '') + ' value="' + esc(v == null ? '' : v) + '"' + descr + '>';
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
      if (f.type === 'money') { v = parseMoney(raw); if (isNaN(v)) { fail(f, 'Escreve um valor válido em «' + f.label + '» (por exemplo 2500).'); } vals[f.key] = v; return; }
      if (f.type === 'whole') { v = parseWhole(raw); if (isNaN(v)) { fail(f, 'Em «' + f.label + '» escreve só um número inteiro (por exemplo 30).'); } vals[f.key] = v; return; }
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
        '<button class="mini" type="button" data-toggle="' + it.id + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(on ? t.on : t.off) + '</button></div></li>';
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
      el.innerHTML = backLink('#' + cfg.route, 'Voltar a ' + cfg.title.toLowerCase()) +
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
      form.addEventListener('input', function (e) { if (e.target && e.target.removeAttribute) { e.target.removeAttribute('aria-invalid'); } });
      form.addEventListener('change', function (e) { if (e.target && e.target.removeAttribute) { e.target.removeAttribute('aria-invalid'); } });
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
        var folder = cfg.imageFolder || cfg.route, base = slugify(v.name || cfg.singular);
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
          var slugP = (!item && cfg.slug) ? freeSlug(cfg.table, slugify(vv.name)).then(function (s) { payload.slug = s; }) : Promise.resolve();
          return slugP.then(function () {
            return item ? api('PATCH', '/rest/v1/' + cfg.table + '?id=eq.' + encodeURIComponent(item.id), { body: payload, prefer: 'return=representation' })
              : api('POST', '/rest/v1/' + cfg.table, { body: payload, prefer: 'return=representation' });
          });
        }).then(function (r) {
          if (!r.ok || !r.data || !r.data.length) { stop(r.error || 'Não foi possível guardar (sem permissão ou o registo já não existe).'); return; }
          toast(item ? 'Alterações guardadas.' : cfg.createdMsg);
          if (cfg.afterSave) { cfg.afterSave(r.data[0]); }
          A.go(cfg.route);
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
    route: 'categorias', table: 'categories', title: 'Categorias', sub: 'Agrupam as lojas no marketplace (restaurantes, farmácias…).', singular: 'categoria',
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
    defaults: function (d) { return { glyph: 'dots', tone: 'night', sort_order: d.next, is_active: true }; },
    fields: function () {
      return [
        { key: 'name', label: 'Nome da categoria', type: 'text', required: true, max: 60, placeholder: 'Ex.: Restaurantes', full: true },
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
    route: 'lojas', table: 'stores', title: 'Lojas', sub: 'Lojas e restaurantes que vendem na MOVA.', singular: 'loja', formSub: 'Os campos com * são obrigatórios.',
    newLabel: 'Adicionar loja', createdMsg: 'Loja adicionada.', slug: true, imageFolder: 'stores',
    listPath: function () { return '/rest/v1/stores?select=*,categories(name)&order=created_at.desc&limit=500'; },
    search: function (s) { return s.name + ' ' + (s.kind || '') + ' ' + ((s.categories && s.categories.name) || '') + ' ' + (s.address || ''); },
    toggle: { key: 'is_active', on: 'Desativar', off: 'Ativar' },
    empty: { icon: 'store', title: 'Ainda não há lojas', text: 'Adiciona a primeira loja ou restaurante. Depois podes criar os produtos e o menu dela.' },
    renderItem: function (s) {
      var tags = tag(s.is_active ? 'Ativa' : 'Inativa', s.is_active ? 'ok' : 'off') + (s.is_verified ? tag('Verificada', 'brand') : '') + (s.is_popular ? tag('Popular') : '') + (s.is_recommended ? tag('Recomendada') : '');
      var bits = [s.kind, s.categories && s.categories.name, s.delivery_fee > 0 ? 'Entrega ' + kz(s.delivery_fee) : 'Entrega grátis'].filter(Boolean).map(esc);
      return { thumb: thumb(s.logo_path, s.tone), title: s.name, meta: bits.join(' · '), tags: tags };
    },
    prepare: function () {
      return api('GET', '/rest/v1/categories?select=id,name&order=sort_order.asc,name.asc').then(function (r) { return { cats: (r.ok && r.data) || [] }; });
    },
    defaults: function () { return { glyph: 'utensils', tone: 'grill', delivery_fee: 0, is_active: true, is_verified: false, is_popular: false, is_recommended: false }; },
    fields: function (d) {
      return [
        { key: 'name', label: 'Nome da loja', type: 'text', required: true, max: 80, placeholder: 'Ex.: Burger House', full: true, group: 'Informação' },
        { key: 'category_id', label: 'Categoria', type: 'select', blank: '— Sem categoria —', options: d.cats.map(function (c) { return [c.id, c.name]; }),
          hint: d.cats.length ? '' : 'Ainda não há categorias. <a href="#categorias/novo">Cria uma categoria</a> primeiro.' },
        { key: 'kind', label: 'Tipo de loja', type: 'text', max: 60, placeholder: 'Ex.: Hambúrgueres' },
        { key: 'description', label: 'Descrição', type: 'textarea', max: 400, full: true },
        { key: 'address', label: 'Morada', type: 'text', max: 160, placeholder: 'Rua, bairro, Huambo' },
        { key: 'phone', label: 'Telefone', type: 'tel', max: 30, placeholder: '923 000 000' },
        { key: 'hours_text', label: 'Horário', type: 'text', max: 80, placeholder: 'Ex.: Aberto até às 23:00', full: true },
        { key: 'delivery_fee', label: 'Taxa de entrega (Kz)', type: 'money', required: true, hint: 'Escreve 0 para entrega grátis.', group: 'Entrega', full: true },
        { key: 'eta_min_minutes', label: 'Tempo mínimo (min)', type: 'whole', placeholder: '25' },
        { key: 'eta_max_minutes', label: 'Tempo máximo (min)', type: 'whole', placeholder: '35' },
        { key: 'tone', label: 'Cor do cartão', type: 'select', options: TONES, group: 'Aparência' },
        { key: 'glyph', label: 'Ícone', type: 'select', options: GLYPHS },
        { key: 'logo_path', label: 'Logótipo', type: 'image', maxSide: 600, tone: 'grill' },
        { key: 'cover_path', label: 'Imagem de capa', type: 'image', maxSide: 1400, tone: 'grill' },
        { key: 'is_active', label: 'Loja ativa (visível para os clientes)', type: 'check', group: 'Estado' },
        { key: 'is_verified', label: 'Loja verificada', type: 'check' },
        { key: 'is_popular', label: 'Mostrar como popular', type: 'check' },
        { key: 'is_recommended', label: 'Mostrar como recomendada', type: 'check' }
      ];
    },
    validate: function (v) {
      if (v.eta_min_minutes != null && v.eta_max_minutes != null && v.eta_max_minutes < v.eta_min_minutes) { return { error: 'O tempo máximo tem de ser igual ou maior que o mínimo.', field: 'eta_max_minutes' }; }
      return null;
    }
  }));

  /* ---------------------------------------------------------------- Produtos e menus */
  var PS = { store: '' }; /* loja escolhida no filtro da lista */
  A.register('produtos-e-menus', makeModule({
    route: 'produtos-e-menus', table: 'products', title: 'Produtos e menus', sub: 'Produtos de cada loja, organizados por secções do menu.', singular: 'produto', formSub: 'Os campos com * são obrigatórios.',
    newLabel: 'Adicionar produto', createdMsg: 'Produto adicionado.', imageFolder: 'products',
    hasFilter: function () { return !!PS.store; },
    listPrepare: function () {
      return api('GET', '/rest/v1/stores?select=id,name&order=name.asc&limit=500').then(function (r) { PS.stores = (r.ok && r.data) || []; });
    },
    listPath: function () {
      return '/rest/v1/products?select=*,stores(name),menu_sections(name)&order=created_at.desc&limit=1000' + (PS.store ? '&store_id=eq.' + encodeURIComponent(PS.store) : '');
    },
    toolbar: function () {
      return '<select class="gate-input" id="pf-store" aria-label="Filtrar por loja"><option value="">Todas as lojas</option>' +
        (PS.stores || []).map(function (s) { return '<option value="' + esc(s.id) + '"' + (s.id === PS.store ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('') + '</select>';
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
      return api('GET', '/rest/v1/stores?select=id,name,is_active&order=name.asc&limit=500').then(function (r) {
        var stores = (r.ok && r.data) || [], sid = item ? item.store_id : (PS.store || (stores[0] && stores[0].id) || '');
        var secP = sid ? api('GET', '/rest/v1/menu_sections?select=id,name&store_id=eq.' + encodeURIComponent(sid) + '&order=sort_order.asc,name.asc') : Promise.resolve({ ok: true, data: [] });
        return secP.then(function (s) { return { stores: stores, sections: (s.ok && s.data) || [], store: sid }; });
      });
    },
    defaults: function (d) { return { store_id: d.store, glyph: 'burger', tone: 'grill', sort_order: 0, is_available: true, is_popular: false, is_featured: false }; },
    fields: function (d) {
      return [
        { key: 'store_id', label: 'Loja', type: 'select', required: true, options: d.stores.map(function (s) { return [s.id, s.name + (s.is_active ? '' : ' (inativa)')]; }), full: true, group: 'Produto',
          hint: d.stores.length ? '' : 'Ainda não há lojas. <a href="#lojas/novo">Adiciona uma loja</a> primeiro.' },
        { key: 'name', label: 'Nome do produto', type: 'text', required: true, max: 100, placeholder: 'Ex.: Hambúrguer Clássico', full: true },
        { key: 'section_id', label: 'Secção do menu', type: 'select', blank: '— Sem secção —', options: d.sections.map(function (s) { return [s.id, s.name]; }).concat([['__new', '＋ Nova secção…']]) },
        { key: 'new_section', label: 'Nome da nova secção', type: 'text', max: 60, placeholder: 'Ex.: Combos', hidden: true, skip: true },
        { key: 'description', label: 'Descrição', type: 'textarea', max: 400, full: true },
        { key: 'price', label: 'Preço (Kz)', type: 'money', required: true, placeholder: '5000', group: 'Preço' },
        { key: 'old_price', label: 'Preço antigo (Kz)', type: 'money', hint: 'Opcional. Se preencheres, aparece riscado (tem de ser maior que o preço).' },
        { key: 'tone', label: 'Cor do cartão', type: 'select', options: TONES, group: 'Aparência' },
        { key: 'glyph', label: 'Ícone', type: 'select', options: GLYPHS },
        { key: 'image_path', label: 'Imagem do produto', type: 'image', maxSide: 1000, tone: 'grill' },
        { key: 'sort_order', label: 'Ordem no menu', type: 'whole', hint: 'Números menores aparecem primeiro.', group: 'Estado' },
        { key: 'is_available', label: 'Disponível para encomendar', type: 'check' },
        { key: 'is_popular', label: 'Mostrar como popular', type: 'check' },
        { key: 'is_featured', label: 'Mostrar em destaque', type: 'check' }
      ];
    },
    afterRender: function (form, data) {
      var storeSel = form.querySelector('#f-store_id'), secSel = form.querySelector('#f-section_id'), newWrap = form.querySelector('[data-fld="new_section"]');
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
    payload: function (p) { if (p.sort_order == null) { p.sort_order = 0; } return p; },
    afterSave: function (row) { PS.store = row.store_id; }
  }));

  /* ---------------------------------------------------------------- Entregadores */
  A.register('entregadores', makeModule({
    route: 'entregadores', table: 'couriers', title: 'Entregadores', sub: 'Quem faz as entregas da MOVA.', singular: 'entregador', formSub: 'Os campos com * são obrigatórios.',
    newLabel: 'Cadastrar entregador', createdMsg: 'Entregador cadastrado.',
    listPath: function () { return '/rest/v1/couriers?select=*&order=created_at.desc&limit=500'; },
    search: function (c) { return c.full_name + ' ' + (c.phone || '') + ' ' + (c.vehicle || ''); },
    toggle: { key: 'is_active', on: 'Desativar', off: 'Ativar' },
    empty: { icon: 'bike', title: 'Ainda não há entregadores', text: 'Cadastra o primeiro entregador. Depois podes atribuí-lo às encomendas.' },
    renderItem: function (c) {
      var initials = c.full_name.split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0); }).join('').toUpperCase();
      var meta = [c.vehicle ? esc(c.vehicle) : '', c.phone ? '<a href="' + telHref(c.phone) + '">' + esc(c.phone) + '</a>' : ''].filter(Boolean).join(' · ') || 'Sem contacto';
      return { thumb: '<span class="thumb thumb-ini" aria-hidden="true">' + esc(initials) + '</span>', title: c.full_name, meta: meta, tags: tag(c.is_active ? 'Ativo' : 'Inativo', c.is_active ? 'ok' : 'off') };
    },
    prepare: function () { return Promise.resolve({}); },
    defaults: function () { return { vehicle: 'Mota', is_active: true }; },
    fields: function () {
      return [
        { key: 'full_name', label: 'Nome completo', type: 'text', required: true, max: 80, full: true },
        { key: 'phone', label: 'Telemóvel', type: 'tel', required: true, max: 30, placeholder: '923 000 000' },
        { key: 'vehicle', label: 'Veículo', type: 'select', options: VEHICLES },
        { key: 'is_active', label: 'Entregador ativo (pode receber encomendas)', type: 'check' }
      ];
    }
  }));

  /* ---------------------------------------------------------------- Encomendas */
  var ORDER_ST = { pending: ['pend', 'Pendente'], preparing: ['prep', 'Em preparação'], on_the_way: ['way', 'A caminho'], delivered: ['done', 'Entregue'], cancelled: ['cancel', 'Cancelada'] };
  var NEXT = { pending: { to: 'preparing', label: 'Confirmar e preparar' }, preparing: { to: 'on_the_way', label: 'Saiu para entrega' }, on_the_way: { to: 'delivered', label: 'Marcar como entregue' } };
  var FILTERS = [['', 'Todas'], ['pending', 'Pendentes'], ['preparing', 'Em preparação'], ['on_the_way', 'A caminho'], ['delivered', 'Entregues'], ['cancelled', 'Canceladas']];
  var PAY_STATUS = { pending: 'Pagamento pendente', confirmed: 'Pagamento confirmado', rejected: 'Pagamento recusado' };
  var PAY_METHOD = { cash: 'Dinheiro na entrega', transfer: 'Transferência bancária', bank_transfer: 'Transferência bancária', multicaixa: 'Multicaixa Express', express: 'Multicaixa Express' };
  var OF = { status: '' };

  function orderChip(st) { var s = ORDER_ST[st] || ORDER_ST.pending; return '<span class="chip st-' + s[0] + '">' + s[1] + '</span>'; }
  function one(x) { return Array.isArray(x) ? x[0] : x; }

  function ordersList(el) {
    el.innerHTML = head('Encomendas', 'Pedidos feitos pelos clientes. Abre uma encomenda para ver os detalhes e mudar o estado.') + loadingHtml();
    api('GET', '/rest/v1/orders?select=id,code,status,total,created_at,customers(full_name,email,phone),stores(name),couriers(full_name)&order=created_at.desc&limit=200' + (OF.status ? '&status=eq.' + OF.status : '')).then(function (r) {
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
          var c = o.customers || {}, who = c.full_name || c.email || 'Cliente';
          return '<li><a class="li li-link li-order" href="#encomendas/' + esc(o.id) + '"><div class="li-body"><div class="li-title">' + esc(o.code) + ' · ' + esc((o.stores && o.stores.name) || 'Loja') + '</div>' +
            '<div class="li-meta">' + esc(who) + ' · ' + esc(fmtDate(o.created_at)) + (o.couriers ? ' · Entregador: ' + esc(o.couriers.full_name) : '') + '</div></div>' +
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
      api('GET', '/rest/v1/orders?select=*,customers(full_name,email,phone,address),stores(name,phone),couriers(full_name,phone),order_items(*),payments(*)&id=eq.' + encodeURIComponent(id)),
      api('GET', '/rest/v1/couriers?select=id,full_name,is_active&order=full_name.asc&limit=300')
    ]).then(function (res) {
      if (!alive(el)) { return; }
      var r = res[0], cr = res[1];
      if (!r.ok) { showError(el, r.error || 'Não foi possível carregar a encomenda.', function () { orderDetail(el, id); }); return; }
      var o = r.data && r.data[0];
      if (!o) { el.innerHTML = backLink('#encomendas', 'Voltar às encomendas') + emptyCard('info', 'Encomenda não encontrada', 'Esta encomenda não existe ou não tens acesso a ela.'); return; }
      drawOrder(el, o, (cr.ok && cr.data) || []);
    });
  }

  function drawOrder(el, o, couriers) {
    var c = o.customers || {}, pay = one(o.payments), items = o.order_items || [], next = NEXT[o.status], closed = !next;
    var copts = '<option value="">— Sem entregador —</option>' + couriers.filter(function (x) { return x.is_active || x.id === o.courier_id; }).map(function (x) {
      return '<option value="' + esc(x.id) + '"' + (x.id === o.courier_id ? ' selected' : '') + '>' + esc(x.full_name) + (x.is_active ? '' : ' (inativo)') + '</option>';
    }).join('');
    var lines = items.length ? '<ul class="items">' + items.map(function (it) {
      return '<li><div><div class="it-name">' + esc(it.quantity) + '× ' + esc(it.product_name) + '</div>' +
        (it.options_summary ? '<div class="it-note">' + esc(it.options_summary) + '</div>' : '') + (it.note ? '<div class="it-note">Nota: ' + esc(it.note) + '</div>' : '') + '</div>' +
        '<div class="num it-val">' + kz(Number(it.unit_price) * Number(it.quantity)) + '</div></li>';
    }).join('') + '</ul>' : '<p class="muted">Esta encomenda não tem artigos registados.</p>';
    var payHtml = pay ? '<div class="kv"><span>Método</span><strong>' + esc(PAY_METHOD[pay.method] || pay.method || '—') + '</strong></div>' +
      '<div class="kv"><span>Valor</span><strong class="num">' + kz(pay.amount) + '</strong></div>' +
      '<div class="kv"><span>Estado</span><strong>' + esc(PAY_STATUS[pay.status] || pay.status) + '</strong></div>' +
      (pay.proof_path ? '<div class="kv"><span>Comprovativo</span><strong>Enviado pelo cliente</strong></div>' : '') +
      '<p class="fhint">Só consulta. A confirmação de pagamentos fica para uma etapa própria.</p>' : '<p class="muted">Sem pagamento registado.</p>';
    var actions = closed ? '<p class="muted">Esta encomenda está ' + (o.status === 'delivered' ? 'entregue' : 'cancelada') + ' e já não pode mudar de estado.</p>' :
      '<div class="gate-error form-error" id="o-error" role="alert" hidden></div>' +
      '<label class="gate-label" for="o-courier">Entregador</label><select class="gate-input" id="o-courier">' + copts + '</select>' +
      '<div class="o-actions"><button class="btn btn-sm" type="button" id="o-next">' + esc(next.label) + '</button>' +
      '<button class="btn btn-sm btn-ghost" type="button" id="o-courier-save">Guardar entregador</button>' +
      '<button class="btn btn-sm btn-danger" type="button" id="o-cancel">Cancelar encomenda</button></div>' +
      '<div class="o-confirm" id="o-confirm" hidden><p>Cancelar esta encomenda? O cliente deixa de poder acompanhá-la como ativa. Os dados ficam guardados.</p>' +
      '<div class="o-actions"><button class="btn btn-sm btn-danger" type="button" id="o-cancel-yes">Sim, cancelar</button><button class="btn btn-sm btn-ghost" type="button" id="o-cancel-no">Não</button></div></div>';

    el.innerHTML = backLink('#encomendas', 'Voltar às encomendas') +
      '<section class="card" aria-labelledby="h-o"><div class="card-head"><div><h2 class="card-title" id="h-o">Encomenda ' + esc(o.code) + '</h2><p class="card-sub">' + esc(fmtDate(o.created_at)) + '</p></div>' + orderChip(o.status) + '</div>' +
      '<div class="dgrid"><div><h3 class="sec">Cliente</h3><div class="kv"><span>Nome</span><strong>' + esc(c.full_name || '—') + '</strong></div>' +
      '<div class="kv"><span>Gmail</span><strong>' + esc(c.email || '—') + '</strong></div>' +
      '<div class="kv"><span>Telemóvel</span><strong>' + (c.phone ? '<a href="' + telHref(c.phone) + '">' + esc(c.phone) + '</a>' : '—') + '</strong></div>' +
      '<div class="kv"><span>Entregar em</span><strong>' + esc(o.delivery_address || c.address || '—') + '</strong></div>' + (o.notes ? '<div class="kv"><span>Notas</span><strong>' + esc(o.notes) + '</strong></div>' : '') + '</div>' +
      '<div><h3 class="sec">Loja</h3><div class="kv"><span>Nome</span><strong>' + esc((o.stores && o.stores.name) || '—') + '</strong></div>' +
      '<div class="kv"><span>Telefone</span><strong>' + ((o.stores && o.stores.phone) ? '<a href="' + telHref(o.stores.phone) + '">' + esc(o.stores.phone) + '</a>' : '—') + '</strong></div>' +
      '<h3 class="sec">Pagamento</h3>' + payHtml + '</div></div></section>' +
      '<section class="card" aria-labelledby="h-it"><div class="card-head"><h2 class="card-title" id="h-it">Artigos</h2></div>' + lines +
      '<div class="totals"><div class="kv"><span>Subtotal</span><strong class="num">' + kz(o.subtotal) + '</strong></div><div class="kv"><span>Entrega</span><strong class="num">' + kz(o.delivery_fee) + '</strong></div>' +
      '<div class="kv kv-total"><span>Total</span><strong class="num">' + kz(o.total) + '</strong></div></div></section>' +
      '<section class="card" aria-labelledby="h-st"><div class="card-head"><h2 class="card-title" id="h-st">Estado e entrega</h2></div>' + actions + '</section>';

    if (closed) { return; }
    var errBox = el.querySelector('#o-error'), btns = all(el, '.o-actions button');
    function busy(on) { btns.forEach(function (b) { b.disabled = on; }); }
    function fail(msg) { busy(false); errBox.textContent = msg; errBox.hidden = false; errBox.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    function patch(body, okMsg) {
      busy(true); errBox.hidden = true;
      api('PATCH', '/rest/v1/orders?id=eq.' + encodeURIComponent(o.id), { body: body, prefer: 'return=representation' }).then(function (r) {
        if (!alive(el)) { return; }
        if (!r.ok || !r.data || !r.data.length) { fail(r.error || 'Não foi possível alterar a encomenda (sem permissão ou já não existe).'); return; }
        toast(okMsg); orderDetail(el, o.id);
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

  A.register('encomendas', { mount: function (el, sub) { if (sub) { orderDetail(el, sub); } else { ordersList(el); } } });
})();
