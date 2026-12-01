/* MOVA Administração · Assistente de texto (IA).
   Um botão «Escrever com IA» junto dos campos de texto (notificações, banners, descrição de produtos e de lojas).
   - A IA (Claude Haiku, o modelo mais barato) só escreve RASCUNHOS: 3 sugestões; o administrador escolhe uma, edita se quiser e só depois guarda.
   - Nada é guardado nem enviado a clientes sem o administrador carregar em «Guardar» / «Enviar», como sempre.
   - A chave da Anthropic fica guardada no Supabase (segredo da função admin-ai), nunca no site.
   Uso: MovaAdmin.aiAttach(elementoDepoisDoQualAparece, { task, needBrief, briefLabel, briefPlaceholder, collect(), apply(opção) }) */
(function () {
  'use strict';
  var A = window.MovaAdmin;
  if (!A) { return; }
  var esc = A.esc, ic = A.ic, api = A.api, toast = A.toast;
  var status = null; // null = ainda não sabemos; { configured, limit } depois de perguntar
  var statusP = null;

  var MSG = {
    not_configured: 'A IA ainda não está ligada: falta guardar a chave da Anthropic no Supabase (README, «IA no painel»).',
    invalid_key: 'A chave da Anthropic guardada no Supabase não é válida. Confirma-a e guarda-a de novo.',
    no_credit: 'A conta da Anthropic ficou sem saldo. Adiciona crédito em console.anthropic.com e tenta de novo.',
    busy: 'A IA está ocupada neste momento. Espera uns segundos e tenta de novo.',
    rate_limited: 'Chegaste ao limite de pedidos desta hora. Tenta mais tarde (ou escreve o texto à mão).',
    unavailable: 'A IA não respondeu. Tenta de novo dentro de instantes.',
    bad_answer: 'A IA não devolveu um texto utilizável. Tenta de novo.',
    missing_input: 'Falta preencher o que a IA precisa para escrever.',
    forbidden: 'Só administradores podem usar a IA.',
    unauthorized: 'A sessão terminou. Entra de novo.'
  };

  function alive(el) { return !!(el && document.body.contains(el)); }

  function loadStatus() {
    if (status) { return Promise.resolve(status); }
    if (statusP) { return statusP; }
    statusP = api('POST', '/functions/v1/admin-ai', { body: { action: 'status' } }).then(function (r) {
      statusP = null;
      if (r.ok && r.data && r.data.ok) { status = { configured: !!r.data.configured, limit: r.data.limit_per_hour || 60 }; return status; }
      return null; // não deu para saber: deixa tentar e o erro explica
    });
    return statusP;
  }

  function optionHtml(task, o, i) {
    var body;
    if (task === 'notification') { body = '<strong>' + esc(o.title) + '</strong><span>' + esc(o.body) + '</span>'; }
    else if (task === 'banner') { body = '<strong>' + esc(o.title) + '</strong><span>' + esc(o.text) + '</span>' + (o.cta_label ? '<em class="ai-chip">Botão: ' + esc(o.cta_label) + '</em>' : ''); }
    else { body = '<span>' + esc(o.description) + '</span>'; }
    return '<li class="ai-opt"><div class="ai-opt-t">' + body + '</div><button type="button" class="mini" data-use="' + i + '">Usar este texto</button></li>';
  }

  function attach(anchor, cfg) {
    if (!anchor || !anchor.parentNode) { return null; }
    var S = { busy: false, opts: [], open: false };
    var box = document.createElement('div');
    box.className = 'fld full ai-box';
    box.innerHTML =
      '<button type="button" class="mini ai-open" aria-expanded="false">' + ic('sparkle', 16) + 'Escrever com IA</button>' +
      '<span class="fhint ai-note">Sugere 3 textos para escolheres e editares.</span>' +
      '<div class="ai-panel" hidden>' +
      '<div class="banner-info ai-off" role="status" hidden>' + ic('info', 20) + '<span></span></div>' +
      (cfg.needBrief || cfg.briefLabel ?
        '<label class="gate-label" for="ai-brief-' + cfg.task + '">' + esc(cfg.briefLabel || 'Sobre o quê?') + (cfg.needBrief ? ' <span class="req" aria-hidden="true">*</span>' : '') + '</label>' +
        '<input class="gate-input ai-brief" id="ai-brief-' + cfg.task + '" type="text" maxlength="500" autocomplete="off" placeholder="' + esc(cfg.briefPlaceholder || '') + '">' : '') +
      '<div class="ai-row"><button type="button" class="btn btn-sm ai-go">Gerar 3 sugestões</button>' +
      '<span class="fhint ai-warn">É um rascunho: confirma preços, prazos e factos antes de guardar.</span></div>' +
      '<p class="ai-msg" role="status" aria-live="polite" hidden></p>' +
      '<ul class="ai-opts" hidden></ul></div>';
    anchor.parentNode.insertBefore(box, anchor.nextSibling);

    var openBtn = box.querySelector('.ai-open'), panel = box.querySelector('.ai-panel'), off = box.querySelector('.ai-off'),
      go = box.querySelector('.ai-go'), msg = box.querySelector('.ai-msg'), list = box.querySelector('.ai-opts'), brief = box.querySelector('.ai-brief');

    function say(text, bad) { msg.textContent = text || ''; msg.hidden = !text; msg.className = 'ai-msg' + (bad ? ' ai-bad' : ''); }

    openBtn.onclick = function () {
      S.open = !S.open; panel.hidden = !S.open; openBtn.setAttribute('aria-expanded', String(S.open));
      if (!S.open) { return; }
      loadStatus().then(function (st) {
        if (!alive(box)) { return; }
        if (st && st.configured === false) {
          off.hidden = false; off.querySelector('span').textContent = MSG.not_configured;
          go.disabled = true;
        } else { off.hidden = true; go.disabled = S.busy; }
      });
      (brief || go).focus();
    };

    go.onclick = function () {
      if (S.busy) { return; }
      var input = cfg.collect ? cfg.collect() : {};
      if (input && input.error) { say(input.error, true); if (input.focus && input.focus.focus) { input.focus.focus(); } return; }
      var payload = Object.assign({ action: 'generate', task: cfg.task }, input || {});
      if (brief) { payload.brief = brief.value.trim(); if (cfg.needBrief && !payload.brief) { say('Escreve em poucas palavras sobre o quê é o texto.', true); brief.focus(); return; } }
      S.busy = true; go.disabled = true; go.textContent = 'A escrever…'; say('A IA está a escrever…'); list.hidden = true;
      api('POST', '/functions/v1/admin-ai', { body: payload }).then(function (r) {
        if (!alive(box)) { return; }
        S.busy = false; go.disabled = false; go.textContent = S.opts.length ? 'Gerar outras 3' : 'Gerar 3 sugestões';
        if (r.ok && r.data && r.data.ok && Array.isArray(r.data.options) && r.data.options.length) {
          S.opts = r.data.options; say('');
          list.innerHTML = S.opts.map(function (o, i) { return optionHtml(cfg.task, o, i); }).join(''); list.hidden = false;
          go.textContent = 'Gerar outras 3';
          return;
        }
        var code = r.data && r.data.error;
        if (code === 'not_configured') { off.hidden = false; off.querySelector('span').textContent = MSG.not_configured; go.disabled = true; say(''); return; }
        say(MSG[code] || (r.status === 0 ? r.error : MSG.unavailable), true);
      });
    };

    list.onclick = function (e) {
      var b = e.target.closest ? e.target.closest('[data-use]') : null;
      if (!b) { return; }
      var o = S.opts[Number(b.getAttribute('data-use'))];
      if (!o) { return; }
      cfg.apply(o);
      toast('Texto aplicado. Revê-o e guarda quando estiver bem.');
    };
    return box;
  }

  /* Põe um valor num campo e avisa quem estiver a ouvir (contadores, pré-visualização). */
  function setValue(node, v) {
    if (!node) { return; }
    node.value = v == null ? '' : String(v);
    node.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function selectedText(sel) {
    if (!sel || !sel.options || sel.selectedIndex < 0) { return ''; }
    var o = sel.options[sel.selectedIndex];
    return o && o.value && o.value !== '__new' ? String(o.text || '').replace(/\s*\(inativa\)\s*$/, '') : '';
  }

  A.aiAttach = attach;
  A.aiSetValue = setValue;
  A.aiSelectedText = selectedText;
})();
