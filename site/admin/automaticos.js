/* MOVA Administração · Automáticos.
   1) AVISOS AUTOMÁTICOS: interruptores para os avisos que a MOVA envia sozinha (novidades de lojas e produtos, mudança de festa,
      novo cliente e nova avaliação para o administrador). Ficam guardados em public.auto_settings (uma só linha).
      Os avisos de compra e de pagamento são sempre automáticos e não têm interruptor.
   0) AVISOS NO TELEMÓVEL (admin/avisos.js) e E-MAIL POR GMAIL (função send-email): o administrador liga este aparelho para receber cada nova
      encomenda no ecrã e guarda o Gmail + a palavra-passe de aplicação do Google (que vai cifrada para o Vault, nunca volta ao navegador).
   2) AVISOS PROGRAMADOS: o administrador escreve o texto, escolhe a hora (hora de Luanda), os dias da semana e quem recebe.
      Em public.scheduled_notifications. Um relógio do Supabase (pg_cron, de minuto a minuto) envia-os à hora, uma vez por dia,
      dentro da app e no ecrã do telemóvel de quem ativou as notificações. */
(function () {
  'use strict';
  var A = window.MovaAdmin;
  if (!A) { return; }
  var esc = A.esc, ic = A.ic, api = A.api, toast = A.toast;

  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var AUDIENCES = [
    { id: 'all', label: 'Todos os clientes' },
    { id: 'new', label: 'Quem ainda não comprou' },
    { id: 'inactive', label: 'Quem não compra há 30 dias' },
    { id: 'top', label: 'Melhores clientes (20)' },
    { id: 'one', label: 'Um cliente' }
  ];
  var AUD_LABEL = {};
  AUDIENCES.forEach(function (a) { AUD_LABEL[a.id] = a.label; });
  var DAYS = [[1, 'Seg'], [2, 'Ter'], [3, 'Qua'], [4, 'Qui'], [5, 'Sex'], [6, 'Sáb'], [7, 'Dom']];
  // Modelos para começar depressa. O texto é só um ponto de partida: o administrador escreve o que quiser.
  var TEMPLATES = [
    { name: 'Pequeno-almoço', time: '07:00', title: 'Bom dia! Já tomaste o pequeno-almoço?', body: 'Pede o teu pequeno-almoço na MOVA e recebe em casa.' },
    { name: 'Almoço', time: '12:00', title: 'Bateu aquela fome?', body: 'Hora de almoço! Pede na MOVA e recebe em casa.' },
    { name: 'Lanche', time: '16:00', title: 'Que tal um lanche?', body: 'Pede o teu lanche na MOVA. Tudo perto. Tudo chega.' },
    { name: 'Jantar', time: '20:00', title: 'Hora de jantar!', body: 'Bateu aquela fome? Pede o jantar na MOVA e recebe em casa.' }
  ];

  function alive(el) { return !!(el && document.body.contains(el)); }
  function two(n) { return ('0' + n).slice(-2); }
  function clean(q) { return String(q || '').replace(/[*%,()\\]/g, ' ').trim().slice(0, 40); }
  function custTitle(c) { return (c.full_name || c.phone || 'Cliente') + (c.full_name && c.phone ? ' · ' + c.phone : ''); }
  function hhmm(t) { return String(t || '').slice(0, 5); }
  /* Hora e dia de hoje em Luanda (independente do fuso do computador do administrador). */
  function luanda() {
    try {
      var p = {};
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Luanda', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
      return { date: p.year + '-' + p.month + '-' + p.day, time: p.hour + ':' + p.minute };
    } catch (e) {
      var d = new Date(Date.now() + 3600000);   // Luanda = UTC+1, sem horário de verão
      return { date: d.toISOString().slice(0, 10), time: two(d.getUTCHours()) + ':' + two(d.getUTCMinutes()) };
    }
  }
  function daysText(days) {
    var d = (days || []).slice().sort();
    if (d.length === 7) { return 'Todos os dias'; }
    if (d.join() === '1,2,3,4,5') { return 'Segunda a sexta'; }
    if (d.join() === '6,7') { return 'Fim de semana'; }
    return d.map(function (n) { return DAYS[n - 1] ? DAYS[n - 1][1] : ''; }).join(', ');
  }
  function ago(iso) {
    var m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (isNaN(m)) { return ''; }
    if (m < 1) { return 'agora mesmo'; }
    if (m < 60) { return 'há ' + m + ' min'; }
    return 'há ' + Math.round(m / 60) + ' h';
  }
  function whenText(r) {
    if (!r.last_run_at) { return 'Ainda não foi enviado.'; }
    var d = new Date(r.last_run_at), t = luanda().date;
    var when = r.last_run_on === t ? 'Hoje' : (two(d.getDate()) + '/' + two(d.getMonth() + 1));
    return 'Último envio: ' + when + ' às ' + two(d.getHours()) + ':' + two(d.getMinutes()) + (r.last_error ? ' — não enviado: ' + r.last_error : ' · ' + (r.last_recipients || 0) + (r.last_recipients === 1 ? ' cliente' : ' clientes'));
  }

  function view(el) {
    var S = { set: null, list: null, err: '', editing: null, f: null, busy: false, count: null, confirmDel: '', log: [], devices: null, pushMsg: null, mailMsg: null, mailEdit: false, mailBusy: false, mailDel: false };
    var stores = null, cTimer = null, pTimer = null, countSeq = 0;

    el.innerHTML =
      '<div class="mod-head"><div><h2 class="mod-title">Automáticos</h2>' +
      '<p class="card-sub">O que a MOVA avisa sozinha e os avisos que tu programas por hora (pequeno-almoço, almoço, jantar…).</p></div></div>' +
      '<div id="au-wrap"><p class="card-sub" role="status">A carregar…</p></div>';
    var body = el.querySelector('#au-wrap');

    /* ---------- dados ---------- */
    function load() {
      Promise.all([
        api('GET', '/rest/v1/auto_settings?select=news_enabled,season_enabled,admin_extra_enabled,push_daily_cap,last_run_at,last_error,mail_user,email_admin_enabled,email_customers_enabled,email_confirm_signup,mail_tested_at,mail_transport&limit=1'),
        api('GET', '/rest/v1/scheduled_notifications?select=*&order=send_time.asc,name.asc&limit=100'),
        api('GET', '/rest/v1/email_log?select=id,to_email,subject,status,error,created_at&order=created_at.desc&limit=5'),
        A.push ? A.push.devices() : Promise.resolve(null),
        api('POST', '/rest/v1/rpc/admin_mail_methods', { body: {} })
      ]).then(function (rs) {
        if (!alive(body)) { return; }
        var a = rs[0], b = rs[1];
        S.log = rs[2] && rs[2].ok && Array.isArray(rs[2].data) ? rs[2].data : [];
        S.devices = typeof rs[3] === 'number' ? rs[3] : null;
        S.methods = rs[4] && rs[4].ok && rs[4].data && typeof rs[4].data === 'object' ? rs[4].data : null;
        if (!a.ok || !Array.isArray(a.data) || !a.data[0]) { body.innerHTML = '<div class="empty"><p>' + esc(a.error || 'Não foi possível carregar os avisos automáticos.') + '</p></div>'; return; }
        S.set = a.data[0];
        S.list = b.ok && Array.isArray(b.data) ? b.data : [];
        S.err = b.ok ? '' : (b.error || 'Não foi possível carregar os avisos programados.');
        paint();
      });
    }

    function syncGm(c) {
      if (c.getAttribute('data-set') !== 'email_confirm_signup') { return; }
      var on = c.checked, tag = body.querySelector('#au-gm-tag'), txt = body.querySelector('#au-gm-txt');
      body.querySelectorAll('[data-set="email_confirm_signup"]').forEach(function (o) { o.checked = on; });
      if (tag) { tag.textContent = on ? 'Com Gmail' : 'Sem Gmail'; tag.className = 'tag ' + (on ? 'tag-ok' : 'tag-off'); }
      if (txt) { txt.textContent = (on ? 'Ligado: quem cria conta escreve o Gmail e confirma-o com um código.' : 'Desligado: qualquer pessoa cria conta só com o número de telemóvel e a palavra-passe, sem Gmail.') + ' Podes mudar com um clique, quando quiseres.'; }
    }
    function saveSetting(key, value) {
      var patch = {}; patch[key] = value; patch.updated_at = new Date().toISOString();
      S.set[key] = value;
      api('PATCH', '/rest/v1/auto_settings?id=eq.true', { body: patch, prefer: 'return=minimal' }).then(function (r) {
        if (!alive(body)) { return; }
        if (r.ok) { toast(value ? 'Ligado.' : 'Desligado.'); } else { S.set[key] = !value; S.err = r.error || 'Não foi possível guardar.'; paint(); }
      });
    }

    function saveCap(n) {
      var old = S.set.push_daily_cap; S.set.push_daily_cap = n;
      api('PATCH', '/rest/v1/auto_settings?id=eq.true', { body: { push_daily_cap: n, updated_at: new Date().toISOString() }, prefer: 'return=minimal' }).then(function (r) {
        if (!alive(body)) { return; }
        if (r.ok) { toast('Guardado: no máximo ' + n + (n === 1 ? ' aviso' : ' avisos') + ' de oferta por dia.'); } else { S.set.push_daily_cap = old; S.err = r.error || 'Não foi possível guardar.'; paint(); }
      });
    }
    function capHtml() {
      var cur = S.set.push_daily_cap || 3, opts = [1, 2, 3, 4, 5, 8, 10];
      if (opts.indexOf(cur) < 0) { opts.push(cur); opts.sort(function (x, y) { return x - y; }); }
      return '<div class="au-cap"><label for="au-cap"><strong>Máximo de avisos de oferta por dia</strong><br><span class="fhint" style="margin:0">No ecrã do telemóvel de cada cliente (novidades, festa, avisos programados e cupões). Passado o limite, o aviso fica só dentro da app e o telemóvel não toca. Avisos de encomenda e pagamento nunca são limitados.</span></label>' +
        '<select class="gate-input" id="au-cap" data-cap>' + opts.map(function (n) { return '<option value="' + n + '"' + (n === cur ? ' selected' : '') + '>' + n + (n === 1 ? ' aviso por dia' : ' avisos por dia') + '</option>'; }).join('') + '</select></div>';
    }

    /* ---------- desenho ---------- */
    function clockLine() {
      var s = S.set;
      if (!s.last_run_at) { return '<p class="au-clock au-bad" role="status">O relógio automático ainda não correu. Se isto continuar, avisa-me.</p>'; }
      var late = Date.now() - new Date(s.last_run_at).getTime() > 12 * 60000;
      return '<p class="au-clock ' + (late || s.last_error ? 'au-bad' : 'au-ok') + '" role="status">' +
        (late ? 'O relógio automático parece parado (última verificação ' + ago(s.last_run_at) + '). Os avisos programados não saem até voltar.' :
          'Relógio automático a funcionar (última verificação ' + ago(s.last_run_at) + ').') +
        (s.last_error ? ' Erro: ' + esc(s.last_error) : '') + '</p>';
    }
    function check(key, title, text) {
      return '<label class="ap-check au-row"><input type="checkbox" data-set="' + key + '"' + (S.set[key] ? ' checked' : '') + '> <span><strong>' + title + '</strong><br><span class="fhint" style="margin:0">' + text + '</span></span></label>';
    }
    function itemHtml(r) {
      var inactive = !r.is_active;
      return '<li class="au-item' + (inactive ? ' au-off' : '') + '"><div class="au-time">' + esc(hhmm(r.send_time)) + '</div><div class="au-main">' +
        '<div class="au-name"><strong>' + esc(r.name) + '</strong> <span class="tag ' + (inactive ? 'tag-off' : 'tag-ok') + '">' + (inactive ? 'Pausado' : 'Ativo') + '</span></div>' +
        '<div class="au-msg">“' + esc(r.title) + '”</div>' +
        '<div class="fhint" style="margin:2px 0 0">' + esc(daysText(r.days)) + ' · ' + esc(AUD_LABEL[r.audience] || r.audience) + '</div>' +
        '<div class="fhint" style="margin:2px 0 0">' + esc(whenText(r)) + '</div>' +
        '<div class="au-actions"><button class="mini" type="button" data-edit="' + esc(r.id) + '">Editar</button>' +
        '<button class="mini" type="button" data-toggle="' + esc(r.id) + '">' + (inactive ? 'Ativar' : 'Pausar') + '</button>' +
        '<button class="mini' + (S.confirmDel === r.id ? ' au-del' : '') + '" type="button" data-del="' + esc(r.id) + '">' + (S.confirmDel === r.id ? 'Toca outra vez para eliminar' : 'Eliminar') + '</button></div>' +
        '</div></li>';
    }
    function paint() {
      var s = S.set;
      body.innerHTML =
        '<div class="gate-error form-error" role="alert"' + (S.err ? '' : ' hidden') + '>' + esc(S.err) + '</div>' + clockLine() +
        '<section class="card" aria-labelledby="h-gm"><div class="card-head"><h2 class="card-title" id="h-gm">Criar conta: com ou sem Gmail</h2>' +
        '<span class="tag ' + (s.email_confirm_signup ? 'tag-ok' : 'tag-off') + '" id="au-gm-tag">' + (s.email_confirm_signup ? 'Com Gmail' : 'Sem Gmail') + '</span></div>' +
        '<label class="ap-check au-row"><input type="checkbox" data-set="email_confirm_signup" id="au-gm"' + (s.email_confirm_signup ? ' checked' : '') + '> <span><strong>Pedir o Gmail e um código a quem cria conta</strong><br>' +
        '<span class="fhint" id="au-gm-txt" style="margin:0">' + (s.email_confirm_signup ? 'Ligado: quem cria conta escreve o Gmail e confirma-o com um código.' : 'Desligado: qualquer pessoa cria conta só com o número de telemóvel e a palavra-passe, sem Gmail.') + ' Podes mudar com um clique, quando quiseres.</span></span></label>' +
        (s.mail_user ? '' : '<p class="fhint">Para ligar, primeiro guarda o teu Gmail aqui em baixo («E-mail por Gmail») e envia o e-mail de teste.</p>') + '</section>' +
        '<div id="au-push"></div><div id="au-mail"></div>' +
        '<section class="card" aria-labelledby="h-auto"><div class="card-head"><h2 class="card-title" id="h-auto">Avisos automáticos</h2></div>' +
        '<p class="fhint" style="margin-top:0">Estes avisos saem sozinhos, na app e no ecrã do telemóvel de quem ativou as notificações. Os clientes nunca recebem novidades nem avisos de festa entre as 21h e as 7h.</p>' +
        '<div class="au-checks">' +
        check('news_enabled', 'Loja nova e produto novo (para os clientes)', 'Quando acrescentas uma loja ou produtos, os clientes recebem o aviso 10 minutos depois de acabares de editar. Vários de uma vez saem num só aviso. Tocar abre a loja ou o produto.') +
        check('season_enabled', 'Mudança de festa do site (para os clientes)', 'Quando ligas uma festa em «Festas e aparência» (Natal, Dia da Mulher…), os clientes recebem uma só vez a tua mensagem da festa.') +
        check('admin_extra_enabled', 'Novo cliente e nova avaliação (para ti)', 'Recebes um aviso no sino do painel e no telemóvel quando alguém cria conta ou avalia uma loja.') +
        '</div>' + capHtml() +
        '<h3 class="au-sub">Sempre ligados</h3><ul class="au-fixed">' +
        '<li><strong>Para ti:</strong> nova encomenda, comprovativo recebido, pagamento recebido (o que aprovaste) e quando o cliente confirma ou diz que não recebeu.</li>' +
        '<li><strong>Para o cliente:</strong> compra registada, comprovativo enviado, pagamento confirmado ou recusado, encomenda a ser preparada, a caminho e entregue.</li>' +
        '<li><strong>E-mail:</strong> os avisos de encomenda e pagamento seguem também por Gmail, se ligares o cartão «E-mail por Gmail» acima.</li>' +
        '<li><strong>Cupões:</strong> ao criar um cupão, a caixa «Avisar agora» avisa os clientes escolhidos (ou todos).</li></ul></section>' +
        '<section class="card" aria-labelledby="h-prog"><div class="card-head"><h2 class="card-title" id="h-prog">Avisos programados</h2>' +
        '<button class="btn btn-sm" type="button" id="au-new">' + ic('bell', 16) + ' Novo aviso programado</button></div>' +
        '<p class="fhint" style="margin-top:0">Tu escreves o texto e escolhes a hora (hora de Luanda), os dias e quem recebe. Sai uma vez por dia à hora marcada.</p>' +
        (S.list.length ? '<ul class="au-list">' + S.list.map(itemHtml).join('') + '</ul>' :
          '<div class="empty"><h3>Ainda não programaste nenhum aviso</h3><p>Começa por um modelo: pequeno-almoço às 7h, almoço às 12h ou jantar às 20h.</p></div>') +
        '</section>' +
        '<div id="au-form"></div>';

      body.querySelectorAll('[data-set]').forEach(function (c) { c.onchange = function () { saveSetting(c.getAttribute('data-set'), c.checked); syncGm(c); }; });
      var capSel = body.querySelector('#au-cap'); if (capSel) { capSel.onchange = function () { saveCap(parseInt(capSel.value, 10)); }; }
      body.querySelector('#au-new').onclick = function () { openForm(null); };
      body.querySelectorAll('[data-edit]').forEach(function (b) { b.onclick = function () { openForm(b.getAttribute('data-edit')); }; });
      body.querySelectorAll('[data-toggle]').forEach(function (b) { b.onclick = function () { toggle(b.getAttribute('data-toggle')); }; });
      body.querySelectorAll('[data-del]').forEach(function (b) {
        b.onclick = function () {
          var id = b.getAttribute('data-del');
          if (S.confirmDel !== id) { S.confirmDel = id; paint(); window.setTimeout(function () { if (S.confirmDel === id) { S.confirmDel = ''; if (alive(body) && !S.editing) { paint(); } } }, 4000); return; }
          remove(id);
        };
      });
      paintPush(); paintMail();
      if (S.editing) { paintForm(); }
    }


    /* ---------- avisos no telemóvel ---------- */
    function msgHtml(m) { return m ? '<p class="ps-msg ' + (m.ok ? 'ok' : 'bad') + '" role="status">' + esc(m.text) + '</p>' : ''; }
    function refreshDevices() {
      if (!A.push) { return; }
      A.push.devices().then(function (n) { if (!alive(body)) { return; } S.devices = n; paintPush(); });
    }
    function paintPush() {
      var host = body.querySelector('#au-push');
      if (!host) { return; }
      if (!A.push) { host.innerHTML = ''; return; }
      var st = A.push.state(), line = '', actions = '', help = '';
      if (st === 'on') {
        line = '<span class="tag tag-ok">Ligado neste aparelho</span>';
        actions = '<button class="btn btn-sm" type="button" id="ps-test">' + ic('bell', 16) + ' Enviar aviso de teste</button><button class="mini" type="button" id="ps-off">Desligar neste aparelho</button>';
      } else if (st === 'ios-install') {
        line = '<span class="tag tag-off">Falta um passo no iPhone</span>';
        help = 'A Apple só deixa receber avisos numa app adicionada ao Ecrã principal. Toca em Partilhar (o quadrado com a seta), depois em «Adicionar ao ecrã principal», abre o painel por esse ícone e volta a esta página.';
      } else if (st === 'blocked') {
        line = '<span class="tag tag-off">Bloqueado neste navegador</span>';
        help = 'Toca no cadeado ao lado do endereço (ou nas definições do site), muda «Notificações» para «Permitir» e recarrega a página.';
      } else if (st === 'no') {
        line = '<span class="tag tag-off">Não disponível neste navegador</span>';
        help = 'Este navegador não mostra avisos no ecrã. Usa o Chrome no Android ou no computador, ou o Safari no iPhone com o painel no Ecrã principal.';
      } else {
        line = '<span class="tag tag-off">Desligado neste aparelho</span>';
        actions = '<button class="btn btn-sm" type="button" id="ps-on">' + ic('bell', 16) + ' Ativar neste telemóvel</button>';
      }
      var dev = S.devices === null ? '' : (S.devices === 0
        ? '<p class="ps-msg bad" role="status">Neste momento nenhum aparelho recebe os avisos de encomendas no ecrã. Ativa pelo menos um (o telemóvel que tens sempre contigo).</p>'
        : '<p class="fhint" style="margin:8px 0 0">Aparelhos que recebem os avisos da tua conta: <strong>' + S.devices + '</strong>.</p>');
      host.innerHTML = '<section class="card" aria-labelledby="h-ps"><div class="card-head"><h2 class="card-title" id="h-ps">Avisos de encomendas no telemóvel</h2></div>' +
        '<p class="fhint" style="margin-top:0">Quando chega uma nova encomenda, um comprovativo ou um pagamento, o telemóvel toca com um aviso, mesmo com o painel fechado. Podes ativar em mais do que um aparelho (por exemplo, telemóvel e computador).</p>' +
        '<div class="ps-line">' + line + '</div>' + (help ? '<p class="fhint" style="margin:0">' + esc(help) + '</p>' : '') +
        (actions ? '<div class="ps-actions">' + actions + '</div>' : '') + msgHtml(S.pushMsg) + dev + '</section>';
      var on = host.querySelector('#ps-on'), test = host.querySelector('#ps-test'), off = host.querySelector('#ps-off');
      if (on) {
        on.onclick = function () {
          on.disabled = true; on.textContent = 'A ativar…'; S.pushMsg = null;
          A.push.enable().then(function (r) {
            if (!alive(body)) { return; }
            if (r.ok) { S.pushMsg = { ok: true, text: 'Ligado! Enviei um aviso de teste: deve aparecer no ecrã em poucos segundos.' }; A.push.test(); }
            else { S.pushMsg = { ok: false, text: r.error || 'Não foi possível ativar. Tenta de novo.' }; }
            paintPush(); refreshDevices();
          });
        };
      }
      if (test) {
        test.onclick = function () {
          test.disabled = true; S.pushMsg = null;
          A.push.test().then(function (r) {
            if (!alive(body)) { return; }
            S.pushMsg = r.ok ? { ok: true, text: 'Enviei um aviso de teste. Se não aparecer no ecrã em alguns segundos, toca em «Desligar neste aparelho» e ativa outra vez.' } : { ok: false, text: r.error };
            paintPush();
          });
        };
      }
      if (off) {
        off.onclick = function () {
          off.disabled = true;
          A.push.disable().then(function () { if (!alive(body)) { return; } S.pushMsg = { ok: true, text: 'Este aparelho deixou de receber os avisos de encomendas.' }; paintPush(); refreshDevices(); });
        };
      }
    }
    if (A.push) { A.push.onChange(function () { if (alive(body)) { paintPush(); } }); }

    /* ---------- e-mail por Gmail ---------- */
    function when(iso) {
      var d = new Date(iso); if (isNaN(d.getTime())) { return ''; }
      var today = new Date(), same = d.toDateString() === today.toDateString();
      return (same ? 'hoje' : two(d.getDate()) + '/' + two(d.getMonth() + 1)) + ' às ' + two(d.getHours()) + ':' + two(d.getMinutes());
    }
    function mailSteps() {
      return '<ol class="ps-steps">' +
        '<li>Entra na tua conta Google em <a href="https://myaccount.google.com/security" target="_blank" rel="noopener noreferrer">myaccount.google.com/security</a> e liga a <strong>Verificação em 2 passos</strong> (se já estiver ligada, passa ao próximo).</li>' +
        '<li>Abre <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">myaccount.google.com/apppasswords</a>. Se a página não abrir, é porque a verificação em 2 passos ainda não está ligada.</li>' +
        '<li>Em «Nome da aplicação» escreve <strong>MOVA</strong> e toca em <strong>Criar</strong>.</li>' +
        '<li>O Google mostra <strong>16 letras</strong> (em 4 grupos). Copia-as e cola aqui em baixo, com o teu Gmail, e toca em <strong>Guardar e enviar teste</strong>.</li></ol>' +
        '<p class="fhint">Esta palavra-passe <strong>não é a do teu Gmail</strong>: é uma chave só para a MOVA, que podes apagar quando quiseres na mesma página do Google. Fica guardada cifrada no servidor e nunca volta a aparecer aqui.</p>';
    }
    /* Segundo método: um pequeno script do Google (Apps Script) na conta Gmail do dono, sem palavra-passe de aplicação.
       O segredo é criado aqui, vai dentro do código que o dono cola no Google e é guardado cifrado no servidor. */
    function scriptSecret() {
      if (S.scriptSecret) { return S.scriptSecret; }
      var v = '';
      try { v = window.sessionStorage.getItem('mova_mail_secret') || ''; } catch (e) { v = ''; }
      if (!/^[A-Za-z0-9]{24}$/.test(v)) {
        var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', a = new Uint8Array(24);
        window.crypto.getRandomValues(a); v = '';
        for (var i = 0; i < 24; i++) { v += abc.charAt(a[i] % abc.length); }
        try { window.sessionStorage.setItem('mova_mail_secret', v); } catch (e2) { /* sem armazenamento: vale só nesta página */ }
      }
      S.scriptSecret = v; return v;
    }
    function dropScriptSecret() { S.scriptSecret = null; try { window.sessionStorage.removeItem('mova_mail_secret'); } catch (e) { /* nada */ } }
    function scriptCode(secret) {
      return '// Script da MOVA: envia os e-mails da loja a partir deste Gmail.\n' +
        'var SEGREDO = \'' + secret + '\';\n\n' +
        'function doPost(e) {\n' +
        '  var saida = function (o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); };\n' +
        '  try {\n' +
        '    var d = JSON.parse(e.postData.contents);\n' +
        '    if (d.secret !== SEGREDO) { return saida({ ok: false, error: \'secret\' }); }\n' +
        '    var lista = d.mails || [], res = [];\n' +
        '    for (var i = 0; i < lista.length && i < 100; i++) {\n' +
        '      try {\n' +
        '        var m = lista[i];\n' +
        '        MailApp.sendEmail({ to: m.to, subject: m.subject, body: m.text, htmlBody: m.html, name: d.name || \'MOVA\' });\n' +
        '        res.push({ ok: true });\n' +
        '      } catch (err) { res.push({ ok: false, error: String(err).slice(0, 150) }); }\n' +
        '    }\n' +
        '    return saida({ ok: true, results: res, quota: MailApp.getRemainingDailyQuota() });\n' +
        '  } catch (err) { return saida({ ok: false, error: \'erro\' }); }\n' +
        '}\n\n' +
        'function doGet() { return ContentService.createTextOutput(\'Script da MOVA ativo.\'); }\n';
    }
    function scriptBox(open) {
      var s = S.set, sec = scriptSecret();
      return '<details id="ml-sbox"' + (open ? ' open' : '') + ' style="margin:0 0 16px"><summary style="cursor:pointer;font-weight:800;font-size:14px;padding:6px 0">Não consegues a palavra-passe de aplicação? Usa este método (sem palavra-passe)</summary>' +
        '<ol class="ps-steps">' +
        '<li>Abre <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener noreferrer">script.google.com</a> com o teu Gmail e toca em <strong>Novo projeto</strong>.</li>' +
        '<li>Apaga o que lá está, toca em <strong>Copiar código</strong> aqui em baixo e cola-o no editor. Guarda (ícone do disquete).</li>' +
        '<li>Toca em <strong>Implementar › Nova implementação</strong>. No tipo escolhe <strong>Aplicação Web</strong>; em «Executar como» põe <strong>Eu</strong>; em «Quem tem acesso» põe <strong>Qualquer pessoa</strong>. Toca em <strong>Implementar</strong>.</li>' +
        '<li>O Google pede autorização: <strong>Autorizar acesso</strong> › escolhe a tua conta › <strong>Avançadas</strong> › <strong>Aceder a (o teu projeto)</strong> › <strong>Permitir</strong>. O aviso de «não seguro» é normal: o script é teu.</li>' +
        '<li>Copia o <strong>URL da aplicação Web</strong> (termina em <strong>/exec</strong>), cola-o aqui em baixo e toca em <strong>Guardar e enviar teste</strong>.</li></ol>' +
        '<p class="fhint">Este editor do Google funciona melhor num computador. No telemóvel, abre o menu do navegador e escolhe «Site para computador». Por este método o Gmail envia até cerca de 100 e-mails por dia.</p>' +
        '<div class="ps-actions"><button class="mini" type="button" id="ml-scopy">Copiar código</button></div>' +
        '<textarea id="ml-code" class="gate-input" readonly rows="9" spellcheck="false" aria-label="Código do script do Google" style="width:100%;height:auto;min-height:170px;margin:8px 0 12px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;line-height:1.45">' + esc(scriptCode(sec)) + '</textarea>' +
        '<form class="form" id="ml-sform" novalidate autocomplete="off">' +
        '<div class="fld full"><label class="gate-label" for="ml-suser">O teu Gmail</label><input class="gate-input" id="ml-suser" type="email" inputmode="email" autocomplete="off" maxlength="80" placeholder="exemplo@gmail.com" value="' + esc(S.mailSUser != null ? S.mailSUser : (s.mail_user || '')) + '"></div>' +
        '<div class="fld full"><label class="gate-label" for="ml-surl">URL da aplicação Web (termina em /exec)</label><input class="gate-input" id="ml-surl" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="300" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(S.mailSUrl || '') + '"></div>' +
        '<div class="form-actions"><button class="btn btn-sm" type="submit" id="ml-ssave"' + (S.mailBusy ? ' disabled' : '') + '>' + (S.mailBusy ? 'A guardar e a testar…' : 'Guardar e enviar teste') + '</button></div></form>' +
        '<p class="fhint">O código leva um segredo só desta loja: sem ele, ninguém consegue usar o teu script para enviar e-mails. Fica guardado cifrado no servidor e nunca volta a aparecer aqui depois de o teste correr bem.</p></details>';
    }
    function mName(t) { return t === 'script' ? 'Script do Google' : 'Palavra-passe de aplicação'; }
    function otherOf(s) {
      var main = s.mail_transport === 'script' ? 'script' : 'smtp', other = main === 'script' ? 'smtp' : 'script';
      return S.methods && S.methods[other] ? other : null;
    }
    function methodTags(s) {
      var main = s.mail_transport === 'script' ? 'script' : 'smtp', other = otherOf(s);
      return '<span class="tag tag-off">' + (other ? 'Principal: ' : '') + esc(mName(main)) + '</span>' + (other ? '<span class="tag tag-off">Reserva: ' + esc(mName(other)) + '</span>' : '');
    }
    function paintMail() {
      var host = body.querySelector('#au-mail');
      if (!host) { return; }
      var s = S.set, configured = !!s.mail_user, form = !configured || S.mailEdit, html;
      html = '<section class="card" aria-labelledby="h-mail"><div class="card-head"><h2 class="card-title" id="h-mail">E-mail por Gmail</h2>' +
        '<span class="tag ' + (configured ? 'tag-ok' : 'tag-off') + '">' + (configured ? 'Gmail guardado' : 'Ainda não ligado') + '</span></div>' +
        '<p class="fhint" style="margin-top:0">A MOVA envia por Gmail: <strong>a ti</strong> — nova encomenda, comprovativo e pagamento recebido; <strong>aos clientes que confirmaram o e-mail</strong> — compra registada, pagamento, a caminho e entregue; e o <strong>código de confirmação</strong> de 6 números quando um cliente guarda o e-mail. Ofertas e novidades nunca vão por e-mail. Com a palavra-passe de aplicação o Gmail deixa enviar cerca de 500 e-mails por dia; com o método do script do Google, cerca de 100.</p>';
      if (configured && !form) {
        html += '<div class="ps-line"><strong>' + esc(s.mail_user) + '</strong>' + methodTags(s) +
          (s.mail_tested_at ? '<span class="tag tag-ok">Testado ' + esc(when(s.mail_tested_at)) + '</span>' : '<span class="tag tag-off">Ainda não testado</span>') + '</div>' +
          '<div class="au-checks">' +
          check('email_admin_enabled', 'Receber por e-mail os avisos de encomendas (para ti)', 'Nova encomenda, comprovativo recebido, pagamento recebido e «não recebi», no teu Gmail de entrada no painel.') +
          check('email_customers_enabled', 'Enviar e-mails aos clientes com e-mail confirmado', 'Compra registada, pagamento confirmado ou recusado, a preparar, a caminho, entregue e cancelada.') +
          check('email_confirm_signup', 'Pedir o Gmail e um código a quem cria conta', 'Quem cria conta escreve o Gmail e confirma-o com um código antes de entrar. Só fica ativo depois de o e-mail de teste ter corrido bem. Se o Gmail falhar um dia, desliga aqui e ninguém fica impedido de comprar.') +
          '</div><div class="ps-actions"><button class="btn btn-sm" type="button" id="ml-test"' + (S.mailBusy ? ' disabled' : '') + '>Enviar e-mail de teste</button>' +
          (otherOf(s) ? '<button class="mini" type="button" id="ml-swap">Usar «' + esc(mName(otherOf(s))) + '» como principal</button>' : '') +
          '<button class="mini" type="button" id="ml-edit">' + (otherOf(s) ? 'Trocar Gmail ou método' : 'Juntar outro método (reserva)') + '</button>' +
          '<button class="mini' + (S.mailDel ? ' au-del' : '') + '" type="button" id="ml-del">' + (S.mailDel ? 'Toca outra vez para remover' : 'Remover') + '</button></div>';
      } else {
        html += scriptBox(!configured || !!(S.methods && !S.methods.script)) + '<h3 class="au-sub">Ou com a palavra-passe de aplicação do Google</h3><p class="fhint" style="margin-top:0">Podes ter os dois métodos guardados: o principal envia primeiro e, se falhar ou o limite do dia acabar, a MOVA envia pelo outro.</p>' + (configured ? '' : mailSteps()) +
          '<form class="form" id="ml-form" novalidate autocomplete="off">' +
          '<div class="fld full"><label class="gate-label" for="ml-user">O teu Gmail</label><input class="gate-input" id="ml-user" type="email" inputmode="email" autocomplete="off" maxlength="80" placeholder="exemplo@gmail.com" value="' + esc(s.mail_user || '') + '"></div>' +
          '<div class="fld full"><label class="gate-label" for="ml-pass">Palavra-passe de aplicação (16 letras)</label><input class="gate-input" id="ml-pass" type="password" autocomplete="new-password" autocapitalize="off" spellcheck="false" maxlength="40" placeholder="abcd efgh ijkl mnop"></div>' +
          '<div class="form-actions"><button class="btn btn-sm" type="submit" id="ml-save"' + (S.mailBusy ? ' disabled' : '') + '>' + (S.mailBusy ? 'A guardar e a testar…' : 'Guardar e enviar teste') + '</button>' +
          (configured ? '<button class="btn btn-sm btn-ghost" type="button" id="ml-cancel">Cancelar</button>' : '') + '</div></form>' +
          (configured ? '<details style="margin-top:10px"><summary class="fhint" style="cursor:pointer">Como obter a palavra-passe de aplicação</summary>' + mailSteps() + '</details>' : '');
      }
      html += msgHtml(S.mailMsg);
      if (configured && !form) {
        html += '<h3 class="au-sub">Últimos e-mails</h3>' + (S.log.length ? '<ul class="ps-log">' + S.log.map(function (r) {
          return '<li><span class="tag ' + (r.status === 'sent' ? 'tag-ok' : 'tag-off') + '">' + (r.status === 'sent' ? 'Enviado' : 'Falhou') + '</span><span>' + esc(r.to_email) + '</span><span class="when">' + esc(when(r.created_at)) + '</span>' +
            (r.status === 'failed' && r.error ? '<span style="color:var(--bad-ink)">' + esc(r.error) + '</span>' : '<span class="fhint" style="margin:0">' + esc(r.subject) + '</span>') + '</li>';
        }).join('') + '</ul>' : '<p class="fhint" style="margin:0">Ainda não foi enviado nenhum e-mail.</p>');
      }
      host.innerHTML = html + '</section>';

      host.querySelectorAll('[data-set]').forEach(function (c) { c.onchange = function () { saveSetting(c.getAttribute('data-set'), c.checked); syncGm(c); }; });
      var sw = host.querySelector('#ml-swap');
      if (sw) {
        sw.onclick = function () {
          var to = otherOf(S.set); if (!to) { return; }
          sw.disabled = true;
          api('POST', '/rest/v1/rpc/admin_set_mail_transport', { body: { p_transport: to } }).then(function (r) {
            if (!alive(body)) { return; }
            var d3 = r.ok ? r.data : null;
            if (d3 && d3.ok) { S.set.mail_transport = to; S.mailMsg = { ok: true, text: 'Agora o método principal é: ' + mName(to) + '. O outro fica de reserva. Toca em «Enviar e-mail de teste» para confirmar.' }; }
            else { S.mailMsg = { ok: false, text: (d3 && d3.error) || r.error || 'Não foi possível mudar o método.' }; }
            paintMail();
          });
        };
      }
      var t = host.querySelector('#ml-test'), e = host.querySelector('#ml-edit'), d = host.querySelector('#ml-del'), f = host.querySelector('#ml-form'), c = host.querySelector('#ml-cancel');
      if (t) { t.onclick = function () { sendTest(false); }; }
      if (e) { e.onclick = function () { S.mailEdit = true; S.mailMsg = null; S.mailDel = false; paintMail(); }; }
      if (c) { c.onclick = function () { S.mailEdit = false; S.mailMsg = null; paintMail(); }; }
      if (d) {
        d.onclick = function () {
          if (!S.mailDel) { S.mailDel = true; paintMail(); window.setTimeout(function () { if (S.mailDel) { S.mailDel = false; if (alive(body)) { paintMail(); } } }, 4000); return; }
          S.mailDel = false;
          api('POST', '/rest/v1/rpc/admin_clear_mail', { body: {} }).then(function (r) {
            if (!alive(body)) { return; }
            if (r.ok) { S.set.mail_user = null; S.set.mail_tested_at = null; S.set.mail_transport = 'smtp'; S.methods = { smtp: false, script: false }; S.mailEdit = false; dropScriptSecret(); S.mailSUrl = ''; S.mailMsg = { ok: true, text: 'Gmail removido. A palavra-passe e o script foram apagados do servidor.' }; }
            else { S.mailMsg = { ok: false, text: r.error || 'Não foi possível remover.' }; }
            paintMail();
          });
        };
      }
      if (f) {
        f.onsubmit = function (ev) {
          ev.preventDefault();
          var user = host.querySelector('#ml-user').value.trim().toLowerCase(), pass = host.querySelector('#ml-pass').value.replace(/\s+/g, '').toLowerCase();
          function bad(text) { S.mailMsg = { ok: false, text: text }; paintMail(); }
          if (!/^[a-z0-9._%+-]+@(gmail|googlemail)\.com$/.test(user)) { return bad('Escreve o teu Gmail completo (termina em @gmail.com).'); }
          if (pass && !/^[a-z]{16}$/.test(pass)) { return bad('A palavra-passe de aplicação tem 16 letras (o Google mostra-as em 4 grupos de 4). Copia-a de novo.'); }
          if (!pass && !configured) { return bad('Cola a palavra-passe de aplicação que o Google te deu.'); }
          S.mailBusy = true; S.mailMsg = null; paintMail();
          api('POST', '/rest/v1/rpc/admin_set_mail', { body: { p_user: user, p_password: pass } }).then(function (r) {
            if (!alive(body)) { return; }
            var d2 = r.ok ? r.data : null;
            if (!r.ok || !d2 || d2.ok !== true) { S.mailBusy = false; return bad((d2 && d2.error) || r.error || 'Não foi possível guardar. Tenta de novo.'); }
            S.set.mail_user = user; S.set.mail_transport = 'smtp'; S.set.mail_tested_at = null; S.mailEdit = false; S.methods = S.methods || {}; S.methods.smtp = true;
            sendTest(true);
          });
        };
        var u = host.querySelector('#ml-user'); if (u && !u.value && !host.querySelector('#ml-sbox[open]')) { u.focus(); }
      }
      var cp = host.querySelector('#ml-scopy'), sf = host.querySelector('#ml-sform');
      if (cp) {
        cp.onclick = function () {
          var ta = host.querySelector('#ml-code'), txt = ta.value;
          function done(ok) { cp.textContent = ok ? 'Código copiado ✓' : 'Seleciona o código e copia'; }
          function fallback() { var ok = false; try { ta.focus(); ta.select(); ta.setSelectionRange(0, txt.length); ok = document.execCommand('copy'); } catch (e) { ok = false; } done(ok); }
          if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(txt).then(function () { done(true); }, fallback); } else { fallback(); }
        };
      }
      if (sf) {
        sf.onsubmit = function (ev) {
          ev.preventDefault();
          var user = host.querySelector('#ml-suser').value.trim().toLowerCase(), url = host.querySelector('#ml-surl').value.trim();
          if (/^AKfy[A-Za-z0-9_-]{20,}$/.test(url)) { url = 'https://script.google.com/macros/s/' + url + '/exec'; }
          S.mailSUser = user; S.mailSUrl = url;
          function bad(text) { S.mailMsg = { ok: false, text: text }; paintMail(); }
          if (!/^[a-z0-9._%+-]+@(gmail|googlemail)\.com$/.test(user)) { return bad('Escreve o teu Gmail completo (termina em @gmail.com).'); }
          if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,200}\/exec$/.test(url)) { return bad('Cola o URL da aplicação Web do Google: começa por https://script.google.com/macros/s/ e termina em /exec. Está na janela «Implementação» depois de implementares.'); }
          S.mailBusy = true; S.mailMsg = null; paintMail();
          api('POST', '/rest/v1/rpc/admin_set_mail_script', { body: { p_user: user, p_url: url, p_secret: scriptSecret() } }).then(function (r) {
            if (!alive(body)) { return; }
            var d2 = r.ok ? r.data : null;
            if (!r.ok || !d2 || d2.ok !== true) { S.mailBusy = false; return bad((d2 && d2.error) || r.error || 'Não foi possível guardar. Tenta de novo.'); }
            S.set.mail_user = user; S.set.mail_transport = 'script'; S.set.mail_tested_at = null; S.mailEdit = false; S.methods = S.methods || {}; S.methods.script = true;
            sendTest(true);
          });
        };
      }
    }
    function sendTest(justSaved) {
      S.mailBusy = true; S.mailMsg = null; paintMail();
      api('POST', '/functions/v1/send-email', { body: { action: 'test' } }).then(function (r) {
        if (!alive(body)) { return; }
        S.mailBusy = false;
        var d = r.ok ? r.data : null;
        if (d && d.ok) {
          S.set.mail_tested_at = new Date().toISOString(); dropScriptSecret(); S.mailSUrl = '';
          S.mailMsg = { ok: true, text: (justSaved ? 'Guardado. ' : '') + 'Enviei um e-mail de teste para ' + d.to + '. Abre o Gmail e vê se chegou (se não vir, procura em Spam e toca em «Não é spam»).' + (d.backup ? ' Atenção: o método principal falhou e o e-mail saiu pela reserva.' : '') + (typeof d.quota === 'number' ? ' Ainda podes enviar cerca de ' + d.quota + ' e-mails hoje por este método.' : '') };
        }
        else { S.mailMsg = { ok: false, text: (justSaved ? 'O Gmail ficou guardado, mas o teste falhou: ' : '') + ((d && d.message) || r.error || 'Não foi possível enviar o teste. Tenta de novo.') }; }
        api('GET', '/rest/v1/email_log?select=id,to_email,subject,status,error,created_at&order=created_at.desc&limit=5').then(function (l) {
          if (!alive(body)) { return; }
          if (l.ok && Array.isArray(l.data)) { S.log = l.data; }
          paintMail();
        });
        paintMail();
      });
    }

    /* ---------- ações na lista ---------- */
    function find(id) { return (S.list || []).filter(function (x) { return x.id === id; })[0]; }
    // Se a hora de hoje já passou, o primeiro envio é amanhã (para não sair logo ao criar, editar ou ativar).
    function skipToday(sendTime) { var n = luanda(); return hhmm(sendTime) <= n.time ? n.date : null; }
    function toggle(id) {
      var r = find(id); if (!r) { return; }
      var patch = { is_active: !r.is_active };
      if (patch.is_active) { var sk = skipToday(r.send_time); if (sk && r.last_run_on !== sk) { patch.last_run_on = sk; } }
      api('PATCH', '/rest/v1/scheduled_notifications?id=eq.' + encodeURIComponent(id), { body: patch, prefer: 'return=minimal' }).then(function (x) {
        if (!alive(body)) { return; }
        if (x.ok) { toast(patch.is_active ? 'Aviso ativado.' : 'Aviso pausado.'); load(); } else { S.err = x.error || 'Não foi possível guardar.'; paint(); }
      });
    }
    function remove(id) {
      api('DELETE', '/rest/v1/scheduled_notifications?id=eq.' + encodeURIComponent(id), { prefer: 'return=minimal' }).then(function (x) {
        if (!alive(body)) { return; }
        S.confirmDel = '';
        if (x.ok) { S.editing = null; toast('Aviso eliminado.'); load(); } else { S.err = x.error || 'Não foi possível eliminar.'; paint(); }
      });
    }

    /* ---------- formulário ---------- */
    function openForm(id) {
      var r = id ? find(id) : null;
      var dest = 'main', store = '', product = '';
      if (r && r.link) {
        var m = /^Restaurante\.dc\.html\?loja=(.+)$/.exec(r.link), p = /^Produto\.dc\.html\?produto=(.+)$/.exec(r.link);
        if (m) { dest = 'store'; store = m[1]; } else if (p) { dest = 'product'; product = p[1]; } else if (r.link !== 'Main.dc.html') { dest = 'main'; }
      }
      S.editing = id || 'new'; S.confirmDel = ''; S.count = null;
      S.f = r ? { name: r.name, title: r.title, body: r.body, time: hhmm(r.send_time), days: (r.days || []).slice(), audience: r.audience, customer: r.customer_id || '', customerLabel: '', dest: dest, store: store, product: product, active: r.is_active, err: '' }
              : { name: '', title: '', body: '', time: '12:00', days: [1, 2, 3, 4, 5, 6, 7], audience: 'all', customer: '', customerLabel: '', dest: 'main', store: '', product: '', active: true, err: '' };
      paint();
      var host = body.querySelector('#au-form'); if (host) { host.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
    }
    function paintForm() {
      var f = S.f, host = body.querySelector('#au-form');
      host.innerHTML =
        '<section class="card au-formcard" aria-labelledby="h-af"><div class="card-head"><h2 class="card-title" id="h-af">' + (S.editing === 'new' ? 'Novo aviso programado' : 'Editar aviso programado') + '</h2></div>' +
        '<form class="form" id="au-f" novalidate><div class="gate-error form-error" id="au-ferr" role="alert"' + (f.err ? '' : ' hidden') + '>' + esc(f.err) + '</div>' +
        (S.editing === 'new' ? '<div class="fld full"><span class="gate-label">Começar por um modelo</span><div class="au-tpl">' +
          TEMPLATES.map(function (t, i) { return '<button class="mini" type="button" data-tpl="' + i + '">' + esc(t.name) + ' · ' + t.time + '</button>'; }).join('') + '</div></div>' : '') +
        '<div class="fld full"><label class="gate-label" for="au-name">Nome (só tu vês)</label><input class="gate-input" id="au-name" type="text" maxlength="60" value="' + esc(f.name) + '" placeholder="Ex.: Almoço" autocomplete="off"></div>' +
        '<div class="fld full"><label class="gate-label" for="au-title">Título do aviso <span class="req">*</span></label><input class="gate-input" id="au-title" type="text" maxlength="80" value="' + esc(f.title) + '" placeholder="Ex.: Bateu aquela fome?" autocomplete="off"></div>' +
        '<div class="fld full"><label class="gate-label" for="au-body">Mensagem <span class="req">*</span></label><textarea class="gate-input" id="au-body" maxlength="300" rows="3" placeholder="Ex.: Hora de almoço! Pede na MOVA e recebe em casa.">' + esc(f.body) + '</textarea><p class="fhint">Até 300 letras.</p></div>' +
        '<div class="fld"><label class="gate-label" for="au-time">Hora (Luanda)</label><input class="gate-input" id="au-time" type="time" value="' + esc(f.time) + '" required></div>' +
        '<div class="fld"><label class="gate-label" for="au-aud">Quem recebe</label><select class="gate-input" id="au-aud">' +
          AUDIENCES.map(function (a) { return '<option value="' + a.id + '"' + (f.audience === a.id ? ' selected' : '') + '>' + esc(a.label) + '</option>'; }).join('') + '</select></div>' +
        '<div class="fld full"><span class="gate-label">Dias</span><div class="au-days" role="group" aria-label="Dias da semana">' +
          DAYS.map(function (d) { return '<button class="au-day' + (f.days.indexOf(d[0]) >= 0 ? ' on' : '') + '" type="button" data-day="' + d[0] + '" aria-pressed="' + (f.days.indexOf(d[0]) >= 0) + '">' + d[1] + '</button>'; }).join('') + '</div></div>' +
        '<div class="fld full" id="au-one"' + (f.audience === 'one' ? '' : ' hidden') + '><label class="gate-label" for="au-cq">Cliente</label>' +
          '<input class="gate-input" id="au-cq" type="search" placeholder="Pesquisar por nome ou telemóvel" maxlength="40" autocomplete="off">' +
          '<select class="gate-input nt-gap" id="au-cs" aria-label="Escolher cliente"><option value="">' + (f.customer ? 'Cliente já escolhido (pesquisa para mudar)' : 'Pesquisa acima para escolher') + '</option></select></div>' +
        '<p class="nt-count" id="au-count" role="status" aria-live="polite"></p>' +
        '<div class="fld full"><label class="gate-label" for="au-dest">Ao tocar no aviso, abre</label><select class="gate-input" id="au-dest">' +
          '<option value="main"' + (f.dest === 'main' ? ' selected' : '') + '>O início da app</option><option value="store"' + (f.dest === 'store' ? ' selected' : '') + '>Uma loja</option><option value="product"' + (f.dest === 'product' ? ' selected' : '') + '>Um produto</option></select></div>' +
        '<div class="fld full" id="au-store"' + (f.dest === 'store' ? '' : ' hidden') + '><label class="gate-label" for="au-ss">Loja</label><select class="gate-input" id="au-ss"><option value="">A carregar…</option></select></div>' +
        '<div class="fld full" id="au-prod"' + (f.dest === 'product' ? '' : ' hidden') + '><label class="gate-label" for="au-pq">Produto</label>' +
          '<input class="gate-input" id="au-pq" type="search" placeholder="Pesquisar produto pelo nome" maxlength="40" autocomplete="off">' +
          '<select class="gate-input nt-gap" id="au-ps" aria-label="Escolher produto"><option value="">' + (f.product ? 'Produto já escolhido (pesquisa para mudar)' : 'Pesquisa acima para escolher') + '</option></select></div>' +
        '<div class="fld full"><label class="ap-check"><input type="checkbox" id="au-act"' + (f.active ? ' checked' : '') + '> <span>Ativo (sai nos dias e hora escolhidos)</span></label>' +
          '<p class="fhint">Se a hora de hoje já passou, o primeiro envio é amanhã.</p></div>' +
        '<div class="form-actions"><button class="btn btn-sm" type="submit" id="au-save"' + (S.busy ? ' disabled' : '') + '>Guardar aviso programado</button><button class="btn btn-sm btn-ghost" type="button" id="au-test">Enviar teste a mim</button><button class="btn btn-sm btn-ghost" type="button" id="au-cancel">Cancelar</button></div>' +
        '<p class="fhint" style="margin:6px 0 0">«Enviar teste a mim» mostra este aviso no teu sino e no teu telemóvel (com «Teste ·» à frente), sem o enviar a nenhum cliente.</p>' +
        '</form></section>';

      var q = function (id) { return host.querySelector('#' + id); };
      var F = { name: q('au-name'), title: q('au-title'), body: q('au-body'), time: q('au-time'), aud: q('au-aud'), one: q('au-one'), cq: q('au-cq'), cs: q('au-cs'), dest: q('au-dest'),
        storeBox: q('au-store'), ss: q('au-ss'), prodBox: q('au-prod'), pq: q('au-pq'), ps: q('au-ps'), act: q('au-act'), err: q('au-ferr'), count: q('au-count') };

      host.querySelectorAll('[data-tpl]').forEach(function (b) {
        b.onclick = function () {
          var t = TEMPLATES[+b.getAttribute('data-tpl')];
          f.name = t.name; f.title = t.title; f.body = t.body; f.time = t.time;
          F.name.value = f.name; F.title.value = f.title; F.body.value = f.body; F.time.value = f.time;
        };
      });
      host.querySelectorAll('[data-day]').forEach(function (b) {
        b.onclick = function () {
          var d = +b.getAttribute('data-day'), i = f.days.indexOf(d);
          if (i >= 0) { f.days.splice(i, 1); } else { f.days.push(d); }
          b.classList.toggle('on', i < 0); b.setAttribute('aria-pressed', String(i < 0));
        };
      });
      F.name.oninput = function () { f.name = F.name.value; };
      F.title.oninput = function () { f.title = F.title.value; };
      F.body.oninput = function () { f.body = F.body.value; };
      F.time.onchange = function () { f.time = F.time.value; };
      F.act.onchange = function () { f.active = F.act.checked; };

      function paintCount() {
        if (f.audience === 'one' && !f.customer) { F.count.textContent = ''; return; }
        F.count.textContent = S.count === null ? '' : (S.count === 0 ? 'Neste momento não há clientes neste grupo.' : 'Neste momento chegava a ' + S.count + (S.count === 1 ? ' cliente.' : ' clientes.'));
      }
      function loadCount() {
        var seq = ++countSeq;
        if (f.audience === 'one' && !f.customer) { S.count = null; paintCount(); return; }
        api('POST', '/rest/v1/rpc/admin_notify_count', { body: { p_audience: f.audience, p_customer: f.audience === 'one' ? f.customer : null } }).then(function (r) {
          if (!alive(host) || seq !== countSeq) { return; }
          S.count = r.ok && typeof r.data === 'number' ? r.data : null; paintCount();
        });
      }
      F.aud.onchange = function () {
        f.audience = F.aud.value; F.one.hidden = f.audience !== 'one';
        if (f.audience === 'one' && F.cs.options.length < 2 && !f.customer) { searchCustomers(); }
        loadCount();
      };
      function searchCustomers() {
        api('POST', '/rest/v1/rpc/admin_customers', { body: { p_search: clean(F.cq.value) || null, p_sort: 'recent', p_limit: 8, p_offset: 0 } }).then(function (r) {
          if (!alive(host)) { return; }
          var list = r.ok && Array.isArray(r.data) ? r.data : [];
          F.cs.innerHTML = (list.length ? '<option value="">Escolhe um cliente</option>' : '<option value="">Nenhum cliente encontrado</option>') +
            list.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === f.customer ? ' selected' : '') + '>' + esc(custTitle(c)) + '</option>'; }).join('');
        });
      }
      F.cq.oninput = function () { window.clearTimeout(cTimer); cTimer = window.setTimeout(searchCustomers, 300); };
      F.cs.onchange = function () { f.customer = F.cs.value; loadCount(); };

      function paintStores() {
        F.ss.innerHTML = '<option value="">' + ((stores || []).length ? 'Escolhe uma loja' : 'Não há lojas ativas') + '</option>' +
          (stores || []).map(function (s) { return '<option value="' + esc(s.id) + '"' + (s.id === f.store ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('');
      }
      function ensureStores() {
        if (stores) { paintStores(); return; }
        api('GET', '/rest/v1/stores?select=id,name&is_active=eq.true&order=name.asc&limit=200').then(function (r) {
          if (!alive(host)) { return; }
          stores = r.ok && Array.isArray(r.data) ? r.data : []; paintStores();
        });
      }
      function searchProducts() {
        var qq = clean(F.pq.value);
        api('GET', '/rest/v1/products?select=id,name,stores(name)&is_available=eq.true' + (qq ? '&name=ilike.' + encodeURIComponent('*' + qq + '*') : '') + '&order=name.asc&limit=15').then(function (r) {
          if (!alive(host)) { return; }
          var list = r.ok && Array.isArray(r.data) ? r.data : [];
          F.ps.innerHTML = (list.length ? '<option value="">Escolhe um produto</option>' : '<option value="">Nenhum produto encontrado</option>') +
            list.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === f.product ? ' selected' : '') + '>' + esc(p.name + (p.stores && p.stores.name ? ' · ' + p.stores.name : '')) + '</option>'; }).join('');
        });
      }
      F.pq.oninput = function () { window.clearTimeout(pTimer); pTimer = window.setTimeout(searchProducts, 300); };
      F.ps.onchange = function () { f.product = F.ps.value; };
      F.ss.onchange = function () { f.store = F.ss.value; };
      F.dest.onchange = function () {
        f.dest = F.dest.value; F.storeBox.hidden = f.dest !== 'store'; F.prodBox.hidden = f.dest !== 'product';
        if (f.dest === 'store') { ensureStores(); }
        if (f.dest === 'product' && F.ps.options.length < 2) { searchProducts(); }
      };
      if (f.dest === 'store') { ensureStores(); }
      if (f.dest === 'product') { searchProducts(); }
      if (f.audience === 'one' && !f.customer) { searchCustomers(); }
      loadCount();

      q('au-cancel').onclick = function () { S.editing = null; S.f = null; paint(); };
      q('au-test').onclick = function () {
        var tl = f.dest === 'store' ? (UUID.test(f.store) ? 'Restaurante.dc.html?loja=' + f.store : null) : (f.dest === 'product' ? (UUID.test(f.product) ? 'Produto.dc.html?produto=' + f.product : null) : 'Main.dc.html');
        if (!f.title.trim() || !f.body.trim()) { F.err.textContent = 'Escreve o título e a mensagem para veres o teste.'; F.err.hidden = false; return; }
        var tb = q('au-test'); tb.disabled = true; F.err.hidden = true;
        api('POST', '/rest/v1/rpc/admin_preview_notification', { body: { p_title: f.title.trim().slice(0, 80), p_body: f.body.trim().slice(0, 300), p_link: tl } }).then(function (r) {
          if (!alive(host)) { return; }
          tb.disabled = false;
          var d = r.ok ? r.data : null;
          if (d && d.ok) { toast('Teste enviado a ti. Vê o sino do painel e o ecrã do telemóvel.'); if (A.refreshBell) { A.refreshBell(); } return; }
          F.err.textContent = (d && d.error) || r.error || 'Não foi possível enviar o teste.'; F.err.hidden = false;
        });
      };
      q('au-f').onsubmit = function (e) {
        e.preventDefault();
        var link = f.dest === 'store' ? (UUID.test(f.store) ? 'Restaurante.dc.html?loja=' + f.store : null) : (f.dest === 'product' ? (UUID.test(f.product) ? 'Produto.dc.html?produto=' + f.product : null) : 'Main.dc.html');
        var problem = '';
        if (!f.title.trim()) { problem = 'Escreve o título do aviso.'; }
        else if (!f.body.trim()) { problem = 'Escreve a mensagem do aviso.'; }
        else if (!/^\d{2}:\d{2}$/.test(f.time || '')) { problem = 'Escolhe a hora do envio.'; }
        else if (!f.days.length) { problem = 'Escolhe pelo menos um dia da semana.'; }
        else if (f.audience === 'one' && !UUID.test(f.customer)) { problem = 'Escolhe o cliente que vai receber o aviso.'; }
        else if (f.dest === 'store' && !link) { problem = 'Escolhe a loja que o aviso deve abrir, ou muda para «O início da app».'; }
        else if (f.dest === 'product' && !link) { problem = 'Escolhe o produto que o aviso deve abrir, ou muda para «O início da app».'; }
        if (problem) { f.err = problem; F.err.textContent = problem; F.err.hidden = false; F.err.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
        var payload = {
          name: (f.name.trim() || f.title.trim()).slice(0, 60), title: f.title.trim().slice(0, 80), body: f.body.trim().slice(0, 300), link: link,
          audience: f.audience, customer_id: f.audience === 'one' ? f.customer : null, send_time: f.time + ':00',
          days: f.days.slice().sort(), is_active: f.active
        };
        var old = S.editing === 'new' ? null : find(S.editing);
        var sk = f.active ? skipToday(f.time) : null;
        if (sk && (!old || old.last_run_on !== sk)) { payload.last_run_on = sk; }
        S.busy = true; q('au-save').disabled = true;
        var req = S.editing === 'new'
          ? api('POST', '/rest/v1/scheduled_notifications', { body: payload, prefer: 'return=minimal' })
          : api('PATCH', '/rest/v1/scheduled_notifications?id=eq.' + encodeURIComponent(S.editing), { body: payload, prefer: 'return=minimal' });
        req.then(function (x) {
          S.busy = false;
          if (!alive(body)) { return; }
          if (x.ok) { S.editing = null; S.f = null; toast('Aviso programado guardado.'); load(); }
          else { f.err = x.error || 'Não foi possível guardar. Tenta de novo.'; paintForm(); }
        });
      };
    }

    load();
  }

  A.register('automaticos', { mount: function (el) { view(el); } });
})();
