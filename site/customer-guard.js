/* MOVA · guarda da app do cliente.
   Corre no topo de cada ecrã do cliente. Se não houver sessão guardada neste navegador, leva o cliente ao
   ecrã "Entrar / Criar conta" (/entrar). A sessão fica guardada no navegador até o cliente terminar a sessão.
   Isto é só experiência de utilização: a proteção real dos dados está nas políticas RLS do Supabase. */
(function () {
  'use strict';
  var KEY = 'mova.customer.session';

  function load() {
    try {
      var raw = window.localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  window.MovaCustomer = {
    key: KEY,
    /* { access_token, refresh_token, expires_at, user: { id, email, phone } } ou null */
    session: load,
    signOut: function () {
      var s = load();
      try { window.localStorage.removeItem(KEY); } catch (e) { /* sem armazenamento: nada a limpar */ }
      var c = window.MOVA_CONFIG;
      if (s && s.access_token && c) {
        try {
          window.fetch(c.supabaseUrl + '/auth/v1/logout', {
            method: 'POST',
            headers: { apikey: c.supabaseKey, Authorization: 'Bearer ' + s.access_token },
            keepalive: true
          });
        } catch (e) { /* o importante é limpar este dispositivo */ }
      }
      window.location.replace('/entrar');
    }
  };

  var s = load();
  if (!(s && s.refresh_token)) {
    window.location.replace('/entrar?next=' + encodeURIComponent(window.location.pathname + window.location.search));
  }
})();
