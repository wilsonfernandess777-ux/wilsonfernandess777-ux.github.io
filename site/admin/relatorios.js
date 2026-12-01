/* MOVA Administração · Relatórios.
   Pedidos, receita, lojas, produtos, métodos de pagamento e entregadores num período à escolha.
   Todos os números vêm da base de dados (função admin_report, só para administradores). Nada é inventado nem estimado.
   - «Receita» = pagamentos CONFIRMADOS de pedidos feitos no período (o mesmo critério da Visão geral).
   - Os rankings não contam pedidos cancelados.
   - Dias à hora de Luanda. Período máximo: 1 ano. O relatório pode ser descarregado em CSV (abre no Excel). */
(function () {
  'use strict';
  var A = window.MovaAdmin;
  if (!A) { return; }
  var esc = A.esc, ic = A.ic, kz = A.kz, int = A.int, api = A.api, toast = A.toast;
  var PRESETS = [['today', 'Hoje'], ['7', 'Últimos 7 dias'], ['30', 'Últimos 30 dias'], ['month', 'Este mês'], ['custom', 'Escolher datas']];
  var S = { preset: '30', from: '', to: '', metric: 'orders' };

  function alive(el) { return !!(el && document.body.contains(el)); }
  function two(n) { return ('0' + n).slice(-2); }
  /* Hoje em Luanda (UTC+1, sem hora de verão), como texto AAAA-MM-DD. */
  function today() { return new Date(Date.now() + 3600000).toISOString().slice(0, 10); }
  function shift(day, n) { var p = day.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)); return d.toISOString().slice(0, 10); }
  function diffDays(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }
  function dm(day) { var p = day.split('-'); return p[2] + '/' + p[1]; }
  function dmy(day) { var p = day.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
  function range() {
    var t = today();
    if (S.preset === 'today') { return { from: t, to: t }; }
    if (S.preset === '7') { return { from: shift(t, -6), to: t }; }
    if (S.preset === '30') { return { from: shift(t, -29), to: t }; }
    if (S.preset === 'month') { return { from: t.slice(0, 8) + '01', to: t }; }
    return { from: S.from, to: S.to };
  }
  function pct(n, d) { return d > 0 ? Math.round(n / d * 100) + '%' : '—'; }
  function num(x) { return Number(x) || 0; }

  /* Gráfico de barras: por dia; em períodos longos agrupa por semana para as barras continuarem legíveis. */
  function buckets(days) {
    if (days.length <= 62) { return days.map(function (d) { return { label: dm(d.d), title: dmy(d.d), orders: num(d.orders), revenue: num(d.revenue) }; }); }
    var out = [], i, k, o, r, f, l;
    for (i = 0; i < days.length; i += 7) {
      o = 0; r = 0; f = days[i].d; l = days[Math.min(i + 6, days.length - 1)].d;
      for (k = i; k < Math.min(i + 7, days.length); k++) { o += num(days[k].orders); r += num(days[k].revenue); }
      out.push({ label: dm(f), title: dm(f) + ' a ' + dm(l), orders: o, revenue: r });
    }
    return out;
  }
  function chartSvg(days, metric) {
    var b = buckets(days), n = b.length, W = 640, base = 150, plot = 110, slot = W / n, bw = Math.max(3, Math.min(34, slot * 0.68)), max = 1, i, s, step = Math.ceil(n / 8);
    for (i = 0; i < n; i++) { if (b[i][metric] > max) { max = b[i][metric]; } }
    var unit = metric === 'orders' ? ' pedido(s)' : '';
    s = '<svg class="chart rep-svg" viewBox="0 0 640 190" role="img" aria-label="' + (metric === 'orders' ? 'Pedidos' : 'Receita confirmada') + ' ' + (n > 62 || days.length > 62 ? 'por semana' : 'por dia') + '"><line class="grid" x1="0" x2="640" y1="' + base + '" y2="' + base + '"/>';
    for (i = 0; i < n; i++) {
      var v = b[i][metric], h = v > 0 ? Math.max(5, Math.round(v / max * plot)) : 4, x = Math.round(slot * i + (slot - bw) / 2);
      s += '<rect class="' + (v === 0 ? 'bar-zero' : 'bar') + '" x="' + x + '" y="' + (base - h) + '" width="' + Math.round(bw) + '" height="' + h + '" rx="' + Math.min(9, Math.round(bw / 3)) + '"><title>' + esc(b[i].title + ': ' + (metric === 'orders' ? v + unit : kz(v))) + '</title></rect>';
      if (v > 0 && n <= 14 && metric === 'orders') { s += '<text class="val" x="' + Math.round(x + bw / 2) + '" y="' + (base - h - 8) + '" text-anchor="middle">' + v + '</text>'; }
      if (i % step === 0) { s += '<text class="lbl" x="' + Math.round(i === 0 ? x : x + bw / 2) + '" y="174" text-anchor="' + (i === 0 ? 'start' : 'middle') + '">' + esc(b[i].label) + '</text>'; }
    }
    return s + '</svg>';
  }

  function listCard(id, title, cols, rows, empty) {
    var head = '<div class="rep-row rep-head" aria-hidden="true"><span>' + esc(cols[0]) + '</span><span>' + esc(cols[1]) + '</span>' + (cols[2] ? '<span>' + esc(cols[2]) + '</span>' : '') + '</div>';
    var body = rows.length ? rows.map(function (r) {
      return '<li class="rep-row"><span class="rep-name">' + esc(r[0]) + '</span><span class="num">' + esc(r[1]) + '</span>' + (cols[2] ? '<span class="num">' + esc(r[2]) + '</span>' : '') + '</li>';
    }).join('') : '<li class="rep-none">' + esc(empty) + '</li>';
    return '<section class="card" aria-labelledby="' + id + '"><div class="card-head"><h2 class="card-title" id="' + id + '">' + esc(title) + '</h2></div>' +
      (rows.length ? head : '') + '<ul class="rep-list' + (cols[2] ? '' : ' rep-2') + '">' + body + '</ul></section>';
  }

  function csvCell(v) { var t = String(v == null ? '' : v); return /[";\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }
  function toCsv(R) {
    var L = [], by = R.by_status || {};
    function row() { L.push(Array.prototype.map.call(arguments, csvCell).join(';')); }
    row('MOVA · Relatório'); row('Período', dmy(R.from) + ' a ' + dmy(R.to));
    row('Pedidos', R.orders); row('Entregues', num(by.delivered)); row('Cancelados', num(by.cancelled));
    row('Receita confirmada (Kz)', num(R.revenue)); row('Pagamentos confirmados', R.paid); row('Fretes cobrados (Kz)', num(R.fees)); row('Clientes novos', R.new_customers);
    L.push(''); row('Dia', 'Pedidos', 'Receita confirmada (Kz)');
    (R.days || []).forEach(function (d) { row(dmy(d.d), d.orders, num(d.revenue)); });
    L.push(''); row('Loja', 'Pedidos', 'Receita confirmada (Kz)');
    (R.stores || []).forEach(function (s) { row(s.name, s.orders, num(s.revenue)); });
    L.push(''); row('Produto', 'Unidades', 'Pedidos');
    (R.products || []).forEach(function (p) { row(p.name, p.qty, p.orders); });
    L.push(''); row('Método de pagamento', 'Pagamentos', 'Valor (Kz)');
    (R.methods || []).forEach(function (m) { row(m.method, m.n, num(m.amount)); });
    L.push(''); row('Entregador', 'Entregas');
    (R.couriers || []).forEach(function (c) { row(c.name, c.deliveries); });
    return '﻿' + L.join('\r\n') + '\r\n';
  }
  function download(name, text) {
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8' }), url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function view(el) {
    el.innerHTML =
      '<div class="mod-head"><div><h2 class="mod-title">Relatórios</h2>' +
      '<p class="card-sub">Pedidos, receita, lojas, produtos e entregadores. Os números vêm da base de dados; nada é estimado.</p></div></div>' +
      '<div class="toolbar"><div class="fchips" role="group" aria-label="Período">' +
      PRESETS.map(function (p) { return '<button class="fchip" type="button" data-p="' + p[0] + '" aria-pressed="' + (S.preset === p[0]) + '">' + p[1] + '</button>'; }).join('') + '</div></div>' +
      '<div class="rep-custom" id="rp-custom"' + (S.preset === 'custom' ? '' : ' hidden') + '>' +
      '<label class="gate-label" for="rp-from">De</label><input class="gate-input" id="rp-from" type="date" value="' + esc(S.from) + '">' +
      '<label class="gate-label" for="rp-to">Até</label><input class="gate-input" id="rp-to" type="date" value="' + esc(S.to) + '">' +
      '<button class="btn btn-sm" type="button" id="rp-go">Ver relatório</button></div>' +
      '<div class="gate-error form-error" id="rp-err" role="alert" hidden></div>' +
      '<div id="rp-body"><p class="card-sub" role="status">A carregar…</p></div>';
    var body = el.querySelector('#rp-body'), errBox = el.querySelector('#rp-err'), seq = 0, report = null;

    function showErr(t) { errBox.textContent = t || ''; errBox.hidden = !t; }

    function paint() {
      var R = report, by = R.by_status || {}, cancelled = num(by.cancelled), delivered = num(by.delivered);
      var stats = [
        ['Pedidos', int(R.orders)], ['Entregues', int(delivered)], ['Cancelados', int(cancelled) + (R.orders ? ' (' + pct(cancelled, R.orders) + ')' : '')], ['Clientes novos', int(R.new_customers)],
        ['Receita confirmada', kz(num(R.revenue))], ['Pagamentos confirmados', int(R.paid)], ['Valor médio', R.paid > 0 ? kz(num(R.revenue) / R.paid) : '—'], ['Fretes cobrados', kz(num(R.fees))]
      ];
      var span = diffDays(R.from, R.to) + 1;
      body.innerHTML =
        '<section class="card" aria-labelledby="h-rs"><div class="card-head"><div><h2 class="card-title" id="h-rs">Resumo</h2>' +
        '<p class="card-sub">' + (R.from === R.to ? esc(dmy(R.from)) : esc(dmy(R.from)) + ' a ' + esc(dmy(R.to)) + ' · ' + span + ' dias') + '</p></div>' +
        '<button class="mini" type="button" id="rp-csv">' + ic('receipt', 16) + 'Descarregar CSV</button></div>' +
        '<div class="rep-stats">' + stats.map(function (x) { return '<div class="stat"><div class="stat-l">' + esc(x[0]) + '</div><div class="stat-v">' + esc(x[1]) + '</div></div>'; }).join('') + '</div>' +
        (R.orders > 0 ?
          '<div class="chart-wrap"><div class="rep-chart-head"><div class="chart-title">' + (S.metric === 'orders' ? 'Pedidos' : 'Receita confirmada') + (span > 62 ? ' por semana' : ' por dia') + '</div>' +
          '<div class="fchips" role="group" aria-label="Medida do gráfico"><button class="fchip" type="button" data-m="orders" aria-pressed="' + (S.metric === 'orders') + '">Pedidos</button><button class="fchip" type="button" data-m="revenue" aria-pressed="' + (S.metric === 'revenue') + '">Receita</button></div></div>' +
          '<div id="rp-chart">' + chartSvg(R.days || [], S.metric) + '</div></div>' :
          '<p class="chart-note">Sem pedidos neste período. Quando houver pedidos, os números e o gráfico aparecem aqui.</p>') +
        '<p class="fhint rep-note">Receita = pagamentos confirmados de pedidos feitos neste período. Os rankings não contam pedidos cancelados.</p></section>' +
        '<div class="rep-grid">' +
        listCard('h-rl', 'Lojas com mais pedidos', ['Loja', 'Pedidos', 'Receita'], (R.stores || []).map(function (s) { return [s.name, int(s.orders), kz(num(s.revenue))]; }), 'Ainda sem pedidos.') +
        listCard('h-rp', 'Produtos mais pedidos', ['Produto', 'Unidades', 'Pedidos'], (R.products || []).map(function (p) { return [p.name, int(p.qty), int(p.orders)]; }), 'Ainda sem pedidos.') +
        listCard('h-rm', 'Pagamentos confirmados por método', ['Método', 'Pagamentos', 'Valor'], (R.methods || []).map(function (m) { return [m.method, int(m.n), kz(num(m.amount))]; }), 'Ainda sem pagamentos confirmados.') +
        listCard('h-rc', 'Entregadores', ['Entregador', 'Entregas'], (R.couriers || []).map(function (c) { return [c.name, int(c.deliveries)]; }), 'Ainda sem entregas feitas.') +
        '</div>';
      var csv = body.querySelector('#rp-csv');
      if (csv) { csv.onclick = function () { download('mova-relatorio-' + R.from + '_' + R.to + '.csv', toCsv(R)); toast('Relatório descarregado.'); }; }
      body.querySelectorAll('[data-m]').forEach(function (b) {
        b.onclick = function () {
          S.metric = b.getAttribute('data-m');
          body.querySelectorAll('[data-m]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
          body.querySelector('#rp-chart').innerHTML = chartSvg(R.days || [], S.metric);
          var t = body.querySelector('.rep-chart-head .chart-title'); if (t) { t.textContent = (S.metric === 'orders' ? 'Pedidos' : 'Receita confirmada') + (span > 62 ? ' por semana' : ' por dia'); }
        };
      });
    }

    function load() {
      var r = range();
      if (!r.from || !r.to) { showErr('Escolhe as duas datas.'); return; }
      if (r.to < r.from) { showErr('A data final tem de ser igual ou depois da inicial.'); return; }
      if (diffDays(r.from, r.to) > 366) { showErr('O período máximo é de um ano.'); return; }
      showErr(''); var my = ++seq;
      body.innerHTML = '<p class="card-sub" role="status">A carregar…</p>';
      api('POST', '/rest/v1/rpc/admin_report', { body: { p_from: r.from, p_to: r.to } }).then(function (res) {
        if (!alive(el) || my !== seq) { return; }
        if (!res.ok || !res.data) {
          body.innerHTML = '<div class="empty"><p>' + esc(res.error || 'Não foi possível carregar o relatório.') + '</p><button class="btn btn-sm" type="button" id="rp-retry">Tentar de novo</button></div>';
          body.querySelector('#rp-retry').onclick = load; return;
        }
        report = res.data; paint();
      });
    }

    el.querySelector('.fchips').onclick = function (e) {
      var b = e.target.closest ? e.target.closest('[data-p]') : null;
      if (!b) { return; }
      S.preset = b.getAttribute('data-p');
      Array.prototype.forEach.call(el.querySelectorAll('.toolbar [data-p]'), function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      var custom = el.querySelector('#rp-custom'); custom.hidden = S.preset !== 'custom';
      if (S.preset === 'custom') {
        if (!S.from) { S.from = shift(today(), -29); S.to = today(); el.querySelector('#rp-from').value = S.from; el.querySelector('#rp-to').value = S.to; }
        el.querySelector('#rp-from').focus(); return;
      }
      load();
    };
    el.querySelector('#rp-go').onclick = function () { S.from = el.querySelector('#rp-from').value; S.to = el.querySelector('#rp-to').value; load(); };
    load();
  }

  A.register('relatorios', { mount: function (el) { view(el); } });
})();
