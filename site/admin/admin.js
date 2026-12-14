/* MOVA Administração: layout, dashboard e entrada protegida.
   - Entrada: Supabase Auth (Gmail + palavra-passe) com a chave PÚBLICA de /config.js. O painel só abre se a
     conta estiver na tabela "admins". Essa tabela só se escreve no servidor, por isso ninguém se torna
     administrador por conta própria. Este ecrã de entrada é só experiência de utilização: a proteção real dos
     dados está nas políticas RLS da base de dados.
   - Primeiro acesso: enquanto não existir administrador, a entrada mostra "Criar conta de administrador"
     (Gmail, telemóvel e palavra-passe). A conta é criada pela Edge Function "admin-setup", uma única vez; depois
     a porta fecha para sempre (regra aplicada na base de dados). Sem confirmação e sem recuperação de palavra-passe.
   - Os valores do dashboard são lidos da base de dados (função admin_overview + últimas encomendas).
     Se a leitura falhar, aparecem a zero com um aviso, nunca inventados.
   - Os módulos (Categorias, Lojas, Produtos, Encomendas, Entregadores) estão em admin/modules.js e usam a ponte
     window.MovaAdmin (pedidos autenticados, envio de imagens, avisos). Cada pedido passa pelo RLS.
   - Os dados de demonstração só aparecem com o interruptor ligado e vêm sempre identificados. */
