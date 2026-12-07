/* MOVA Administração · Páginas legais (Quem somos, Termos e responsabilidade, Política de privacidade).
   Cartão em Configurações. O texto é público em /legal.html?p=… e o administrador pode editá-lo quando quiser.
   Formato: «## Título» abre uma secção, «- item» faz uma lista e uma linha em branco separa parágrafos. */
(function () {
  'use strict';
  var A = window.MovaAdmin;
  if (!A) { return; }
  var esc = A.esc, api = A.api, toast = A.toast;
  var NAMES = { 'quem-somos': 'Quem somos', termos: 'Termos e responsabilidade', privacidade: 'Privacidade' };
  var ORDER = ['quem-somos', 'termos', 'privacidade'];
  var keep = 'termos';   // separador aberto (sobrevive a redesenhos do cartão)

  function alive(el) { return !!(el && document.body.contains(el)); }

  function mount(host) {
    if (!host) { return; }
    var rows = {};
    host.innerHTML = '<section class="card" aria-labelledby="h-legal"><div class="card-head"><div><h2 class="card-title" id="h-legal">Páginas legais</h2><p class="card-sub">A carregar…</p></div></div></section>';

    function draw() {
      var cur = rows[keep] || {};
      host.innerHTML = '<section class="card" aria-labelledby="h-legal"><div class="card-head"><div><h2 class="card-title" id="h-legal">Páginas legais</h2>' +
        '<p class="card-sub">«Quem somos», «Termos e responsabilidade» e «Política de privacidade». É o que o cliente lê na app (Perfil › Ajuda e ao criar conta). O texto-base é um ponto de partida: revê-o, ajusta-o e, antes de crescer, mostra-o a um(a) advogado(a).</p></div></div>' +
        '<div class="li-act" role="tablist" aria-label="Escolher a página" style="margin-bottom:12px;flex-wrap:wrap">' +
        ORDER.map(function (k) { return '<button class="mini" type="button" role="tab" data-tab="' + k + '" aria-selected="' + (k === keep ? 'true' : 'false') + '"' + (k === keep ? ' style="font-weight:800"' : '') + '>' + esc(NAMES[k]) + '</button>'; }).join('') + '</div>' +
        '<form class="form" id="lg-form" novalidate><div class="gate-error form-error" id="lg-error" role="alert" hidden></div>' +
        '<div class="fld full"><label class="gate-label" for="lg-title">Título</label><input class="gate-input" id="lg-title" type="text" maxlength="80" autocomplete="off" value="' + esc(cur.title || '') + '"></div>' +
        '<div class="fld full"><label class="gate-label" for="lg-body">Texto</label><textarea class="gate-input" id="lg-body" rows="22" maxlength="30000" spellcheck="true" style="min-height:320px;font-size:14px;line-height:1.5">' + esc(cur.body || '') + '</textarea>' +
        '<p class="fhint">Usa «## Título» para abrir uma secção e «- » no início da linha para listas. Deixa uma linha em branco entre parágrafos.</p></div>' +
        '<div class="form-actions"><button class="btn gate-btn-inline" type="submit" id="lg-save">Guardar</button>' +
        '<a class="btn btn-ghost" href="/legal.html?p=' + esc(keep) + '" target="_blank" rel="noopener">Ver a página</a></div></form></section>';

      host.querySelector('[role=tablist]').onclick = function (e) {
        var b = e.target.closest ? e.target.closest('[data-tab]') : null;
        if (!b) { return; }
        keep = b.getAttribute('data-tab');
        draw();
      };
      host.querySelector('#lg-form').onsubmit = function (e) {
        e.preventDefault();
        var title = host.querySelector('#lg-title').value.trim(), body = host.querySelector('#lg-body').value.trim();
        var err = host.querySelector('#lg-error'), btn = host.querySelector('#lg-save');
        if (title.length < 2 || title.length > 80) { err.textContent = 'O título tem de ter entre 2 e 80 letras.'; err.hidden = false; return; }
        if (!body) { err.textContent = 'O texto não pode ficar vazio.'; err.hidden = false; return; }
        err.hidden = true; btn.disabled = true; btn.textContent = 'A guardar…';
        api('PATCH', '/rest/v1/legal_pages?slug=eq.' + encodeURIComponent(keep), { body: { title: title, body: body }, prefer: 'return=representation' }).then(function (r) {
          if (!alive(host)) { return; }
          btn.disabled = false; btn.textContent = 'Guardar';
          if (!r.ok || !r.data || !r.data.length) { err.textContent = r.error || 'Não foi possível guardar. Tenta de novo.'; err.hidden = false; return; }
          rows[keep] = r.data[0];
          toast('Guardado. Os clientes já veem o texto novo.');
        });
      };
    }

    api('GET', '/rest/v1/legal_pages?select=slug,title,body,updated_at').then(function (r) {
      if (!alive(host)) { return; }
      if (!r.ok || !Array.isArray(r.data)) {
        host.innerHTML = '<section class="card"><h2 class="card-title">Páginas legais</h2><p class="card-sub">Não foi possível carregar. Atualiza a página.</p></section>';
        return;
      }
      r.data.forEach(function (x) { rows[x.slug] = x; });
      draw();
    });
  }
  window.MovaLegal = { mount: mount };
})();
