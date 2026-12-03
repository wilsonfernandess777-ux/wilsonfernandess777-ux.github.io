/* MOVA · Festas e modo preto (site do cliente).
   Duas escolhas independentes:
   - FESTA (Natal, Aniversário…): escolhida no painel; muda as cores, mostra uma fita de boas-festas e efeitos leves no Início.
     Só fica ligada dentro das datas que o administrador marcar (se marcar); fora delas o site volta ao normal sozinho.
   - ASPETO (claro / escuro / automático): o administrador define o padrão; cada cliente pode escolher o seu (fica guardado no telemóvel).
   Corre logo no <head>, antes de o ecrã desenhar, por isso não há «pisca» de cores. A última configuração fica guardada
   no telemóvel e é atualizada em segundo plano a partir da tabela public.site_theme. */
(function () {
  'use strict';
  var KEY = 'mova.theme.v1', TS = 'mova.theme.t', AP = 'mova.appearance';
  var root = document.documentElement;
  var F = window.MOVA_FESTAS || { list: [], byId: {} };
  var DEF = { season: 'none', greeting: '', starts_on: null, ends_on: null, appearance: 'light', effects: true };

  function ls(k, v) {
    try {
      if (v === undefined) { return localStorage.getItem(k); }
      if (v === null) { localStorage.removeItem(k); } else { localStorage.setItem(k, v); }
    } catch (e) { /* sem armazenamento: tudo funciona na mesma */ }
    return null;
  }
  var cfg = (function () {
    try { var o = JSON.parse(ls(KEY) || 'null'); if (o && typeof o === 'object') { return Object.assign({}, DEF, o); } } catch (e) { /* cache estragada */ }
    return Object.assign({}, DEF);
  })();

  /* ---------- cores ---------- */
  function rgb(h) { h = String(h).replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function hex(a) { return '#' + a.map(function (x) { x = Math.max(0, Math.min(255, Math.round(x))); return (x < 16 ? '0' : '') + x.toString(16); }).join('').toUpperCase(); }
  function mix(a, b, t) { var x = rgb(a), y = rgb(b); return hex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]); }
  var VARS = ['--brand', '--brand-2', '--brand-3', '--brand-mid', '--brand-end', '--brand-hi', '--brand-hero', '--brand-d', '--brand-d2', '--brand-lit',
    '--brand-ink', '--brand-ink-2', '--tint-ink', '--brand-tint', '--brand-line', '--tint-2', '--tint-3', '--tint-4', '--tint-5',
    '--brand-rgb', '--brand-2-rgb', '--glow-rgb', '--deep-rgb', '--grad-hero', '--grad-promo', '--grad-cta', '--sh-cta'];

  /* ---------- estado ---------- */
  function today() { var d = new Date(); function p(n) { return (n < 10 ? '0' : '') + n; } return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }
  function season() {
    var f = F.byId[cfg.season];
    if (!f || cfg.season === 'none') { return null; }
    var t = today();
    if (cfg.starts_on && t < cfg.starts_on) { return null; }
    if (cfg.ends_on && t > cfg.ends_on) { return null; }
    return f;
  }
  function stored() { var v = ls(AP); return (v === 'light' || v === 'dark' || v === 'auto') ? v : null; }
  function choice() { return stored() || ((cfg.appearance === 'dark' || cfg.appearance === 'auto') ? cfg.appearance : 'light'); }
  function mq() { try { return window.matchMedia('(prefers-color-scheme: dark)'); } catch (e) { return null; } }
  function resolved() {
    var c = choice();
    if (c === 'auto') { var m = mq(); return m && m.matches ? 'dark' : 'light'; }
    return c;
  }

  /* ---------- aplicar ---------- */
  function setVars(f, dark) {
    var s = root.style, i;
    for (i = 0; i < VARS.length; i++) { s.removeProperty(VARS[i]); }
    if (!f) { return; }
    var dk = function (h) { return dark ? mix(h, '#0B0818', 0.38) : h; };
    var h0 = dk(f.hero[0]), h1 = dk(f.hero[1]), h2 = dk(f.hero[2]);
    var v = {
      '--brand': f.brand, '--brand-2': f.brand2, '--brand-3': f.brand3, '--brand-mid': h1, '--brand-end': f.cta[2], '--brand-hi': f.brand3,
      '--brand-hero': h0, '--brand-d': h0, '--brand-d2': h0, '--brand-lit': f.brand2,
      '--brand-ink': dark ? f.inkDark : f.ink, '--brand-ink-2': dark ? f.inkDark : f.ink, '--tint-ink': dark ? f.inkDark : f.ink,
      '--brand-tint': dark ? f.tintDark : f.tint, '--brand-line': dark ? mix(f.tintDark, '#FFFFFF', 0.14) : f.line,
      '--tint-4': dark ? mix(f.tintDark, '#FFFFFF', 0.1) : f.line,
      '--brand-rgb': rgb(f.brand).join(','), '--brand-2-rgb': rgb(f.brand2).join(','), '--glow-rgb': rgb(f.brand3).join(','), '--deep-rgb': rgb(h0).join(','),
      '--grad-hero': 'linear-gradient(160deg,' + h0 + ' 0%,' + h1 + ' 55%,' + h2 + ' 100%)',
      '--grad-promo': 'linear-gradient(115deg,' + h0 + ' 0%,' + h1 + ' 58%,' + h2 + ' 100%)',
      '--grad-cta': 'linear-gradient(135deg,' + f.cta[0] + ' 0%,' + f.cta[1] + ' 48%,' + f.cta[2] + ' 100%)',
      '--sh-cta': '0 10px 24px -6px rgba(' + rgb(f.brand).join(',') + ',.5),inset 0 1px 0 rgba(255,255,255,.28)'
    };
    v['--tint-2'] = v['--tint-3'] = v['--tint-5'] = dark ? mix(f.tintDark, '#0E0A1C', 0.45) : mix(f.tint, '#FFFFFF', 0.55);
    for (var k in v) { if (Object.prototype.hasOwnProperty.call(v, k)) { s.setProperty(k, v[k]); } }
  }
  function themeColor(f, dark) {
    var m = document.querySelector('meta[name="theme-color"]');
    if (!m) { return; }
    var c = f ? f.hero[0] : '#4318C9';
    if (dark) { c = mix(c, '#0B0818', f ? 0.38 : 0.55); }
    m.setAttribute('content', c);
  }
  var lastKey = '';
  function apply(force) {
    var f = season(), mode = resolved(), dark = mode === 'dark';
    root.setAttribute('data-appearance', mode);
    root.setAttribute('data-season', f ? f.id : 'none');
    var k = (f ? f.id : '-') + '|' + mode;
    if (force || k !== lastKey) { setVars(f, dark); themeColor(f, dark); lastKey = k; }
    fx();
    try { document.dispatchEvent(new CustomEvent('mova:theme', { detail: { season: f ? f.id : 'none', appearance: mode } })); } catch (e) { /* IE antigo */ }
  }

  /* ---------- efeitos leves (só no Início) ---------- */
  var HOME = /^\/(index\.html|Main\.dc\.html)?$/.test(location.pathname);
  function reduced() { try { return document.documentElement.classList.contains('lite') || window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }
  function fx() {
    var old = document.getElementById('mv-fx'), f = season();
    var want = HOME && f && cfg.effects !== false && !reduced() && f.fx && f.fx.length;
    if (!want) { if (old) { old.parentNode.removeChild(old); } return; }
    if (old && old.getAttribute('data-f') === f.id) { return; }
    if (old) { old.parentNode.removeChild(old); }
    if (!document.body) { document.addEventListener('DOMContentLoaded', function () { lastKey = ''; fx(); }); return; }
    var box = document.createElement('div'); box.id = 'mv-fx'; box.setAttribute('aria-hidden', 'true'); box.setAttribute('data-f', f.id);
    var n = window.innerWidth < 700 ? 12 : 20, i;
    for (i = 0; i < n; i++) {
      var p = document.createElement('i'), r = Math.random;
      p.textContent = f.fx[Math.floor(r() * f.fx.length)];
      p.style.cssText = 'left:' + (r() * 100).toFixed(1) + '%;font-size:' + (13 + r() * 14).toFixed(0) + 'px;animation-duration:' + (9 + r() * 10).toFixed(1) + 's;animation-delay:-' + (r() * 18).toFixed(1) + 's;--dx:' + ((r() - 0.5) * 90).toFixed(0) + 'px';
      box.appendChild(p);
    }
    document.body.appendChild(box);
  }

  /* ---------- atualizar a partir da base de dados ---------- */
  var fetching = false;
  function refresh(force) {
    var C = window.MOVA_CONFIG;
    if (fetching || !C || !C.supabaseUrl || !window.fetch) { return; }
    var t = Number(ls(TS) || 0);
    if (!force && Date.now() - t < 30000) { return; }
    fetching = true;
    fetch(C.supabaseUrl + '/rest/v1/site_theme?select=season,greeting,starts_on,ends_on,appearance,effects&limit=1', {
      headers: { apikey: C.supabaseKey, Authorization: 'Bearer ' + C.supabaseKey }, cache: 'no-store'
    }).then(function (r) { return r.ok ? r.json() : null; }).then(function (rows) {
      fetching = false;
      ls(TS, String(Date.now()));
      if (!rows || !rows.length) { return; }
      var n = Object.assign({}, DEF, rows[0]);
      if (JSON.stringify(n) === JSON.stringify(cfg)) { return; }
      cfg = n; ls(KEY, JSON.stringify(cfg)); apply(true);
    }).catch(function () { fetching = false; });
  }

  /* ---------- interface pública ---------- */
  window.MovaTheme = {
    choice: choice,
    stored: stored,
    resolved: resolved,
    set: function (c) { if (c === 'light' || c === 'dark' || c === 'auto') { ls(AP, c); apply(true); } },
    toggle: function () { this.set(resolved() === 'dark' ? 'light' : 'dark'); },
    season: function () { var f = season(); return f ? f.id : 'none'; },
    ribbon: function () {
      var f = season();
      return f ? { id: f.id, emoji: f.emoji, name: f.name, text: (cfg.greeting && String(cfg.greeting).trim()) || f.hello } : null;
    },
    apply: apply,
    refresh: refresh
  };

  apply(true);
  var m = mq();
  if (m) { var on = function () { if (choice() === 'auto') { apply(true); } }; if (m.addEventListener) { m.addEventListener('change', on); } else if (m.addListener) { m.addListener(on); } }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { refresh(false); } });
  window.addEventListener('storage', function (e) { if (e.key === AP || e.key === KEY) { try { var o = JSON.parse(ls(KEY) || 'null'); if (o) { cfg = Object.assign({}, DEF, o); } } catch (x) { /* ignora */ } apply(true); } });
  /* o endereço da base de dados vem de /config.js (carregado antes deste ficheiro) */
  if (window.MOVA_CONFIG) { refresh(false); } else { document.addEventListener('DOMContentLoaded', function () { refresh(false); }); }
})();