(function () {
  'use strict';

  /* Sem o cabeçalho X-Frame-Options (o GitHub Pages não deixa defini-lo), o painel recusa-se a abrir dentro de outro
     site: esconde-se e não arranca. Evita que alguém o ponha por baixo de uma página falsa para enganar cliques. */
  try {
    if (window.top !== window.self) { document.documentElement.style.display = 'none'; return; }
  } catch (e) { document.documentElement.style.display = 'none'; return; }

  /* ---------------------------------------------------------------- Autenticação */
  var CFG = window.MOVA_CONFIG || {};
  var SESSION_KEY = 'mova.admin.session';

  var Auth = {
    ready: !!(CFG.supabaseUrl && CFG.supabaseKey),
    call: function (method, path, body, token) {
      var headers = { apikey: CFG.supabaseKey, 'Content-Type': 'application/json' };
      if (token) { headers.Authorization = 'Bearer ' + token; }
      return fetch(CFG.supabaseUrl + path, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined })
        .then(function (r) {
          return r.text().then(function (t) {
            var data = null;
            try { data = t ? JSON.parse(t) : null; } catch (e) { data = null; }
            return { ok: r.ok, status: r.status, data: data };
          });
        });
    },
    load: function () {
      try { var raw = window.localStorage.getItem(SESSION_KEY); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
    },
    save: function (s) { try { window.localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (e) { /* sem armazenamento: a sessão dura só esta página */ } },
    clear: function () { try { window.localStorage.removeItem(SESSION_KEY); } catch (e) { /* nada a limpar */ } },
    fromToken: function (d) {
      return { access_token: d.access_token, refresh_token: d.refresh_token, expires_at: d.expires_at || (Math.floor(Date.now() / 1000) + (d.expires_in || 3600)), user: { id: d.user && d.user.id, email: d.user && d.user.email } };
    },
    signIn: function (email, password) {
      return Auth.call('POST', '/auth/v1/token?grant_type=password', { email: email, password: password }).then(function (r) {
        if (r.ok && r.data && r.data.access_token) { var s = Auth.fromToken(r.data); Auth.save(s); return { session: s }; }
        if (r.status === 400 || r.status === 401) { return { error: 'Gmail ou palavra-passe incorretos.' }; }
        if (r.status === 429) { return { error: 'Demasiadas tentativas. Espera um pouco e tenta de novo.' }; }
        return { error: 'Não foi possível entrar agora. Tenta de novo dentro de instantes.' };
      }, function () { return { error: 'Sem ligação ao servidor. Verifica a internet e tenta de novo.' }; });
    },
    current: function () {
      var s = Auth.load();
      if (!s || !s.access_token) { return Promise.resolve(null); }
      if (s.expires_at - 30 > Math.floor(Date.now() / 1000)) { return Promise.resolve(s); }
      return Auth.call('POST', '/auth/v1/token?grant_type=refresh_token', { refresh_token: s.refresh_token }).then(function (r) {
        if (r.ok && r.data && r.data.access_token) { var n = Auth.fromToken(r.data); Auth.save(n); return n; }
        Auth.clear(); return null;
      }, function () { return null; });
    },
    isAdmin: function (s) {
      return Auth.call('GET', '/rest/v1/admins?select=user_id&limit=1', null, s.access_token).then(function (r) {
        return !!(r.ok && r.data && r.data.length === 1 && r.data[0].user_id === s.user.id);
      }, function () { return false; });
    },
    signOut: function () {
      var s = Auth.load();
      Auth.clear();
      if (s && s.access_token) { Auth.call('POST', '/auth/v1/logout', null, s.access_token).then(function () {}, function () {}); }
    }
  };

  /* Primeiro acesso: Edge Function "admin-setup" (pública; quem manda é a base de dados, que só aceita uma vez). */
  var Setup = {
    call: function (body) {
      return fetch(CFG.supabaseUrl + '/functions/v1/admin-setup', {
        method: 'POST',
        headers: { apikey: CFG.supabaseKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }).then(function (r) {
        return r.text().then(function (t) {
          var data = null;
          try { data = t ? JSON.parse(t) : null; } catch (e) { data = null; }
          return { ok: r.ok, status: r.status, data: data };
        });
      });
    },
    /* true = ainda sem administrador; false = já criado; null = não foi possível saber (mostra-se o login). */
    isOpen: function () {
      /* Limite de 6 s: se o servidor não responder, mostra-se o login em vez de ficar à espera. */
      var limit = new Promise(function (resolve) { window.setTimeout(function () { resolve(null); }, 6000); });
      var ask = Setup.call({ action: 'status' }).then(function (r) {
        return r.ok && r.data && typeof r.data.open === 'boolean' ? r.data.open : null;
      }, function () { return null; });
      return Promise.race([ask, limit]);
    },
    create: function (email, phone, password) {
      return Setup.call({ action: 'create', email: email, phone: phone, password: password }).then(function (r) {
        if (r.ok && r.data && r.data.ok === true) { return { ok: true }; }
        return { error: (r.data && r.data.error) || 'create_failed' };
      }, function () { return { error: 'network' }; });
    },
    messages: {
      setup_closed: 'A conta de administrador já foi criada. Entra com o teu Gmail e a tua palavra-passe.',
      invalid_email: 'Escreve um endereço Gmail válido (nome@gmail.com).',
      invalid_phone: 'Escreve um número de telemóvel válido (por exemplo 923 000 000).',
      invalid_password: 'A palavra-passe tem de ter pelo menos 8 caracteres.',
      email_exists: 'Este Gmail já está registado. Se já criaste a conta, entra com ele.',
      network: 'Sem ligação ao servidor. Verifica a internet e tenta de novo.',
      fallback: 'Não foi possível criar a conta agora. Tenta de novo dentro de instantes.'
    }
  };

  var NAV = [
    { id: 'visao-geral', label: 'Visão geral', icon: 'dash', text: '' },
    { id: 'pagina-inicial', label: 'Página inicial', icon: 'home', text: 'O que aparece no ecrã principal da app.' },
    { id: 'lojas', label: 'Lojas', icon: 'store', text: 'Gestão de lojas e restaurantes.' },
    { id: 'categorias', label: 'Categorias', icon: 'grid', text: 'Gestão das categorias do marketplace.' },
    { id: 'produtos-e-menus', label: 'Produtos e menus', icon: 'box', text: 'Gestão de produtos e menus das lojas.' },
    { id: 'precos', label: 'Preços e margem', icon: 'percent', text: 'Percentagem em todos os preços de uma vez; preço próprio por produto.' },
    { id: 'encomendas', label: 'Encomendas', icon: 'receipt', text: 'Acompanhamento das encomendas.' },
    { id: 'pagamentos', label: 'Pagamentos', icon: 'wallet', text: 'Controlo de pagamentos.' },
    { id: 'clientes', label: 'Clientes', icon: 'users', text: 'Clientes, melhores clientes, editar, bloquear e remover.' },
    { id: 'frete', label: 'Entrega e frete', icon: 'bike', text: 'Frete por loja ou igual para todas, entrega grátis, Poupe e sugestões.' },
    { id: 'avaliacoes', label: 'Avaliações', icon: 'star', text: 'O que os clientes dizem das lojas e dos entregadores.' },
    { id: 'notificacoes', label: 'Notificações', icon: 'bell', text: 'Enviar avisos e ofertas aos clientes.' },
    { id: 'automaticos', label: 'Automáticos', icon: 'clock', text: 'Avisos automáticos e avisos programados por hora.' },
    { id: 'aparencia', label: 'Festas e aparência', icon: 'sparkle', text: 'Festas (Natal, aniversário…) e modo preto do site.' },
    { id: 'entregadores', label: 'Entregadores', icon: 'bike', text: 'Gestão de entregadores.' },
    { id: 'promocoes', label: 'Promoções', icon: 'percent', text: 'Gestão de descontos e campanhas.' },
    { id: 'relatorios', label: 'Relatórios', icon: 'chart', text: 'Estatísticas e relatórios.' },
    { id: 'configuracoes', label: 'Configurações', icon: 'sliders', text: 'Pagamentos, webhook e outras configurações.' }
  ];

  var REAL = { orders: 0, pending: 0, stores: 0, customers: 0, revenue: 0, paid: 0, couriers: 0, recent: [], top: [], activity: [], week: [0, 0, 0, 0, 0, 0, 0], avgTime: '' };
  var DEMO = {
    orders: 128, pending: 9, stores: 14, customers: 342, revenue: 1184500, paid: 128, couriers: 11, avgTime: '34 min',
    week: [12, 18, 15, 22, 19, 27, 15],
    recent: [
      { id: 'MV-2048', cust: 'Ana Paula', store: 'Burger House', val: 9500, st: 'pend', date: 'Hoje, 14:30' },
      { id: 'MV-2047', cust: 'Carlos Mendes', store: 'Pizza Lovers', val: 8500, st: 'prep', date: 'Hoje, 14:12' },
      { id: 'MV-2046', cust: 'Joana Kiala', store: 'Sabor de Casa', val: 7500, st: 'way', date: 'Hoje, 13:48' },
      { id: 'MV-2045', cust: 'Pedro Sambo', store: 'Supermercado Ideal', val: 12300, st: 'done', date: 'Hoje, 12:05' },
      { id: 'MV-2044', cust: 'Luísa Chivela', store: 'Farmácia Saúde+', val: 2800, st: 'done', date: 'Ontem, 19:40' },
      { id: 'MV-2043', cust: 'Manuel Tchipita', store: 'Padaria Central', val: 3100, st: 'cancel', date: 'Ontem, 18:22' }
    ],
    activity: [
      { icon: 'store', t: 'Loja "Burger House" adicionada', m: 'Hoje, 11:20' },
      { icon: 'grid', t: 'Categoria "Padarias" atualizada', m: 'Hoje, 10:05' },
      { icon: 'percent', t: 'Promoção "Combo Clássico" criada', m: 'Ontem, 17:40' },
      { icon: 'bike', t: 'Entregador cadastrado', m: 'Ontem, 15:12' },
      { icon: 'box', t: 'Produto "Hambúrguer Especial" atualizado', m: 'Ontem, 09:30' }
    ]
  };
  var STATUS = { pend: 'Pendente', prep: 'Em preparação', way: 'A caminho', done: 'Entregue', cancel: 'Cancelada' };

  var DataSource = { overview: function (demo) { return demo ? DEMO : REAL; } };

  var state = { route: 'visao-geral', sub: '', demo: false };
  var $ = function (id) { return document.getElementById(id); };
  var page = $('page'), side = $('side'), scrim = $('scrim'), menuBtn = $('menu-btn'), bell = $('bell'), bellPop = $('bell-pop');
  var toastTimer = null;
  var started = false;

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ic(name, size, cls) {
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" width="' + size + '" height="' + size + '" aria-hidden="true"><use href="#i-' + name + '" xlink:href="#i-' + name + '"/></svg>';
  }
  function kz(n) { return 'Kz ' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function int(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function findNav(id) { for (var i = 0; i < NAV.length; i++) { if (NAV[i].id === id) { return NAV[i]; } } return null; }

  function toast(msg) {
    var t = $('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3800);
  }

  /* ---------------------------------------------------------------- Pedidos ao Supabase com a sessão do administrador
     Tudo passa pelo RLS: só uma conta que está em "admins" consegue ler/escrever o que os módulos usam. */
  function friendlyError(status, d) {
    var code = d && d.code, msg = String((d && (d.message || d.error)) || '');
    if (code === '23505') { if (/coupons_code_key/.test(msg)) { return 'Já existe um código de desconto com este nome. Escolhe outro.'; } return /slug/.test(msg) ? 'Já existe um registo com este nome.' : 'Já existe um registo igual.'; }
    if (code === '23514') {
      if (/payment_methods_active_needs_details/.test(msg)) { return 'Para ativar este método, preenche os dados para pagar (IBAN ou número).'; }
      if (/app_settings_webhook/.test(msg)) { return 'O endereço do webhook não é válido: tem de começar por https:// e ser público.'; }
      if (/promotions_period_check/.test(msg)) { return 'A data de fim tem de ser depois da data de início.'; }
      if (/promotions_target_url/.test(msg)) { return 'O endereço do site tem de começar por https://.'; }
      if (/promotions_one_target/.test(msg)) { return 'Escolhe só um destino para o banner.'; }
      return 'Algum valor não é válido (por exemplo, o preço antigo tem de ser maior que o preço).';
    }
    /* Mensagens escritas por nós nas funções da base de dados (já em português). */
    if (code === 'P0001' && msg) { return msg; }
    if (code === '23503') { return 'Este registo está ligado a outros e não pode ser alterado assim.'; }
    if (code === '42501' || status === 403) { return 'Sem permissão para esta ação.'; }
    if (status === 401) { return 'A sessão terminou. Entra de novo.'; }
    if (status === 404 || code === 'PGRST202') { return 'Falta uma atualização na base de dados. Avisa a equipa técnica.'; }
    return 'Não foi possível concluir agora. Tenta de novo dentro de instantes.';
  }
  /* api('GET', '/rest/v1/stores?select=*', { body, prefer, headers }) → { ok, status, data, count, error } */
  function api(method, path, opts) {
    opts = opts || {};
    return Auth.current().then(function (s) {
      if (!s) { showGate('A tua sessão terminou. Entra de novo.'); return { ok: false, status: 401, data: null, error: 'A sessão terminou. Entra de novo.' }; }
      var headers = { apikey: CFG.supabaseKey, Authorization: 'Bearer ' + s.access_token };
      if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; }
      if (opts.prefer) { headers.Prefer = opts.prefer; }
      return fetch(CFG.supabaseUrl + path, { method: method, headers: headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined }).then(function (r) {
        var range = r.headers.get('content-range'), m = range && /\/(\d+)$/.exec(range);
        return r.text().then(function (t) {
          var d = null;
          try { d = t ? JSON.parse(t) : null; } catch (e) { d = null; }
          var res = { ok: r.ok, status: r.status, data: d, count: m ? parseInt(m[1], 10) : null };
          if (!r.ok) { res.error = friendlyError(r.status, d); if (r.status === 401) { Auth.clear(); showGate('A tua sessão terminou. Entra de novo.'); } }
          return res;
        });
      }, function () { return { ok: false, status: 0, data: null, error: 'Sem ligação ao servidor. Verifica a internet e tenta de novo.' }; });
    });
  }
  /* Imagens do catálogo (bucket público "catalog"; só administradores escrevem).
     Cada envio tem um nome novo (com data), por isso o navegador pode guardar a imagem por muito tempo. */
  function uploadImage(path, blob) {
    return Auth.current().then(function (s) {
      if (!s) { return { ok: false, error: 'A sessão terminou. Entra de novo.' }; }
      return fetch(CFG.supabaseUrl + '/storage/v1/object/catalog/' + path, {
        method: 'POST',
        headers: { apikey: CFG.supabaseKey, Authorization: 'Bearer ' + s.access_token, 'Content-Type': blob.type || 'image/webp', 'x-upsert': 'false', 'cache-control': 'max-age=31536000' },
        body: blob
      }).then(function (r) {
        return r.ok ? { ok: true } : { ok: false, error: r.status === 413 ? 'A imagem é demasiado grande (máximo 5 MB).' : 'Não foi possível enviar a imagem. Tenta de novo.' };
      }, function () { return { ok: false, error: 'Sem ligação ao servidor. Verifica a internet e tenta de novo.' }; });
    });
  }
  /* Caminho do bucket "catalog", ou imagem da biblioteca da MOVA (/media/…), ou endereço https completo. */
  function publicUrl(path) {
    if (!path) { return ''; }
    if (/^https:\/\//i.test(path) || path.charAt(0) === '/') { return path; }
    return CFG.supabaseUrl + '/storage/v1/object/public/catalog/' + path;
  }
  function avatarUrl(path) { return path ? CFG.supabaseUrl + '/storage/v1/object/public/avatars/' + path : ''; }

  /* Ficheiros do bucket privado (comprovativos): endereço assinado, válido 5 minutos. */
  function signedUrl(bucket, path) {
    return api('POST', '/storage/v1/object/sign/' + bucket + '/' + encodeURI(path), { body: { expiresIn: 300 } }).then(function (r) {
      var u = r.ok && r.data && r.data.signedURL;
      if (!u) { return { ok: false, error: 'Não foi possível abrir o ficheiro. Tenta de novo.' }; }
      return { ok: true, url: CFG.supabaseUrl + '/storage/v1' + (u.charAt(0) === '/' ? '' : '/') + u };
    });
  }

  /* Sino: notificações do administrador (encomenda nova, comprovativo recebido…). Atualiza de 15 em 15 segundos.
     Cada notificação nova aparece também num aviso em baixo, com som; tocar nela abre a encomenda. */
  var Bell = { items: [], timer: null, busy: false, seen: null };
  var KIND_ICON = { new_order: 'receipt', proof: 'image', payment_in: 'wallet', payment_ok: 'wallet', new_customer: 'users', review: 'star', delivered: 'check', on_the_way: 'bike', preparing: 'clock' };
  var KIND_ROUTE = { new_customer: 'clientes', review: 'avaliacoes' };   // avisos sem encomenda: tocar abre esta página
  function bellUser() { var s = Auth.load(); return s && s.user && s.user.id; }
  function bellRender() {
    var unread = Bell.items.filter(function (n) { return !n.is_read; }).length, dot = $('bell-dot'), body = $('bell-body');
    dot.hidden = unread === 0;
    dot.textContent = unread > 9 ? '9+' : String(unread);
    bell.setAttribute('aria-label', unread ? 'Notificações (' + unread + ' por ler)' : 'Notificações');
    if (!Bell.items.length) {
      body.innerHTML = '<div class="pop-empty"><span class="pop-ico">' + ic('bell', 22) + '</span><strong>Sem notificações</strong><span>As encomendas novas e os comprovativos recebidos aparecem aqui.</span></div>';
      return;
    }
    body.innerHTML = '<ul class="pop-list">' + Bell.items.map(function (n) {
      var inner = '<span class="pop-item-ico">' + ic(KIND_ICON[n.kind] || 'bell', 18) + '</span><span class="pop-item-txt"><span class="pop-item-t">' + (n.is_read ? '' : '<i class="pop-unread" aria-label="Por ler"></i>') + esc(n.title) + '</span>' +
        (n.body ? '<span class="pop-item-b">' + esc(n.body) + '</span>' : '') + '<span class="pop-item-w">' + esc(whenText(n.created_at)) + (n.order_id ? ' · Abrir encomenda' : '') + '</span></span>';
      return '<li>' + (n.order_id ? '<a class="pop-item" href="#encomendas/' + esc(n.order_id) + '" data-n="' + esc(n.id) + '" data-order="' + esc(n.order_id) + '">' + inner + '</a>' : (KIND_ROUTE[n.kind] ? '<a class="pop-item" href="#' + KIND_ROUTE[n.kind] + '" data-n="' + esc(n.id) + '">' + inner + '</a>' : '<div class="pop-item" data-n="' + esc(n.id) + '">' + inner + '</div>')) + '</li>';
    }).join('') + '</ul>' + (unread ? '<button class="mini pop-all" type="button" id="bell-read">Marcar todas como lidas</button>' : '');
  }
  /* Abre a encomenda mesmo que o endereço já seja esse (nesse caso volta a carregá-la). */
  function openOrder(orderId, notifId) {
    if (notifId) { bellMark('&id=eq.' + encodeURIComponent(notifId)); }
    var target = '#encomendas/' + orderId;
    if (window.location.hash === target) { onRoute(true); } else { window.location.hash = target; }
  }
  function alertSound(kind) {
    if (!window.MovaSound) { return; }
    window.MovaSound.play(kind === 'new_order' ? 'newOrder' : (kind === 'proof' ? 'bell' : 'pay'));
  }
  function dismissAlert(box) { if (box && box.parentNode) { box.parentNode.removeChild(box); } }
  /* Aviso em baixo: "Novo pedido" / "Comprovativo recebido", com Ver, Aprovar e Recusar. */
  function showAlert(n) {
    var host = $('alerts');
    if (!host) { return; }
    while (host.children.length >= 3) { host.removeChild(host.firstChild); }
    var box = document.createElement('div'), actionable = !!n.order_id && (n.kind === 'new_order' || n.kind === 'proof');
    box.className = 'alert-card kind-' + (n.kind || 'info');
    box.setAttribute('role', 'status');
    box.innerHTML = '<span class="alert-ico">' + ic(KIND_ICON[n.kind] || 'bell', 22) + '</span><div class="alert-main"><strong>' + esc(n.title) + '</strong>' + (n.body ? '<span class="alert-b">' + esc(n.body) + '</span>' : '') +
      '<div class="alert-actions">' + (n.order_id ? '<button class="btn btn-sm" type="button" data-a="open">Ver encomenda</button>' : (KIND_ROUTE[n.kind] ? '<button class="btn btn-sm" type="button" data-a="route">Abrir</button>' : '')) + '</div>' +
      '<div class="alert-reject" hidden><input class="gate-input" type="text" maxlength="200" placeholder="Motivo da recusa (o cliente vê)" aria-label="Motivo da recusa"><button class="btn btn-sm btn-danger" type="button" data-a="no-send">Recusar pagamento</button></div>' +
      '<div class="alert-err" role="alert" hidden></div></div><button class="alert-x" type="button" data-a="close" aria-label="Fechar aviso">' + ic('x', 18) + '</button>';
    host.appendChild(box);
    var acts = box.querySelector('.alert-actions'), err = box.querySelector('.alert-err');
    function fail(msg) { err.textContent = msg; err.hidden = false; box.querySelectorAll('button').forEach(function (b) { b.disabled = false; }); }
    function review(decision, note) {
      box.querySelectorAll('button').forEach(function (b) { b.disabled = true; }); err.hidden = true;
      api('POST', '/rest/v1/rpc/review_payment', { body: { p_order: n.order_id, p_decision: decision, p_note: note || null } }).then(function (r) {
        if (!r.ok) { fail(r.error || 'Não foi possível guardar a decisão.'); return; }
        toast(decision === 'confirmed' ? 'Pagamento aprovado. O cliente foi avisado.' : 'Pagamento recusado. O cliente foi avisado.');
        bellMark('&id=eq.' + encodeURIComponent(n.id));
        dismissAlert(box);
        if (state.route === 'encomendas' && state.sub === n.order_id) { onRoute(false); }
      });
    }
    box.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-a]') : null;
      if (!b) { return; }
      var a = b.getAttribute('data-a');
      if (a === 'close') { dismissAlert(box); }
      else if (a === 'open') { openOrder(n.order_id, n.id); dismissAlert(box); }
      else if (a === 'route') { bellMark('&id=eq.' + encodeURIComponent(n.id)); window.location.hash = '#' + KIND_ROUTE[n.kind]; dismissAlert(box); }
      else if (a === 'ok') { review('confirmed', null); }
      else if (a === 'no') { box.querySelector('.alert-reject').hidden = false; acts.hidden = true; box.querySelector('.alert-reject input').focus(); }
      else if (a === 'no-send') {
        var note = box.querySelector('.alert-reject input').value.trim();
        if (!note) { fail('Escreve o motivo da recusa para o cliente saber o que corrigir.'); return; }
        review('rejected', note);
      }
    });
    if (actionable) {
      /* Só oferece Aprovar/Recusar quando já há comprovativo para ver. */
      api('GET', '/rest/v1/payments?select=status,proof_path&order_id=eq.' + encodeURIComponent(n.order_id) + '&order=created_at.desc&limit=1').then(function (r) {
        var p = r.ok && r.data && r.data[0];
        if (!p || !box.parentNode) { return; }
        if (p.status === 'confirmed') { acts.insertAdjacentHTML('beforeend', '<span class="alert-note">Pagamento já aprovado</span>'); }
        else if (p.proof_path) { acts.insertAdjacentHTML('beforeend', '<button class="btn btn-sm btn-ok" type="button" data-a="ok">Aprovar</button><button class="btn btn-sm btn-danger" type="button" data-a="no">Recusar</button>'); }
        else { acts.insertAdjacentHTML('beforeend', '<span class="alert-note">À espera do comprovativo</span>'); }
      });
    } else {
      window.setTimeout(function () { dismissAlert(box); }, 12000);
    }
  }
  function bellLoad() {
    var uid = bellUser();
    if (!uid || Bell.busy) { return Promise.resolve(); }
    Bell.busy = true;
    return api('GET', '/rest/v1/notifications?select=id,title,body,is_read,created_at,order_id,kind&user_id=eq.' + encodeURIComponent(uid) + '&order=created_at.desc&limit=15').then(function (r) {
      Bell.busy = false;
      if (!r.ok || !Array.isArray(r.data)) { return; }
      var first = Bell.seen === null, fresh = [];
      if (first) { Bell.seen = {}; }
      r.data.forEach(function (n) { if (!Bell.seen[n.id]) { Bell.seen[n.id] = 1; if (!first && !n.is_read) { fresh.push(n); } } });
      Bell.items = r.data; bellRender();
      if (fresh.length) {
        fresh.reverse();
        fresh.slice(-3).forEach(showAlert);
        var top = fresh.filter(function (n) { return n.kind === 'new_order'; })[0] || fresh[fresh.length - 1];
        alertSound(top.kind);
        if (state.route === 'visao-geral' && !state.demo) { overview.status = 'idle'; loadOverview(); }
      }
    });
  }
  function bellMark(filter) {
    var uid = bellUser();
    if (!uid) { return; }
    api('PATCH', '/rest/v1/notifications?user_id=eq.' + encodeURIComponent(uid) + '&is_read=eq.false' + filter, { body: { is_read: true }, prefer: 'return=minimal' }).then(function () { bellLoad(); });
  }
  function bellStart() {
    bellStop(); bellLoad();
    Bell.timer = window.setInterval(function () { if (!document.hidden) { bellLoad(); } }, 15000);
  }
  function bellStop() {
    if (Bell.timer) { window.clearInterval(Bell.timer); Bell.timer = null; }
    Bell.items = []; Bell.busy = false; Bell.seen = null;
    var host = $('alerts'); if (host) { host.innerHTML = ''; }
    if ($('bell-dot')) { bellRender(); }
  }
  /* Botão do som (ligado por defeito; a escolha fica guardada neste navegador). */
  function soundBtnRender() {
    var b = $('sound-btn');
    if (!b || !window.MovaSound) { return; }
    var on = window.MovaSound.enabled();
    b.hidden = false;
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.setAttribute('aria-label', on ? 'Som das notificações: ligado' : 'Som das notificações: desligado');
    b.innerHTML = ic(on ? 'volume' : 'volume-off', 22);
  }

  /* Ponte para os módulos (admin/modules.js). Um módulo regista-se e recebe o elemento da página. */
  var MODULES = {};
  var startHooks = [], shown = false;   // os ganchos correm sempre que o administrador entra no painel (também os que chegam depois da entrada)
  window.MovaAdmin = {
    esc: esc, ic: ic, kz: kz, int: int, toast: toast, api: api, uploadImage: uploadImage, publicUrl: publicUrl, avatarUrl: avatarUrl, whenText: whenText,
    session: function () { return Auth.load(); },
    signedUrl: signedUrl, refreshBell: function () { bellLoad(); }, onStart: function (f) { startHooks.push(f); if (shown) { try { f(); } catch (e) { /* idem */ } } },
    register: function (id, mod) { MODULES[id] = mod; if (started && state.route === id) { render(); } },
    clearSub: function () { state.sub = ''; try { window.history.replaceState(null, '', '#' + state.route); } catch (e) { /* sem histórico */ } },
    go: function (hash) { window.location.hash = hash; }
  };

  /* Números reais do dashboard (função admin_overview + últimas encomendas). */
  var overview = { status: 'idle', error: '' };
  var DB_STATUS = { pending: 'pend', preparing: 'prep', on_the_way: 'way', delivered: 'done', cancelled: 'cancel' };
  function whenText(iso) {
    var d = new Date(iso), now = new Date(), hm = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    var dayDiff = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    if (dayDiff === 0) { return 'Hoje, ' + hm; }
    if (dayDiff === 1) { return 'Ontem, ' + hm; }
    return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear() + ', ' + hm;
  }
  function loadOverview() {
    if (overview.status === 'loading') { return; }
    overview.status = 'loading';
    Promise.all([
      api('POST', '/rest/v1/rpc/admin_overview', { body: {} }),
      api('GET', '/rest/v1/orders?select=code,total,status,created_at,customers(full_name,phone,email),stores(name)&order=created_at.desc&limit=6'),
      api('POST', '/rest/v1/rpc/admin_customers', { body: { p_search: null, p_sort: 'top', p_limit: 5, p_offset: 0 } }),
      api('GET', '/rest/v1/auto_settings?select=mail_user,mail_tested_at,email_confirm_signup&limit=1'),
      api('POST', '/rest/v1/rpc/admin_gateway_status', { body: {} }),
      api('POST', '/rest/v1/rpc/admin_push_devices', { body: {} }),
      api('GET', '/rest/v1/stores?select=id&is_house=eq.false&is_active=eq.true&opens_at=is.null&limit=50'),
      api('GET', '/rest/v1/products?select=id&is_available=eq.false&limit=1000')
    ]).then(function (res) {
      var o = res[0], rec = res[1], top = res[2], ms = res[3];
      /* Lista de lançamento: o que ainda falta ligar ou preencher (cada falha de leitura simplesmente não mostra o aviso). */
      var gw = res[4] && res[4].ok && res[4].data ? res[4].data : null, devs = res[5] && res[5].ok && typeof res[5].data === 'number' ? res[5].data : null;
      REAL.launch = {
        gwKey: gw ? !!gw.key_saved : null, gwMode: gw ? gw.mode : null, devices: devs,
        noHours: res[6] && res[6].ok && Array.isArray(res[6].data) ? res[6].data.length : 0,
        hidden: res[7] && res[7].ok && Array.isArray(res[7].data) ? res[7].data.length : 0
      };
      REAL.mail = ms && ms.ok && Array.isArray(ms.data) && ms.data[0] ? { ready: !!(ms.data[0].mail_user && ms.data[0].mail_tested_at), on: ms.data[0].email_confirm_signup !== false } : null;
      REAL.top = (top && top.ok && Array.isArray(top.data) ? top.data : []).filter(function (c) { return Number(c.paid_total) > 0; });
      if (!o.ok || !o.data) {
        overview.status = 'error'; overview.error = o.error || 'Não foi possível ler os valores da base de dados.';
      } else {
        REAL.orders = o.data.orders || 0; REAL.pending = o.data.pending || 0; REAL.stores = o.data.stores || 0;
        REAL.customers = o.data.customers || 0; REAL.couriers = o.data.couriers || 0; REAL.revenue = Number(o.data.revenue) || 0; REAL.paid = o.data.paid || 0;
        REAL.week = (o.data.week && o.data.week.length === 7) ? o.data.week : [0, 0, 0, 0, 0, 0, 0];
        REAL.recent = (rec.ok && rec.data ? rec.data : []).map(function (r) {
          var c = r.customers || {};
          return { id: r.code, cust: c.full_name || c.phone || c.email || 'Cliente', store: (r.stores && r.stores.name) || '—', val: Number(r.total) || 0, st: DB_STATUS[r.status] || 'pend', date: whenText(r.created_at) };
        });
        overview.status = 'ok'; overview.error = '';
      }
      if (state.route === 'visao-geral' && !state.demo) { render(); }
    });
  }

  /* Menu lateral */
  function renderNav() {
    var out = '';
    for (var i = 0; i < NAV.length; i++) {
      var n = NAV[i];
      out += '<a href="#' + n.id + '"' + (n.id === state.route ? ' aria-current="page"' : '') + '>' + ic(n.icon, 22) + '<span>' + esc(n.label) + '</span></a>';
    }
    $('nav').innerHTML = out;
  }
  function setDrawer(open) {
    side.className = 'side' + (open ? ' is-open' : '');
    scrim.hidden = !open;
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { var a = side.querySelector('a[aria-current]') || side.querySelector('a'); if (a) { a.focus(); } }
    else if (window.innerWidth < 1024 && document.activeElement && side.contains(document.activeElement)) { menuBtn.focus(); }
  }
  function drawerOpen() { return side.className.indexOf('is-open') > -1; }

  /* Blocos do dashboard */
  function noticeHtml() {
    var d = state.demo, title, text, icon = d ? 'info' : 'db';
    if (d) {
      title = 'Modo de demonstração'; text = 'Valores fictícios, só para avaliar o desenho. Não são resultados reais da MOVA.';
    } else if (overview.status === 'ok') {
      title = 'Dados reais'; text = 'Valores lidos agora da base de dados da MOVA.';
    } else if (overview.status === 'error') {
      title = 'Não foi possível ler os valores'; text = overview.error + ' Os números abaixo estão a zero.'; icon = 'info';
    } else {
      title = 'A ler os valores…'; text = 'A buscar os números reais à base de dados.';
    }
    return '<section class="notice' + (d || overview.status === 'error' ? ' is-demo' : '') + '" aria-label="Estado dos dados"><div class="notice-body"><span class="notice-ico">' + ic(icon, 22) + '</span><div>' +
      '<div class="notice-title">' + title + '</div>' +
      '<div class="notice-text">' + esc(text) + '</div></div></div>' +
      '<div class="switch-row"><span id="sw-l">Ver dados de demonstração</span><button class="switch" id="demo-sw" type="button" role="switch" aria-checked="' + (d ? 'true' : 'false') + '" aria-labelledby="sw-l"></button></div></section>';
  }
  function kpisHtml(D) {
    var defs = [
      { icon: 'receipt', label: 'Total de encomendas', n: D.orders, v: int(D.orders), r: 'Nenhuma encomenda registada', d: 'Todas as encomendas registadas' },
      { icon: 'clock', label: 'Encomendas pendentes', n: D.pending, v: int(D.pending), r: 'Nada a aguardar', d: 'A aguardar confirmação', alert: true },
      { icon: 'store', label: 'Lojas cadastradas', n: D.stores, v: int(D.stores), r: 'Nenhuma loja cadastrada', d: 'Lojas e restaurantes' },
      { icon: 'users', label: 'Clientes', n: D.customers, v: int(D.customers), r: 'Nenhum cliente registado', d: 'Contas de clientes' },
      { icon: 'wallet', label: 'Receita registada', n: D.revenue, v: kz(D.revenue), r: 'Sem pagamentos confirmados', d: 'Pagamentos confirmados' },
      { icon: 'bike', label: 'Entregadores', n: D.couriers, v: int(D.couriers), r: 'Nenhum entregador cadastrado', d: 'Entregadores cadastrados' }
    ];
    var out = '<section class="kpis" aria-label="Indicadores">';
    for (var i = 0; i < defs.length; i++) {
      var k = defs[i];
      out += '<article class="card kpi' + (k.alert && D.pending > 0 ? ' is-alert' : '') + '"><span class="kpi-ico">' + ic(k.icon, 26) + '</span>' +
        '<div class="kpi-label">' + k.label + '</div><div class="kpi-value">' + k.v + '</div><div class="kpi-desc">' + (state.demo || k.n > 0 ? k.d : k.r) + '</div>' +
        (state.demo ? '<span class="tag tag-demo">Demo</span>' : '') + '</article>';
    }
    return out + '</section>';
  }
  function emptyHtml(icon, title, text) {
    return '<div class="empty"><span class="empty-ico">' + ic(icon, 34) + '</span><h3>' + title + '</h3><p>' + text + '</p></div>';
  }
  function ordersHtml(D) {
    var body;
    if (!D.recent.length) {
      body = emptyHtml('inbox', 'Ainda não há encomendas', 'Quando os clientes fizerem pedidos, as encomendas mais recentes aparecem aqui.');
    } else {
      body = '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Encomenda</th><th>Cliente</th><th>Estabelecimento</th><th>Valor</th><th>Estado</th><th>Data</th></tr></thead><tbody>';
      for (var i = 0; i < D.recent.length; i++) {
        var o = D.recent[i];
        body += '<tr><td class="c-id">' + esc(o.id) + '</td><td class="c-cust">' + esc(o.cust) + '</td><td class="c-store">' + esc(o.store) + '</td><td class="c-val">' + kz(o.val) + '</td>' +
          '<td class="c-status"><span class="chip st-' + o.st + '">' + STATUS[o.st] + '</span></td><td class="c-date">' + esc(o.date) + '</td></tr>';
      }
      body += '</tbody></table></div>';
    }
    return '<section class="card" aria-labelledby="h-orders"><div class="card-head"><div><h2 class="card-title" id="h-orders">Encomendas recentes</h2></div>' + (state.demo ? '<span class="tag tag-demo">Demonstração</span>' : '') + '</div>' + body + '</section>';
  }
  function topCustomersHtml(D) {
    var list = state.demo ? [{ full_name: 'Ana Paula', orders_count: 14, paid_total: 128500 }, { full_name: 'Carlos Mendes', orders_count: 11, paid_total: 96000 }, { full_name: 'Joana Kiala', orders_count: 8, paid_total: 71300 }] : (D.top || []), body;
    if (!list.length) {
      body = emptyHtml('star', 'Ainda sem clientes que pagaram', 'Os clientes que mais pagam aparecem aqui, assim que houver pagamentos confirmados.');
    } else {
      body = '<ol class="top-list">' + list.map(function (c, i) {
        return '<li><span class="top-rank">' + (i + 1) + '</span><span class="top-name">' + esc(c.full_name || c.phone || 'Cliente') + '<small>' + esc(int(c.orders_count)) + (Number(c.orders_count) === 1 ? ' encomenda' : ' encomendas') + '</small></span><strong class="num">' + kz(Number(c.paid_total)) + '</strong></li>';
      }).join('') + '</ol>' + (state.demo ? '' : '<a class="mini pop-all" href="#clientes">Ver todos os clientes</a>');
    }
    return '<section class="card" aria-labelledby="h-top"><div class="card-head"><div><h2 class="card-title" id="h-top">Melhores clientes</h2><p class="card-sub">Quem mais pagou até agora.</p></div>' + (state.demo ? '<span class="tag tag-demo">Demonstração</span>' : '') + '</div>' + body + '</section>';
  }
  function activityHtml(D) {
    var body;
    if (!D.activity.length) {
      body = emptyHtml('pulse', 'Sem atividade registada', 'As alterações feitas pela administração ficam registadas aqui.');
    } else {
      body = '<ul class="feed">';
      for (var i = 0; i < D.activity.length; i++) {
        var a = D.activity[i];
        body += '<li><span class="feed-ico">' + ic(a.icon, 20) + '</span><div><div class="feed-t">' + esc(a.t) + '</div><div class="feed-m">Administrador · ' + esc(a.m) + '</div></div></li>';
      }
      body += '</ul>';
    }
    return '<section class="card" aria-labelledby="h-act"><div class="card-head"><h2 class="card-title" id="h-act">Atividade recente</h2>' + (state.demo ? '<span class="tag tag-demo">Demonstração</span>' : '') + '</div>' + body + '</section>';
  }
  function chartSvg(week) {
    var days = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'], max = 1, i, W = 560, base = 150, plot = 104, slot = W / 7, bw = 34;
    for (i = 0; i < week.length; i++) { if (week[i] > max) { max = week[i]; } }
    var s = '<svg class="chart" viewBox="0 0 560 190" role="img" aria-label="Encomendas por dia nos últimos 7 dias"><line class="grid" x1="0" x2="560" y1="' + base + '" y2="' + base + '"/><line class="grid" x1="0" x2="560" y1="' + (base - plot / 2) + '" y2="' + (base - plot / 2) + '"/>';
    for (i = 0; i < 7; i++) {
      var d = new Date(); d.setDate(d.getDate() - (6 - i));
      var h = week[i] > 0 ? Math.max(6, Math.round(week[i] / max * plot)) : 5, x = Math.round(slot * i + (slot - bw) / 2), last = i === 6;
      s += '<rect class="' + (week[i] === 0 ? 'bar-zero' : (last ? 'bar-now' : 'bar')) + '" x="' + x + '" y="' + (base - h) + '" width="' + bw + '" height="' + h + '" rx="9"/>';
      if (week[i] > 0) { s += '<text class="val" x="' + (x + bw / 2) + '" y="' + (base - h - 8) + '" text-anchor="middle">' + week[i] + '</text>'; }
      s += '<text class="lbl" x="' + (x + bw / 2) + '" y="176" text-anchor="middle">' + (last ? 'hoje' : days[d.getDay()]) + '</text>';
    }
    return s + '</svg>';
  }
  function summaryHtml(D) {
    var has = D.orders > 0, today = D.week[6];
    var stats = [
      { l: 'Encomendas hoje', v: has ? int(today) : '0' },
      { l: 'Valor médio por pagamento', v: D.paid > 0 ? kz(D.revenue / D.paid) : '—' },
      { l: 'Tempo médio de entrega', v: D.avgTime || '—' }
    ], sh = '';
    for (var i = 0; i < stats.length; i++) { sh += '<div class="stat"><div class="stat-l">' + stats[i].l + '</div><div class="stat-v">' + stats[i].v + '</div></div>'; }
    return '<section class="card" aria-labelledby="h-sum"><div class="card-head"><div><h2 class="card-title" id="h-sum">Resumo da operação</h2></div>' +
      '<span class="city">' + ic('pin', 16) + 'Huambo, Angola</span></div><div class="stats3">' + sh + '</div>' +
      '<div class="chart-wrap"><div class="chart-title">Encomendas nos últimos 7 dias</div>' + chartSvg(D.week) +
      (has ? '' : '<p class="chart-note">Sem encomendas neste período. O gráfico preenche-se quando houver pedidos.</p>') + '</div></section>';
  }
  function quickHtml() {
    var q = [
      { to: 'lojas/novo', icon: 'store', t: 'Adicionar loja', s: 'Novo registo' },
      { to: 'produtos-e-menus/novo', icon: 'box', t: 'Adicionar produto', s: 'Novo registo' },
      { to: 'encomendas', icon: 'receipt', t: 'Ver encomendas', s: 'Abrir a lista' },
      { to: 'entregadores/novo', icon: 'bike', t: 'Cadastrar entregador', s: 'Novo registo' }
    ], out = '';
    for (var i = 0; i < q.length; i++) {
      out += '<a class="qa" href="#' + q[i].to + '"><span class="qa-ico">' + ic(q[i].icon, 22) + '</span><span><div class="qa-t">' + q[i].t + '</div><div class="qa-s">' + q[i].s + '</div></span></a>';
    }
    return '<section class="card" aria-labelledby="h-q"><div class="card-head"><div><h2 class="card-title" id="h-q">Ações rápidas</h2><p class="card-sub">Atalhos para o que a administração faz mais vezes.</p></div></div><div class="quick">' + out + '</div></section>';
  }
  /* «Falta ligar»: coisas que o dono ainda tem de fazer e que mudam o que os clientes veem. Só aparece com dados reais. */
  function todoHtml() {
    if (state.demo || overview.status !== 'ok' || !REAL.mail) { return ''; }
    var items = '';
    if (!REAL.mail.ready) {
      items += '<a class="qa" href="#automaticos"><span class="qa-ico">' + ic('info', 22) + '</span><span><div class="qa-t">Ligar o Gmail</div>' +
        '<div class="qa-s">Sem isto, quem cria conta não recebe o código de confirmação e os e-mails dos pedidos não saem. Leva 2 minutos.</div></span></a>';
    } else if (!REAL.mail.on) {
      items += '<a class="qa" href="#automaticos"><span class="qa-ico">' + ic('info', 22) + '</span><span><div class="qa-t">Pedir o código ao criar conta</div>' +
        '<div class="qa-s">O Gmail já funciona, mas o interruptor «Pedir o Gmail e um código a quem cria conta» está desligado.</div></span></a>';
    }
    var L = REAL.launch || {};
    function qa(href, t, sub) { return '<a class="qa" href="' + href + '"><span class="qa-ico">' + ic('info', 22) + '</span><span><div class="qa-t">' + t + '</div><div class="qa-s">' + sub + '</div></span></a>'; }
    if (L.gwKey === false) { items += qa('#configuracoes', 'Ligar a Kambatime (pagamento online)', 'Sem a chave da Kambatime, os clientes só podem pagar por comprovativo. Cola a chave em Configurações.'); }
    else if (L.gwKey && L.gwMode === 'test') { items += qa('#configuracoes', 'Kambatime está em modo de teste', 'Os pagamentos online são simulados. Quando fores receber a sério, guarda a chave real em Configurações.'); }
    if (L.devices === 0) { items += qa('#notificacoes', 'Ativar as notificações no teu telemóvel', 'Ainda não há nenhum telemóvel registado. Abre a app no teu telemóvel, toca em «Ativar» e testa um aviso.'); }
    if (L.noHours > 0) { items += qa('#lojas', 'Horário de ' + L.noHours + (L.noHours === 1 ? ' loja' : ' lojas'), 'Sem horário, a loja aparece sempre aberta. Preenche «Abre às» e «Fecha às» em Lojas.'); }
    if (L.hidden > 0) { items += qa('#precos', L.hidden + (L.hidden === 1 ? ' produto escondido' : ' produtos escondidos') + ' à espera de preço', 'Define o preço real em Preços e margem e liga «Disponível» para aparecerem aos clientes.'); }
    if (/\.github\.io$/i.test(location.hostname)) { items += '<div class="qa"><span class="qa-ico">' + ic('info', 22) + '</span><span><div class="qa-t">Ligar o domínio próprio</div><div class="qa-s">O site ainda está em ' + esc(location.hostname) + '. Quando o domínio estiver comprado e apontado, diz-me e eu mudo o resto (partilha, e-mails, avisos).</div></span></div>'; }
    if (!items) { return ''; }
    return '<section class="card" aria-labelledby="h-todo"><div class="card-head"><div><h2 class="card-title" id="h-todo">Falta ligar</h2><p class="card-sub">Faz isto uma vez e fica a funcionar sozinho.</p></div></div><div class="quick">' + items + '</div></section>';
  }
  function overviewHtml() {
    var D = DataSource.overview(state.demo);
    return noticeHtml() + todoHtml() + kpisHtml(D) + ordersHtml(D) + '<div class="row">' + topCustomersHtml(D) + summaryHtml(D) + '</div>' + (state.demo ? '<div class="row">' + activityHtml(D) + '</div>' : '') + quickHtml();
  }
  function moduleHtml(n) {
    return '<section class="card module" aria-labelledby="h-mod"><span class="empty-ico">' + ic(n.icon, 40) + '</span><span class="tag tag-demo">Próxima etapa</span><h2 id="h-mod">' + esc(n.label) + '</h2><p>' + esc(n.text) + ' Este módulo ainda não está disponível e será desenvolvido numa próxima etapa.</p><a class="btn" href="#visao-geral">' + ic('arrow', 18) + 'Voltar à visão geral</a></section>';
  }

  /* Render e rotas */
  function render() {
    var n = findNav(state.route) || NAV[0], mod = MODULES[n.id];
    $('page-title').textContent = n.label;
    renderNav();
    if (n.id === 'visao-geral') {
      page.innerHTML = overviewHtml();
    } else if (mod) {
      /* Cada vez que a rota muda o módulo recebe um elemento novo; se o utilizador sair, o antigo fica solto (isConnected = false). */
      page.innerHTML = '';
      var el = document.createElement('div');
      el.className = 'mod';
      page.appendChild(el);
      mod.mount(el, state.sub);
    } else {
      page.innerHTML = moduleHtml(n);
    }
    var sw = $('demo-sw');
    if (sw) { sw.onclick = function () { state.demo = !state.demo; render(); var again = $('demo-sw'); if (again) { again.focus(); } }; }
  }
  /* #lojas → módulo; #lojas/novo ou #lojas/<id> → módulo com sub-rota. */
  function onRoute(userNav) {
    var parts = (location.hash || '').replace('#', '').split('/');
    state.route = findNav(parts[0]) ? parts[0] : 'visao-geral';
    state.sub = state.route === 'visao-geral' ? '' : (parts[1] || '');
    render();
    if (state.route === 'visao-geral' && !state.demo) { loadOverview(); }
    if (drawerOpen()) { setDrawer(false); }
    if (userNav) { window.scrollTo(0, 0); }
  }

  /* Eventos */
  window.addEventListener('hashchange', function () { onRoute(true); });
  menuBtn.onclick = function () { setDrawer(!drawerOpen()); };
  $('side-close').onclick = function () { setDrawer(false); };
  scrim.onclick = function () { setDrawer(false); };
  $('logout').onclick = function () { Auth.signOut(); state.demo = false; if (drawerOpen()) { setDrawer(false); } showGate(); };
  $('search').onsubmit = function (e) { e.preventDefault(); toast('A pesquisa global será ligada aos módulos numa próxima etapa.'); };
  function setBell(open) { bellPop.hidden = !open; bell.setAttribute('aria-expanded', open ? 'true' : 'false'); }
  bell.onclick = function (e) { e.stopPropagation(); setBell(bellPop.hidden); };
  document.addEventListener('click', function (e) { if (!bellPop.hidden && !bellPop.contains(e.target)) { setBell(false); } });
  bellPop.addEventListener('click', function (e) {
    var all = e.target.closest ? e.target.closest('#bell-read') : null, one = e.target.closest ? e.target.closest('[data-n]') : null;
    if (all) { bellMark(''); return; }
    if (one && one.getAttribute('data-order')) { e.preventDefault(); setBell(false); openOrder(one.getAttribute('data-order'), one.getAttribute('data-n')); return; }
    if (one) { bellMark('&id=eq.' + encodeURIComponent(one.getAttribute('data-n'))); setBell(false); }
  });
  $('sound-btn').onclick = function () {
    if (!window.MovaSound) { return; }
    var on = !window.MovaSound.enabled();
    window.MovaSound.setEnabled(on); soundBtnRender();
    if (on) { window.MovaSound.play('tap'); }
  };
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' || e.keyCode === 27) {
      if (!bellPop.hidden) { setBell(false); bell.focus(); }
      else if (drawerOpen()) { setDrawer(false); }
    }
  });
  window.addEventListener('resize', function () { if (window.innerWidth >= 1024 && drawerOpen()) { setDrawer(false); } });

  /* Entrada: mostra o login ou o painel */
  var gate = $('gate'), appEl = $('app'), loginForm = $('login-form'), setupForm = $('setup-form'), gateLoading = $('gate-loading'), gateError = $('gate-error'), setupError = $('setup-error'), gateFatal = $('gate-fatal');

  function showGate(msg) {
    bellStop();
    appEl.hidden = true; gate.hidden = false;
    gateLoading.hidden = true; setupForm.hidden = true; loginForm.hidden = false;
    $('lg-pass').value = '';
    gateError.textContent = msg || ''; gateError.hidden = !msg;
    $('lg-submit').disabled = false; $('lg-submit').textContent = 'Entrar';
    window.setTimeout(function () { $('lg-email').focus(); }, 0);
  }
  function showSetup(msg) {
    appEl.hidden = true; gate.hidden = false;
    gateLoading.hidden = true; loginForm.hidden = true; setupForm.hidden = false;
    $('su-pass').value = ''; $('su-pass2').value = '';
    setupError.textContent = msg || ''; setupError.hidden = !msg;
    $('su-submit').disabled = false; $('su-submit').textContent = 'Criar conta e entrar';
    window.setTimeout(function () { $('su-email').focus(); }, 0);
  }
  /* Sem sessão: se ainda não há administrador mostra a criação da conta; caso contrário, o login. */
  function showEntry() {
    gateLoading.hidden = false; loginForm.hidden = true; setupForm.hidden = true;
    return Setup.isOpen().then(function (open) { return open === true ? showSetup() : showGate(); });
  }
  function showApp(session) {
    gate.hidden = true; appEl.hidden = false;
    $('me-email').textContent = session.user.email || 'Administração MOVA';
    if (!started) { started = true; onRoute(false); }
    bellStart(); soundBtnRender();
    shown = true;
    startHooks.forEach(function (f) { try { f(); } catch (e) { /* um módulo com problema não pára o painel */ } });
  }
  function fatal(msg) {
    appEl.hidden = true; gate.hidden = false; gateLoading.hidden = true; loginForm.hidden = true; setupForm.hidden = true;
    gateFatal.textContent = msg; gateFatal.hidden = false;
  }
  function enter(session) {
    return Auth.isAdmin(session).then(function (ok) {
      if (ok) { showApp(session); return; }
      Auth.signOut();
      showGate('Esta conta não tem permissão de administração.');
    });
  }

  loginForm.onsubmit = function (e) {
    e.preventDefault();
    var email = $('lg-email').value.trim(), pass = $('lg-pass').value, btn = $('lg-submit');
    if (!email || !pass) { gateError.textContent = 'Escreve o Gmail e a palavra-passe.'; gateError.hidden = false; return; }
    btn.disabled = true; btn.textContent = 'A entrar…'; gateError.hidden = true;
    Auth.signIn(email, pass).then(function (r) { return r.error ? showGate(r.error) : enter(r.session); });
  };

  setupForm.onsubmit = function (e) {
    e.preventDefault();
    var email = $('su-email').value.trim().toLowerCase(), phone = $('su-phone').value.trim(), pass = $('su-pass').value, pass2 = $('su-pass2').value, btn = $('su-submit');
    function bad(msg) { setupError.textContent = msg; setupError.hidden = false; }
    if (!/^[a-z0-9._%+-]+@gmail\.com$/.test(email)) { return bad(Setup.messages.invalid_email); }
    if (phone.replace(/\D/g, '').length < 9) { return bad(Setup.messages.invalid_phone); }
    if (pass.length < 8) { return bad(Setup.messages.invalid_password); }
    if (pass !== pass2) { return bad('As duas palavras-passe não são iguais.'); }
    btn.disabled = true; btn.textContent = 'A criar a conta…'; setupError.hidden = true;
    Setup.create(email, phone, pass).then(function (r) {
      if (r.error) {
        var msg = Setup.messages[r.error] || Setup.messages.fallback;
        if (r.error === 'setup_closed') { return showGate(msg); }
        return showSetup(msg);
      }
      /* Conta criada: entra logo, sem confirmação. */
      return Auth.signIn(email, pass).then(function (s) {
        return s.error ? showGate('Conta criada. Entra com o teu Gmail e a tua palavra-passe.') : enter(s.session);
      });
    });
  };

  if (!Auth.ready) {
    fatal('A ligação ao servidor não está configurada. Contacta a equipa técnica.');
  } else {
    Auth.current().then(function (s) { return s ? enter(s) : showEntry(); });
  }
})();
