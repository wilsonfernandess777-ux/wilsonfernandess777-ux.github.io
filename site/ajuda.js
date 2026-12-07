/* MOVA · Ajuda e contacto. Mostra só o que o administrador preencheu em Configurações > Ajuda e contacto
   (WhatsApp, telefone, e-mail, horário, um texto e «Quem somos» no fim). Leitura pública: não precisa de conta. */
(function () {
  'use strict';
  var G = window.MovaCustomer, app = document.getElementById('app');
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  function intl(s) { var d = digits(s); return d.length === 9 ? '244' + d : d; }   // 9 algarismos = número angolano sem indicativo
  var ICON = {
    wa: '<path d="M4 20l1.3-4.2A8 8 0 1 1 8.300 18.800L4 20Z"/><path d="M9.500 9c.3 2.200 2.300 4.200 4.500 4.500l1.200-1.200-1.700-.9-.8.600c-.8-.4-1.500-1.100-1.900-1.900l.6-.8-.9-1.700L9.500 9Z"/>',
    tel: '<path d="M5 4h4l2 5-2.500 1.500a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2Z"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 8 8 5.500L20 8"/>'
  };
  function channel(kind, href, name, detail) {
    return '<a class="ch" href="' + esc(href) + '"' + (kind === 'wa' ? ' target="_blank" rel="noopener noreferrer"' : '') + '><span class="ic"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      ICON[kind] + '</svg></span><span>' + esc(name) + '</span><span class="dt">' + esc(detail) + '</span></a>';
  }
  function draw(h) {
    var ch = '';
    if (h.whatsapp && intl(h.whatsapp)) { ch += channel('wa', 'https://wa.me/' + intl(h.whatsapp) + '?text=' + encodeURIComponent('Olá, preciso de ajuda com a MOVA.'), 'WhatsApp', h.whatsapp); }
    if (h.phone && intl(h.phone)) { ch += channel('tel', 'tel:+' + intl(h.phone), 'Ligar', h.phone); }
    if (h.email) { ch += channel('mail', 'mailto:' + h.email, 'E-mail', h.email); }
    var legal = '<section class="card"><h2>Informação legal</h2><p>Quem somos, as regras de uso e como tratamos os teus dados.</p>' +
      '<a class="lgl" href="/legal.html?p=quem-somos"><span>Quem somos</span></a>' +
      '<a class="lgl" href="/legal.html?p=termos"><span>Termos e responsabilidade</span></a>' +
      '<a class="lgl" href="/legal.html?p=privacidade"><span>Política de privacidade</span></a></section>';
    var intro = (h.intro || '').trim(), aboutText = (h.about_text || '').trim(), aboutTitle = (h.about_title || '').trim() || 'Quem somos';
    var about = aboutText ? '<section class="card about"><h2>' + esc(aboutTitle) + '</h2><p style="white-space:pre-line">' + esc(aboutText) + '</p></section>' : '';
    if (!ch && !intro && !about) {
      app.innerHTML = '<section class="card empty"><img src="/art/vazio.webp" alt="" width="150" height="150"><h2>Contactos em breve</h2><p>A equipa da MOVA ainda está a preparar os contactos de apoio. Para saber como vai a tua encomenda, abre «Os meus pedidos».</p><a class="cta" href="/Pedidos.dc.html">Os meus pedidos</a></section>' + legal;
      return;
    }
    app.innerHTML = '<section class="card"><h2>Precisas de ajuda?</h2><p>' + esc(intro || 'Fala connosco. Diz-nos o número da encomenda (por exemplo M-1001) para podermos ajudar mais depressa.') + '</p>' + ch +
      (h.hours ? '<p class="hrs">Atendimento: ' + esc(h.hours) + '</p>' : '') + '</section>' +
      '<section class="card"><h2>A tua encomenda</h2><p>Vês o estado de cada pedido em «Os meus pedidos».</p><a class="cta" href="/Pedidos.dc.html">Os meus pedidos</a></section>' + legal + about;
  }
  function load() {
    app.innerHTML = '<div class="spin">A carregar…</div>';
    G.api('GET', '/rest/v1/help_info?select=intro,whatsapp,phone,email,hours,about_title,about_text&limit=1', { anon: true }).then(function (r) {
      if (!r.ok) {
        app.innerHTML = '<section class="card empty"><h2>Não foi possível carregar</h2><p>Verifica a internet e tenta de novo.</p><button type="button" class="cta" id="retry">Tentar de novo</button></section>';
        document.getElementById('retry').onclick = load;
        return;
      }
      draw((r.data && r.data[0]) || {});
    });
  }
  load();
})();
