-- MOVA · Gmail sem palavra-passe de aplicação (segundo método de envio)
-- Quem não consegue criar a palavra-passe de aplicação do Google usa um pequeno script no Google Apps Script da própria conta Gmail:
-- o servidor da MOVA chama o endereço do script (protegido por um segredo) e o Google envia o e-mail a partir do Gmail do dono.
-- O endereço e o segredo vivem no Vault (GMAIL_SCRIPT_URL, GMAIL_SCRIPT_SECRET), como a palavra-passe de aplicação.

alter table public.auto_settings
  add column mail_transport text not null default 'smtp' check (mail_transport in ('smtp', 'script'));

create or replace function public.get_vault_secret(p_name text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret
  from vault.decrypted_secrets
  where name = p_name
    and p_name in ('VAPID_PRIVATE_KEY', 'PUSH_TRIGGER_SECRET', 'GMAIL_APP_PASSWORD', 'GMAIL_SCRIPT_URL', 'GMAIL_SCRIPT_SECRET',
                   'KAMBATIME_API_KEY', 'KAMBATIME_WEBHOOK_TOKEN', 'KAMBATIME_WEBHOOK_SECRET')
  limit 1
$$;

-- Há algum método de envio guardado (palavra-passe de aplicação OU script)?
create or replace function private.mail_transport_ready()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from vault.secrets s where s.name = 'GMAIL_APP_PASSWORD')
      or (exists (select 1 from vault.secrets s where s.name = 'GMAIL_SCRIPT_URL')
          and exists (select 1 from vault.secrets s where s.name = 'GMAIL_SCRIPT_SECRET'));
$$;
revoke all on function private.mail_transport_ready() from public, anon, authenticated;

create or replace function private.mail_configured()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.auto_settings a where a.id and a.mail_user is not null)
     and private.mail_transport_ready();
$$;
revoke all on function private.mail_configured() from public, anon, authenticated;

create or replace function private.email_gate_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select a.email_confirm_signup and a.mail_user is not null and a.mail_tested_at is not null
                     from public.auto_settings a where a.id), false)
     and private.mail_transport_ready();
$$;
revoke all on function private.email_gate_on() from public, anon, authenticated;

-- Guardar o Gmail com palavra-passe de aplicação: passa a ser o método em uso (o script, se houver, é apagado).
create or replace function public.admin_set_mail(p_user text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user text := lower(trim(coalesce(p_user, '')));
  v_pw   text := lower(regexp_replace(coalesce(p_password, ''), '\s', '', 'g'));
  v_id   uuid;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_user !~ '^[a-z0-9._%+-]+@(gmail|googlemail)\.com$' then
    return jsonb_build_object('ok', false, 'error', 'Escreve o teu Gmail completo (termina em @gmail.com).');
  end if;
  if v_pw <> '' then
    if v_pw !~ '^[a-z]{16}$' then
      return jsonb_build_object('ok', false, 'error', 'A palavra-passe de aplicação tem 16 letras (o Google mostra-as em 4 grupos de 4). Copia-a de novo.');
    end if;
    select s.id into v_id from vault.secrets s where s.name = 'GMAIL_APP_PASSWORD';
    if v_id is null then
      perform vault.create_secret(v_pw, 'GMAIL_APP_PASSWORD', 'Palavra-passe de aplicação do Gmail (e-mails da MOVA)');
    else
      perform vault.update_secret(v_id, v_pw);
    end if;
  elsif not exists (select 1 from vault.secrets s where s.name = 'GMAIL_APP_PASSWORD') then
    return jsonb_build_object('ok', false, 'error', 'Escreve a palavra-passe de aplicação que o Google te deu.');
  end if;
  delete from vault.secrets where name in ('GMAIL_SCRIPT_URL', 'GMAIL_SCRIPT_SECRET');
  update public.auto_settings set mail_user = v_user, mail_transport = 'smtp', mail_tested_at = null where id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.admin_set_mail(text, text) from public, anon;
grant execute on function public.admin_set_mail(text, text) to authenticated;

-- Guardar o Gmail com o script do Google (sem palavra-passe de aplicação).
create or replace function public.admin_set_mail_script(p_user text, p_url text, p_secret text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user text := lower(trim(coalesce(p_user, '')));
  v_url  text := trim(coalesce(p_url, ''));
  v_sec  text := trim(coalesce(p_secret, ''));
  v_id   uuid;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_user !~ '^[a-z0-9._%+-]+@(gmail|googlemail)\.com$' then
    return jsonb_build_object('ok', false, 'error', 'Escreve o teu Gmail completo (termina em @gmail.com).');
  end if;
  if v_url !~ '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]{20,200}/exec$' then
    return jsonb_build_object('ok', false, 'error', 'O endereço tem de ser o da aplicação web do Google (começa por https://script.google.com/macros/s/ e termina em /exec). Copia-o de novo da janela «Implementação».');
  end if;
  if v_sec !~ '^[A-Za-z0-9]{16,64}$' then
    return jsonb_build_object('ok', false, 'error', 'O segredo do código não é válido. Atualiza a página, copia o código de novo e repete a implementação.');
  end if;
  select s.id into v_id from vault.secrets s where s.name = 'GMAIL_SCRIPT_URL';
  if v_id is null then
    perform vault.create_secret(v_url, 'GMAIL_SCRIPT_URL', 'Endereço do script do Google que envia os e-mails da MOVA');
  else
    perform vault.update_secret(v_id, v_url);
  end if;
  select s.id into v_id from vault.secrets s where s.name = 'GMAIL_SCRIPT_SECRET';
  if v_id is null then
    perform vault.create_secret(v_sec, 'GMAIL_SCRIPT_SECRET', 'Segredo que protege o script do Google dos e-mails da MOVA');
  else
    perform vault.update_secret(v_id, v_sec);
  end if;
  delete from vault.secrets where name = 'GMAIL_APP_PASSWORD';
  update public.auto_settings set mail_user = v_user, mail_transport = 'script', mail_tested_at = null where id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.admin_set_mail_script(text, text, text) from public, anon;
grant execute on function public.admin_set_mail_script(text, text, text) to authenticated;

create or replace function public.admin_clear_mail()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from vault.secrets where name in ('GMAIL_APP_PASSWORD', 'GMAIL_SCRIPT_URL', 'GMAIL_SCRIPT_SECRET');
  update public.auto_settings set mail_user = null, mail_transport = 'smtp', mail_tested_at = null where id;
end;
$$;
revoke all on function public.admin_clear_mail() from public, anon;
grant execute on function public.admin_clear_mail() to authenticated;
