/* MOVA · Quem somos, Termos e responsabilidade, Política de privacidade.
   Mostra o texto que o administrador mantém em Configurações › Páginas legais. Leitura pública: não precisa de conta.
   Endereço: /legal.html?p=quem-somos | termos | privacidade. Formato do texto: «## Título», «- item», linha em branco entre parágrafos. */
(function () {
  'use strict';
  var G = window.MovaCustomer, app = document.getElementById('app');
  var ORDER = ['quem-somos', 'termos', 'privacidade'];
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function slug() {
    var m = /[?&]p=([a-z-]+)/.exec(window.location.search);
    return m && ORDER.indexOf(m[1]) > -1 ? m[1] : 'termos';
  }
  function fmt(body) {
    var out = '', ul = false;
    String(body || '').split(/\r?\n/).forEach(function (line) {
      var t = line.trim();
      if (!t) { if (ul) { out += '</ul>'; ul = false; } return; }
      if (t.indexOf('## ') === 0) { if (ul) { out += '</ul>'; ul = false; } out += '<h2>' + esc(t.slice(3)) + '</h2>'; }
      else if (t.indexOf('- ') === 0) { if (!ul) { out += '<ul>'; ul = true; } out += '<li>' + esc(t.slice(2)) + '</li>'; }
      else { if (ul) { out += '</ul>'; ul = false; } out += '<p>' + esc(t) + '</p>'; }
    });
    return out + (ul ? '</ul>' : '');
  }
  var MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  function day(iso) {
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.getDate() + ' de ' + MONTHS[d.getMonth()] + ' de ' + d.getFullYear();
  }
  function draw(rows) {
    var by = {};
    rows.forEach(function (r) { by[r.slug] = r; });
    var cur = by[slug()];
    if (!cur) { app.innerHTML = '<section class="card empty"><h2>Página em preparação</h2><p>Este texto ainda não está disponível.</p></section>'; return; }
    document.title = 'MOVA — ' + cur.title;
    document.getElementById('ttl').textContent = cur.title;
    var up = day(cur.updated_at);
    document.getElementById('upd').textContent = up ? 'Última atualização: ' + up : '';
    var links = ORDER.filter(function (k) { return k !== cur.slug && by[k]; }).map(function (k) {
      return '<a href="/legal.html?p=' + k + '">' + esc(by[k].title) + '</a>';
    }).join('');
    app.innerHTML = '<section class="card doc">' + fmt(cur.body) + '</section>' + (links ? '<section class="card"><h2>Ver também</h2><div class="others">' + links + '</div></section>' : '');
  }
  function load() {
    app.innerHTML = '<div class="spin">A carregar…</div>';
    G.api('GET', '/rest/v1/legal_pages?select=slug,title,body,updated_at&order=slug.asc', { anon: true }).then(function (r) {
      if (!r.ok) {
        app.innerHTML = '<section class="card empty"><h2>Não foi possível carregar</h2><p>Verifica a internet e tenta de novo.</p><button type="button" class="cta" id="retry">Tentar de novo</button></section>';
        document.getElementById('retry').onclick = load;
        return;
      }
      draw(Array.isArray(r.data) ? r.data : []);
    });
  }
  load();
})();
