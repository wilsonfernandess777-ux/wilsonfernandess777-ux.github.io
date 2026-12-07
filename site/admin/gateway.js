/* MOVA Administração · Pagamentos online (Kambatime).
   Cartão que aparece no topo de Configurações. O administrador:
     1) cola a chave da API da Kambatime (vai cifrada para o Vault do Supabase e nunca volta ao navegador) e escolhe teste ou real;
     2) testa a chave (a função gateway-pay confirma com a Kambatime sem criar nenhum pagamento);
     3) copia o endereço dos avisos (webhook) para o painel da Kambatime;
     4) liga/desliga os dois métodos automáticos (Express e Referência) e, no modo de teste, simula pagamentos.
   Os métodos de pagamento antigos (com comprovativo) continuam na lista logo abaixo e ligam-se/desligam-se da mesma maneira. */
(function () {
  'use strict';
  var A = window.MovaAdmin;
  if (!A) { return; }
  var esc = A.esc, api = A.api, toast = A.toast;
  var CFG = window.MOVA_CONFIG || {};
  var pending = null; // mensagem a mostrar quando o cartão for desenhado de novo (depois de a página de Configurações se refazer)

  function alive(el) { return !!(el && document.body.contains(el)); }
  function two(n) { return ('0' + n).slice(-2); }
  function when(iso) {
    var d = new Date(iso); if (isNaN(d.getTime())) { return ''; }
    var today = new Date(), same = d.toDateString() === today.toDateString();
    return (same ? 'hoje' : two(d.getDate()) + '/' + two(d.getMonth() + 1)) + ' às ' + two(d.getHours()) + ':' + two(d.getMinutes());
  }
  function kz(n) { return 'Kz ' + Math.round(Number(n) || 0).toLocaleString('pt-PT').replace(/ | /g, '.').replace(/,/g, '.'); }
  var KIND = { mcx: 'Express', reference: 'Referência' };
  var PAY_TAG = { paid: ['Pago', 'tag-ok'], confirmed: ['Pago', 'tag-ok'], pending: ['À espera', 'tag-off'], expired: ['Expirou', 'tag-off'], failed: ['Falhou', 'tag-off'], cancelled: ['Cancelado', 'tag-off'] };

  function mount(host, onChange) {
    if (!host) { return; }
    var S = { st: null, pays: [], events: [], methods: [], edit: false, busy: '', msg: pending, del: false, err: '' };
    pending = null;
    function refresh() { if (onChange) { pending = S.msg; onChange(); } else { load(); } }

    function load() {
      return Promise.all([
        api('POST', '/rest/v1/rpc/admin_gateway_status', { body: {} }),
        api('GET', '/rest/v1/payments?select=id,amount,status,provider_kind,provider_ref,provider_status,gw_reference,created_at,orders(code)&provider=eq.kambatime&order=created_at.desc&limit=6'),
        api('GET', '/rest/v1/gateway_events?select=id,received_at,ok,status,note,raw&order=received_at.desc&limit=6'),
        api('GET', '/rest/v1/payment_methods?select=id,name,kind,is_active&kind=in.(gateway_mcx,gateway_reference)&order=sort_order.asc,name.asc')
      ]).then(function (res) {
        if (!alive(host)) { return; }
        if (!res[0].ok || !res[0].data) { S.err = res[0].error || 'Não foi possível ler o estado dos pagamentos online.'; paint(); return; }
        S.err = ''; S.st = res[0].data;
        S.pays = res[1].ok && Array.isArray(res[1].data) ? res[1].data : [];
        S.events = res[2].ok && Array.isArray(res[2].data) ? res[2].data : [];
        S.methods = res[3].ok && Array.isArray(res[3].data) ? res[3].data : [];
        paint();
      });
    }

    function msgHtml(m) { return m ? '<p class="ps-msg ' + (m.ok ? 'ok' : 'bad') + '" role="status">' + esc(m.text) + '</p>' : ''; }

    function steps() {
      return '<ol class="ps-steps">' +
        '<li>Na tua conta da Kambatime, copia a <strong>chave da API</strong>. Começa por <code>gpo_test_</code> se for a de teste (ninguém paga a sério) ou por <code>gpo_live_</code> se for a real. A MOVA deteta o modo pela chave.</li>' +
        '<li>Cola-a aqui e toca em <strong>Guardar e testar</strong>. A MOVA confirma com a Kambatime que a chave é aceite, sem criar nenhum pagamento.</li>' +
        '<li>Pede à Kambatime para usar o <strong>endereço dos avisos</strong> (aparece abaixo, pronto a copiar) como <code>webhook_url</code> da tua conta. É por ele que a Kambatime diz à MOVA que o cliente pagou; sem isto, o pagamento não fica aprovado sozinho.</li>' +
        '<li><strong>Chave de teste:</strong> liga os métodos automáticos, faz uma compra no telemóvel e toca em «Simular pago». <strong>Chave real:</strong> não há simulação; liga o método, faz tu mesmo uma compra pequena (a partir de 100 Kz), paga, e vê se a encomenda fica paga sozinha.</li>' +
        '<li>Enquanto não tiveres visto um pagamento aprovado sozinho, <strong>deixa os métodos antigos ligados</strong>. Depois disso, desliga-os se quiseres.</li></ol>' +
        '<p class="fhint">A chave fica cifrada no servidor e <strong>nunca volta a aparecer</strong> aqui. O endereço dos avisos tem um código secreto: não o partilhes.</p>';
    }

    function statusTag() {
      var s = S.st;
      if (!s || !s.key_saved) { return '<span class="tag tag-off">Ainda não ligado</span>'; }
      if (!s.tested_at) { return '<span class="tag tag-off">Chave guardada · falta testar</span>'; }
      return '<span class="tag tag-ok">Ligado · ' + (s.mode === 'live' ? 'modo real' : 'modo teste') + '</span>';
    }

    function webhookUrl() { return CFG.supabaseUrl + '/functions/v1/gateway-webhook?k=' + encodeURIComponent((S.st && S.st.webhook_token) || ''); }

    function paint() {
      var s = S.st, html;
      if (S.err) {
        host.innerHTML = '<section class="card"><div class="card-head"><h2 class="card-title">Pagamentos online (Kambatime)</h2></div><p class="ps-msg bad" role="alert">' + esc(S.err) + '</p><div class="ps-actions"><button class="btn btn-sm" type="button" id="gw-retry">Tentar de novo</button></div></section>';
        var rt = host.querySelector('#gw-retry'); if (rt) { rt.onclick = function () { S.err = ''; load(); }; }
        return;
      }
      if (!s) { host.innerHTML = '<section class="card"><p class="fhint" style="margin:0">A carregar os pagamentos online…</p></section>'; return; }
      var saved = !!s.key_saved, form = !saved || S.edit;
      html = '<section class="card" aria-labelledby="h-gw"><div class="card-head"><div><h2 class="card-title" id="h-gw">Pagamentos online (Kambatime)</h2>' +
        '<p class="card-sub">O cliente paga com <strong>Multicaixa Express</strong> (confirma no telemóvel) ou com <strong>Referência</strong>, e a encomenda fica paga sozinha, sem comprovativo. Os métodos antigos continuam disponíveis: ligas e desligas cada um à vontade, sem apagar.</p></div>' + statusTag() + '</div>';

      if (saved && !form) {
        html += '<div class="ps-line"><strong>' + (s.mode === 'live' ? 'Chave real guardada' : 'Chave de teste guardada') + '</strong>' +
          (s.tested_at ? '<span class="tag tag-ok">Testada ' + esc(when(s.tested_at)) + '</span>' : '<span class="tag tag-off">Ainda não testada</span>') + '</div>';
        if (s.last_error) { html += '<p class="ps-msg bad" role="status">Último erro: ' + esc(s.last_error) + '</p>'; }
        html += '<div class="ps-actions"><button class="btn btn-sm" type="button" id="gw-test"' + (S.busy ? ' disabled' : '') + '>' + (S.busy === 'test' ? 'A testar…' : 'Testar a chave') + '</button>' +
          '<button class="mini" type="button" id="gw-edit">Trocar chave ou modo</button>' +
          '<button class="mini' + (S.del ? ' au-del' : '') + '" type="button" id="gw-del">' + (S.del ? 'Toca outra vez para remover' : 'Remover') + '</button></div>';

        html += '<h3 class="au-sub">Endereço dos avisos (webhook)</h3>' +
          '<p class="fhint" style="margin-top:0">Põe este endereço na Kambatime. Contém um código secreto: não o partilhes.</p>' +
          '<div class="ps-line"><input class="gate-input" id="gw-url" type="text" readonly value="' + esc(webhookUrl()) + '" style="flex:1;min-width:0"><button class="btn btn-sm btn-ghost" type="button" id="gw-copy">Copiar</button></div>';

        html += '<h3 class="au-sub">Métodos automáticos</h3>';
        if (!S.methods.length) { html += '<p class="fhint" style="margin:0">Os métodos automáticos não existem na base de dados.</p>'; }
        else {
          html += '<ul class="ps-log">' + S.methods.map(function (m) {
            return '<li><span class="tag ' + (m.is_active ? 'tag-ok' : 'tag-off') + '">' + (m.is_active ? 'Ativo' : 'Inativo') + '</span><span>' + esc(m.name) + '</span>' +
              '<button class="mini" type="button" data-mid="' + esc(m.id) + '" data-on="' + (m.is_active ? '0' : '1') + '"' + (!m.is_active && !s.tested_at ? ' disabled title="Testa a chave primeiro"' : '') + '>' + (m.is_active ? 'Desativar' : 'Ativar') + '</button></li>';
          }).join('') + '</ul>';
          if (!s.tested_at) { html += '<p class="fhint">Só podes ativar depois de a chave ser testada com sucesso.</p>'; }
        }

        html += '<h3 class="au-sub">Últimos pagamentos online</h3>';
        if (!S.pays.length) { html += '<p class="fhint" style="margin:0">Ainda não houve pagamentos online.</p>'; }
        else {
          html += '<ul class="ps-log">' + S.pays.map(function (p) {
            var st = p.status === 'confirmed' ? 'confirmed' : (p.provider_status || 'pending'), t = PAY_TAG[st] || [st, 'tag-off'];
            var code = p.orders && (Array.isArray(p.orders) ? p.orders[0] : p.orders); code = code && code.code ? code.code : '';
            var sim = s.mode === 'test' && p.provider_ref && p.status !== 'confirmed'
              ? '<button class="mini" type="button" data-sim="' + esc(p.provider_ref) + '" data-st="paid"' + (S.busy ? ' disabled' : '') + '>Simular pago</button>' +
                '<button class="mini" type="button" data-sim="' + esc(p.provider_ref) + '" data-st="failed"' + (S.busy ? ' disabled' : '') + '>Simular falha</button>' : '';
            return '<li><span class="tag ' + t[1] + '">' + esc(t[0]) + '</span><span>' + esc(code) + ' · ' + esc(KIND[p.provider_kind] || '') + ' · ' + esc(kz(p.amount)) + '</span><span class="when">' + esc(when(p.created_at)) + '</span>' + sim + '</li>';
          }).join('') + '</ul>';
        }

        html += '<h3 class="au-sub">Avisos recebidos da Kambatime</h3>';
        if (!S.events.length) { html += '<p class="fhint" style="margin:0">Ainda não chegou nenhum aviso. Depois de pores o endereço na Kambatime e de simulares um pagamento, aparece aqui o que a Kambatime enviou.</p>'; }
        else {
          html += '<ul class="ps-log">' + S.events.map(function (e) {
            return '<li><span class="tag ' + (e.ok ? 'tag-ok' : 'tag-off') + '">' + (e.ok ? 'Recebido' : 'Recusado') + '</span><span>' + esc(e.note || '') + '</span><span class="when">' + esc(when(e.received_at)) + '</span>' +
              '<details style="flex-basis:100%"><summary class="fhint" style="cursor:pointer;margin:0">Ver o aviso tal como chegou</summary><pre style="white-space:pre-wrap;word-break:break-all;font-size:12px;margin:6px 0 0">' + esc(e.raw || '') + '</pre></details></li>';
          }).join('') + '</ul>';
        }
      } else {
        html += (saved ? '' : steps()) +
          '<form class="form" id="gw-form" novalidate autocomplete="off">' +
          '<div class="fld full"><label class="gate-label" for="gw-mode">Modo (a MOVA deteta pelo início da chave; isto só vale para outros formatos)</label><select class="gate-input" id="gw-mode"><option value="test"' + (s.mode !== 'live' ? ' selected' : '') + '>Chave de teste (ninguém paga a sério)</option><option value="live"' + (s.mode === 'live' ? ' selected' : '') + '>Chave real (pagamentos verdadeiros)</option></select></div>' +
          '<div class="fld full"><label class="gate-label" for="gw-key">Chave da API da Kambatime</label><input class="gate-input" id="gw-key" type="password" autocomplete="new-password" autocapitalize="off" spellcheck="false" maxlength="300" placeholder="' + (saved ? 'Deixa em branco para manter a chave atual' : 'Cola aqui a chave inteira') + '"></div>' +
          '<div class="fld full"><label class="gate-label" for="gw-sec">Segredo dos avisos (webhook_secret), se a Kambatime deu um (opcional)</label><input class="gate-input" id="gw-sec" type="password" autocomplete="new-password" autocapitalize="off" spellcheck="false" maxlength="300" placeholder="' + (s.has_secret ? 'Já guardado. Deixa em branco para manter' : 'Opcional') + '"></div>' +
          '<div class="form-actions"><button class="btn btn-sm" type="submit" id="gw-save"' + (S.busy ? ' disabled' : '') + '>' + (S.busy === 'save' ? 'A guardar e a testar…' : 'Guardar e testar') + '</button>' +
          (saved ? '<button class="btn btn-sm btn-ghost" type="button" id="gw-cancel">Cancelar</button>' : '') + '</div></form>' +
          (saved ? '<details style="margin-top:10px"><summary class="fhint" style="cursor:pointer">Como funciona</summary>' + steps() + '</details>' : '');
      }
      html += msgHtml(S.msg);
      host.innerHTML = html + '</section>';
      bind();
    }

    function doTest(justSaved) {
      S.busy = justSaved ? 'save' : 'test'; S.msg = null; paint();
      api('POST', '/functions/v1/gateway-pay', { body: { action: 'test' } }).then(function (r) {
        if (!alive(host)) { return; }
        var d = r.ok ? r.data : null;
        S.busy = '';
        if (d && d.ok) { S.msg = { ok: true, text: (justSaved ? 'Chave guardada. ' : '') + 'A Kambatime aceitou a chave. Já podes ativar os métodos automáticos e copiar o endereço dos avisos para a Kambatime.' }; }
        else { S.msg = { ok: false, text: (justSaved ? 'A chave ficou guardada, mas o teste falhou: ' : '') + ((d && d.message) || r.error || 'Não foi possível testar agora. Tenta de novo.') }; }
        refresh();
      });
    }

    function bind() {
      var t = host.querySelector('#gw-test'), e = host.querySelector('#gw-edit'), d = host.querySelector('#gw-del'), f = host.querySelector('#gw-form'), c = host.querySelector('#gw-cancel'), cp = host.querySelector('#gw-copy');
      if (t) { t.onclick = function () { doTest(false); }; }
      if (e) { e.onclick = function () { S.edit = true; S.msg = null; S.del = false; paint(); }; }
      if (c) { c.onclick = function () { S.edit = false; S.msg = null; paint(); }; }
      if (cp) {
        cp.onclick = function () {
          var url = host.querySelector('#gw-url').value;
          function done() { cp.textContent = 'Copiado'; window.setTimeout(function () { if (alive(cp)) { cp.textContent = 'Copiar'; } }, 1800); }
          if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(url).then(done, function () { host.querySelector('#gw-url').select(); }); }
          else { host.querySelector('#gw-url').select(); }
        };
      }
      if (d) {
        d.onclick = function () {
          if (!S.del) { S.del = true; paint(); window.setTimeout(function () { if (S.del && alive(host)) { S.del = false; paint(); } }, 4000); return; }
          S.del = false;
          api('POST', '/rest/v1/rpc/admin_clear_gateway', { body: {} }).then(function (r) {
            if (!alive(host)) { return; }
            S.msg = r.ok ? { ok: true, text: 'Ligação removida. A chave foi apagada do servidor e os métodos automáticos foram desativados.' } : { ok: false, text: r.error || 'Não foi possível remover.' };
            S.edit = false; refresh();
          });
        };
      }
      Array.prototype.forEach.call(host.querySelectorAll('[data-mid]'), function (b) {
        b.onclick = function () {
          var on = b.getAttribute('data-on') === '1'; b.disabled = true;
          api('PATCH', '/rest/v1/payment_methods?id=eq.' + encodeURIComponent(b.getAttribute('data-mid')), { body: { is_active: on }, prefer: 'return=representation' }).then(function (r) {
            if (!alive(host)) { return; }
            if (!r.ok || !r.data || !r.data.length) { b.disabled = false; toast(r.error || 'Não foi possível alterar. Tenta de novo.'); return; }
            toast(on ? 'Método ativado: os clientes já o podem escolher.' : 'Método desativado. Fica guardado.');
            refresh();
          });
        };
      });
      Array.prototype.forEach.call(host.querySelectorAll('[data-sim]'), function (b) {
        b.onclick = function () {
          S.busy = 'sim'; S.msg = null; paint();
          api('POST', '/functions/v1/gateway-pay', { body: { action: 'simulate', payment_ref: b.getAttribute('data-sim'), status: b.getAttribute('data-st') } }).then(function (r) {
            if (!alive(host)) { return; }
            S.busy = '';
            var d = r.ok ? r.data : null;
            S.msg = d && d.ok ? { ok: true, text: d.message + ' Toca em «Atualizar» daqui a uns segundos para ver o aviso e o pagamento.' } : { ok: false, text: (d && d.message) || r.error || 'Não foi possível simular.' };
            paint();
            window.setTimeout(function () { if (alive(host)) { load(); } }, 4000);
          });
        };
      });
      if (f) {
        f.onsubmit = function (ev) {
          ev.preventDefault();
          var key = host.querySelector('#gw-key').value.trim(), sec = host.querySelector('#gw-sec').value.trim(), mode = host.querySelector('#gw-mode').value;
          function bad(text) { S.msg = { ok: false, text: text }; paint(); }
          if (key && (key.length < 16 || /\s/.test(key))) { return bad('A chave parece incompleta. Copia-a inteira do painel da Kambatime, sem espaços.'); }
          if (!key && !(S.st && S.st.key_saved)) { return bad('Cola a chave da API que a Kambatime te deu.'); }
          S.busy = 'save'; S.msg = null; paint();
          api('POST', '/rest/v1/rpc/admin_set_gateway', { body: { p_key: key, p_mode: mode, p_secret: sec || null } }).then(function (r) {
            if (!alive(host)) { return; }
            var d2 = r.ok ? r.data : null;
            if (!r.ok || !d2 || d2.ok !== true) { S.busy = ''; return bad((d2 && d2.error) || r.error || 'Não foi possível guardar. Tenta de novo.'); }
            S.edit = false; S.st = Object.assign({}, S.st, { key_saved: true, tested_at: null, mode: mode });
            doTest(true);
          });
        };
        var k = host.querySelector('#gw-key'); if (k && !(S.st && S.st.key_saved)) { k.focus({ preventScroll: true }); }
      }
    }

    paint();
    load();
  }

  window.MovaGateway = { mount: mount };
})();
