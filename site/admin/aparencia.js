/* MOVA Administração · Festas e aparência.
   1) ASPETO do site: claro, escuro ou automático (padrão para quem ainda não escolheu; cada cliente pode mudar no telemóvel).
   2) FESTA: um botão por festa (Natal, Aniversário/Lançamento, Ano Novo…). Ao carregar, o site do cliente muda de cores,
      mostra uma fita de boas-festas no Início e (se quiseres) efeitos leves como neve ou confetes.
      Podes escrever a tua mensagem e marcar datas de início e fim: fora das datas o site volta ao normal sozinho.
   Tudo é guardado na tabela public.site_theme (uma só linha). Só o administrador altera; os clientes só leem. */
(function () {
  'use strict';
  var A = window.MovaAdmin;
  if (!A) { return; }
  var esc = A.esc, api = A.api, toast = A.toast;
  var FEST = (window.MOVA_FESTAS && window.MOVA_FESTAS.list) || [];
  var BY = (window.MOVA_FESTAS && window.MOVA_FESTAS.byId) || {};

  var LOOKS = [
    { id: 'light', label: 'Claro', hint: 'Fundo branco. É o aspeto de sempre.' },
    { id: 'dark', label: 'Escuro', hint: 'Fundo escuro (modo preto) para quem não é de ver muita luz.' },
    { id: 'auto', label: 'Automático', hint: 'Cada telemóvel escolhe: escuro de noite ou se o telemóvel estiver em modo escuro.' }
  ];

  function alive(el) { return !!(el && document.body.contains(el)); }
  function two(n) { return ('0' + n).slice(-2); }
  function todayIso() { var d = new Date(); return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }
  function dateText(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; }
  function hero(f) { return 'linear-gradient(135deg,' + f.hero[0] + ',' + f.hero[1] + ' 55%,' + f.hero[2] + ')'; }
  function cta(f) { return 'linear-gradient(135deg,' + f.cta[0] + ',' + f.cta[1] + ' 48%,' + f.cta[2] + ')'; }
  var PURPLE = 'linear-gradient(135deg,#4318C9,#5B2BE6 55%,#7C55EE)';
  var PURPLE_CTA = 'linear-gradient(135deg,#7C55EE,#5B2BE6 48%,#4A14C4)';

  function view(el) {
    var S = { row: null, busy: false, err: '' };
    el.innerHTML =
      '<div class="mod-head"><div><h2 class="mod-title">Festas e aparência</h2>' +
      '<p class="card-sub">Muda o site inteiro com um toque: festas (Natal, aniversário…) e modo preto. As mudanças aparecem aos clientes em segundos.</p></div></div>' +
      '<div id="ap-body"><p class="card-sub" role="status">A carregar…</p></div>';
    var body = el.querySelector('#ap-body');

    function status() {
      var r = S.row, f = r && BY[r.season];
      if (!f) { return { on: false, text: 'Sem festa. O site está com as cores normais da MOVA.' }; }
      var t = todayIso(), from = r.starts_on, to = r.ends_on;
      if (from && t < from) { return { on: false, text: f.emoji + ' ' + f.name + ' está marcada e começa a ' + dateText(from) + '. Até lá o site fica normal.' }; }
      if (to && t > to) { return { on: false, text: f.emoji + ' ' + f.name + ' já terminou a ' + dateText(to) + '. O site voltou ao normal.' }; }
      return { on: true, text: f.emoji + ' ' + f.name + ' está ativa agora' + (to ? ' (até ' + dateText(to) + ')' : '') + '.' };
    }

    function paint() {
      var r = S.row, f = r && BY[r.season], st = status();
      var look = r.appearance || 'light';
      body.innerHTML =
        '<div class="gate-error form-error" id="ap-err" role="alert"' + (S.err ? '' : ' hidden') + '>' + esc(S.err) + '</div>' +
        /* ---- aspeto ---- */
        '<section class="card" aria-labelledby="h-look"><div class="card-head"><h2 class="card-title" id="h-look">Aspeto do site</h2></div>' +
        '<p class="fhint" style="margin-top:0">É o aspeto que os clientes veem se ainda não escolheram o deles. Quem toca na lua/sol ou em «Aparência» no Perfil guarda a sua escolha no telemóvel.</p>' +
        '<div class="ap-looks" role="radiogroup" aria-label="Aspeto do site">' +
        LOOKS.map(function (l) {
          return '<button type="button" class="ap-look' + (look === l.id ? ' on' : '') + '" role="radio" aria-checked="' + (look === l.id) + '" data-look="' + l.id + '"' + (S.busy ? ' disabled' : '') + '>' +
            '<span class="ap-sw ap-sw-' + l.id + '" aria-hidden="true"></span><strong>' + l.label + '</strong><span>' + esc(l.hint) + '</span></button>';
        }).join('') + '</div></section>' +
        /* ---- festas ---- */
        '<section class="card" aria-labelledby="h-fest"><div class="card-head"><h2 class="card-title" id="h-fest">Festa</h2></div>' +
        '<p class="ap-status ' + (st.on ? 'on' : '') + '" role="status" aria-live="polite">' + esc(st.text) + '</p>' +
        '<div class="ap-festas" role="group" aria-label="Escolher a festa">' +
        '<button type="button" class="ap-fest' + (r.season === 'none' ? ' on' : '') + '" data-fest="none"' + (S.busy ? ' disabled' : '') + ' aria-pressed="' + (r.season === 'none') + '">' +
          '<span class="ap-fsw" style="background:' + PURPLE + '"><span aria-hidden="true">💜</span></span><strong>Sem festa</strong><span>Cores normais da MOVA</span></button>' +
        FEST.map(function (x) {
          return '<button type="button" class="ap-fest' + (r.season === x.id ? ' on' : '') + '" data-fest="' + x.id + '"' + (S.busy ? ' disabled' : '') + ' aria-pressed="' + (r.season === x.id) + '">' +
            '<span class="ap-fsw" style="background:' + hero(x) + '"><span aria-hidden="true">' + x.emoji + '</span></span><strong>' + esc(x.name) + '</strong><span>' + esc(x.when) + '</span></button>';
        }).join('') + '</div></section>' +
        /* ---- detalhes da festa ---- */
        (f ? '<section class="card" aria-labelledby="h-det"><div class="card-head"><h2 class="card-title" id="h-det">' + f.emoji + ' ' + esc(f.name) + ' — mensagem, datas e efeitos</h2></div>' +
          '<form class="form" id="ap-form" novalidate>' +
          '<div class="fld full"><label class="gate-label" for="ap-msg">Mensagem no ecrã inicial</label>' +
          '<input class="gate-input" id="ap-msg" type="text" maxlength="140" value="' + esc(r.greeting || '') + '" placeholder="' + esc(f.hello) + '" autocomplete="off">' +
          '<p class="fhint">Aparece numa fita no topo do Início. Se deixares vazio, usa: «' + esc(f.hello) + '»</p></div>' +
          '<div class="fld"><label class="gate-label" for="ap-from">Começa em (opcional)</label><input class="gate-input" id="ap-from" type="date" value="' + esc(r.starts_on || '') + '"></div>' +
          '<div class="fld"><label class="gate-label" for="ap-to">Termina em (opcional)</label><input class="gate-input" id="ap-to" type="date" value="' + esc(r.ends_on || '') + '"></div>' +
          '<div class="fld full"><p class="fhint" style="margin-top:0">Com datas, a festa liga e desliga sozinha (não precisas de voltar cá). Sem datas, fica ligada até a desligares.</p></div>' +
          '<div class="fld full"><label class="ap-check"><input type="checkbox" id="ap-fx"' + (r.effects !== false ? ' checked' : '') + '> <span>Efeitos leves no Início (' + esc((f.fx || []).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(' ')) + ' a cair). Desligam-se sozinhos em telemóveis com «reduzir movimento».</span></label></div>' +
          '<div class="form-actions full"><button class="btn btn-sm" type="submit" id="ap-save"' + (S.busy ? ' disabled' : '') + '>Guardar mensagem e datas</button>' +
          '<button class="btn btn-sm btn-ghost" type="button" id="ap-off"' + (S.busy ? ' disabled' : '') + '>Desligar a festa</button></div></form></section>' : '') +
        /* ---- pré-visualização ---- */
        '<section class="card" aria-labelledby="h-pre"><div class="card-head"><h2 class="card-title" id="h-pre">Pré-visualização</h2></div>' +
        '<div class="ap-pre" style="background:' + (f ? hero(f) : PURPLE) + '"><div class="ap-pre-top"><span class="ap-pre-logo">MOVA</span><span class="ap-pre-dots"><i></i><i></i></span></div>' +
        (f ? '<div class="ap-pre-fest"><span>' + f.emoji + '</span>' + esc((r.greeting && r.greeting.trim()) || f.hello) + '</div>' : '') +
        '<div class="ap-pre-search"></div><button type="button" class="ap-pre-btn" tabindex="-1" style="background:' + (f ? cta(f) : PURPLE_CTA) + '">Ver carrinho</button></div>' +
        '<p class="fhint">Exemplo simplificado do cabeçalho do site. Abre o site do cliente para ver tudo com as novas cores.</p></section>';

      body.querySelectorAll('[data-look]').forEach(function (b) { b.onclick = function () { save({ appearance: b.getAttribute('data-look') }, 'Aspeto guardado.'); }; });
      body.querySelectorAll('[data-fest]').forEach(function (b) {
        b.onclick = function () {
          var id = b.getAttribute('data-fest');
          if (id === 'none') { save({ season: 'none' }, 'Festa desligada. O site voltou ao normal.'); return; }
          var patch = { season: id };
          // ao mudar de festa, a mensagem escrita para a anterior sai (a nova usa a sua mensagem padrão)
          if (S.row.season !== id) { patch.greeting = null; }
          save(patch, (BY[id].emoji + ' ' + BY[id].name + ' ligada. O site já mudou.'));
        };
      });
      var off = body.querySelector('#ap-off');
      if (off) { off.onclick = function () { save({ season: 'none' }, 'Festa desligada. O site voltou ao normal.'); }; }
      var form = body.querySelector('#ap-form');
      if (form) {
        form.onsubmit = function (e) {
          e.preventDefault();
          var from = body.querySelector('#ap-from').value || null, to = body.querySelector('#ap-to').value || null;
          if (from && to && from > to) { S.err = 'A data de fim tem de ser depois da data de início.'; paint(); return; }
          var msg = body.querySelector('#ap-msg').value.trim();
          save({ greeting: msg || null, starts_on: from, ends_on: to, effects: body.querySelector('#ap-fx').checked }, 'Guardado.');
        };
      }
    }

    function save(patch, okMsg) {
      if (S.busy) { return; }
      S.busy = true; S.err = ''; paint();
      api('PATCH', '/rest/v1/site_theme?id=eq.true', { body: patch, prefer: 'return=representation' }).then(function (r) {
        if (!alive(body)) { return; }
        S.busy = false;
        if (r.ok && Array.isArray(r.data) && r.data[0]) {
          S.row = r.data[0]; paint(); toast(okMsg);
          // quem tem o site aberto neste navegador vê logo a mudança
          try { localStorage.removeItem('mova.theme.t'); } catch (e) { /* sem armazenamento */ }
        } else {
          S.err = r.error || 'Não foi possível guardar. Tenta de novo.'; paint();
        }
      });
    }

    api('GET', '/rest/v1/site_theme?select=season,greeting,starts_on,ends_on,appearance,effects&limit=1').then(function (r) {
      if (!alive(body)) { return; }
      var row = r.ok && Array.isArray(r.data) && r.data[0];
      if (!row) {
        body.innerHTML = '<div class="empty"><p>' + esc(r.error || 'Ainda não foi possível carregar as festas.') + '</p></div>';
        return;
      }
      S.row = row; paint();
    });
  }

  A.register('aparencia', { mount: function (el) { view(el); } });
})();
