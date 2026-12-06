-- MOVA · Etapa 10d · E-mail por Gmail
--   · O administrador guarda o Gmail e a palavra-passe de aplicação no painel (Automáticos). A palavra-passe vai para o Vault
--     (cifrada, nunca volta ao navegador); o endereço fica em auto_settings.mail_user.
--   · E-mails automáticos: ao administrador (nova encomenda, comprovativo, pagamento recebido, «não recebi») e aos clientes
--     com e-mail CONFIRMADO (compra, pagamento, a preparar, a caminho, entregue, cancelada). Ofertas não vão por e-mail.
--   · O cliente confirma o e-mail com um código de 6 números enviado por Gmail (10 minutos, 5 tentativas, 5 pedidos por dia).
--   · Teste de aviso no telemóvel do administrador.

-- 1) Definições
alter table public.auto_settings
  add column mail_user text check (mail_user is null or mail_user ~ '^[a-z0-9._%+-]+@(gmail|googlemail)\.com$'),
  add column email_admin_enabled boolean not null default true,
  add column email_customers_enabled boolean not null default true,
  add column mail_tested_at timestamptz;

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
    and p_name in ('VAPID_PRIVATE_KEY', 'PUSH_TRIGGER_SECRET', 'GMAIL_APP_PASSWORD')
  limit 1
$$;

create or replace function private.mail_configured()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.auto_settings a where a.id and a.mail_user is not null)
     and exists (select 1 from vault.secrets s where s.name = 'GMAIL_APP_PASSWORD');
$$;
revoke all on function private.mail_configured() from public, anon, authenticated;

-- 2) Guardar / remover o Gmail (só administrador)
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
  update public.auto_settings set mail_user = v_user, mail_tested_at = null where id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.admin_set_mail(text, text) from public, anon;
grant execute on function public.admin_set_mail(text, text) to authenticated;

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
  delete from vault.secrets where name = 'GMAIL_APP_PASSWORD';
  update public.auto_settings set mail_user = null, mail_tested_at = null where id;
end;
$$;
revoke all on function public.admin_clear_mail() from public, anon;
grant execute on function public.admin_clear_mail() to authenticated;

-- 3) Registo dos e-mails enviados (o painel mostra os últimos; nunca guarda o código de confirmação)
create table public.email_log (
  id              bigint generated always as identity primary key,
  notification_id uuid references public.notifications (id) on delete set null,
  to_email        text not null,
  subject         text not null,
  status          text not null check (status in ('sent', 'failed')),
  error           text,
  created_at      timestamptz not null default now()
);
create index email_log_created_idx on public.email_log (created_at desc);
create index email_log_note_idx on public.email_log (notification_id) where status = 'sent';
alter table public.email_log enable row level security;
create policy email_log_admin_select on public.email_log for select to authenticated using ((select public.is_admin()));
create policy email_log_admin_delete on public.email_log for delete to authenticated using ((select public.is_admin()));
revoke all on public.email_log from anon;
revoke insert, update on public.email_log from authenticated;

-- 4) Avisos novos de encomenda e pagamento seguem também por e-mail (a função decide quem recebe)
create or replace function private.notifications_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
  v_ids    uuid[];
  v_i      integer;
begin
  if not private.mail_configured() then
    return null;
  end if;
  select array_agg(n.id) into v_ids
    from new_rows n
   where n.campaign_id is null
     and n.kind in ('new_order', 'proof', 'payment_in', 'received_no',
                    'placed', 'payment_ok', 'payment_bad', 'preparing', 'on_the_way', 'delivered', 'cancelled');
  if v_ids is null then
    return null;
  end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'PUSH_TRIGGER_SECRET' limit 1;
  if v_secret is null then
    return null;
  end if;
  for v_i in 1 .. cardinality(v_ids) by 50 loop
    perform net.http_post(
      url := 'https://klshoatsvvjaytiagved.supabase.co/functions/v1/send-email',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
      body := jsonb_build_object('action', 'notify', 'ids', to_jsonb(v_ids[v_i : least(v_i + 49, cardinality(v_ids))])),
      timeout_milliseconds := 60000);
  end loop;
  return null;
exception when others then
  return null;
end;
$$;
revoke all on function private.notifications_email() from public, anon, authenticated;
create trigger notifications_email after insert on public.notifications
  referencing new table as new_rows
  for each statement execute function private.notifications_email();

-- 5) E-mail do cliente: só conta depois de confirmado com um código
alter table public.customers add column email_verified_at timestamptz;

create or replace function private.customers_email_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('mova.email_verified', true), '') <> '1' then
    if tg_op = 'INSERT' then
      new.email_verified_at := null;
    elsif new.email is distinct from old.email then
      new.email_verified_at := null;
    else
      new.email_verified_at := old.email_verified_at;
    end if;
  end if;
  return new;
end;
$$;
create trigger customers_email_guard before insert or update on public.customers
  for each row execute function private.customers_email_guard();

create table public.email_codes (
  customer_id uuid primary key references public.customers (id) on delete cascade,
  email       text not null,
  code_hash   text not null,
  expires_at  timestamptz not null,
  attempts    integer not null default 0,
  day         date not null default current_date,
  requests    integer not null default 1,
  created_at  timestamptz not null default now()
);
alter table public.email_codes enable row level security;
revoke all on public.email_codes from anon, authenticated;

create or replace function public.request_email_code(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid      uuid := auth.uid();
  v_email  text := lower(trim(coalesce(p_email, '')));
  v_code   text;
  v_secret text;
  v_last   timestamptz;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.customers c where c.id = uid) then
    return jsonb_build_object('ok', false, 'error', 'Esta conta não é de cliente.');
  end if;
  if length(v_email) > 120 or v_email !~ '^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$' then
    return jsonb_build_object('ok', false, 'error', 'Escreve um e-mail válido (por exemplo nome@gmail.com).');
  end if;
  if not private.mail_configured() then
    return jsonb_build_object('ok', false, 'error', 'O envio de e-mail ainda não está ligado. Tenta mais tarde.');
  end if;
  select e.created_at into v_last from public.email_codes e where e.customer_id = uid;
  if v_last is not null and v_last > now() - interval '60 seconds' then
    return jsonb_build_object('ok', false, 'error', 'Espera um minuto antes de pedir outro código.');
  end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'PUSH_TRIGGER_SECRET' limit 1;
  if v_secret is null then
    return jsonb_build_object('ok', false, 'error', 'Não foi possível enviar agora. Tenta mais tarde.');
  end if;

  v_code := lpad((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint % 1000000)::text, 6, '0');
  insert into public.email_codes (customer_id, email, code_hash, expires_at, attempts, day, requests, created_at)
  values (uid, v_email, encode(extensions.digest(v_code || ':' || uid::text, 'sha256'), 'hex'),
          now() + interval '10 minutes', 0, current_date, 1, now())
  on conflict (customer_id) do update
    set email = excluded.email, code_hash = excluded.code_hash, expires_at = excluded.expires_at,
        attempts = 0, created_at = now(),
        requests = case when public.email_codes.day = current_date then public.email_codes.requests + 1 else 1 end,
        day = current_date
  where public.email_codes.day <> current_date or public.email_codes.requests < 5;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Já pediste muitos códigos hoje. Tenta amanhã.');
  end if;

  perform net.http_post(
    url := 'https://klshoatsvvjaytiagved.supabase.co/functions/v1/send-email',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
    body := jsonb_build_object('action', 'code', 'email', v_email, 'code', v_code),
    timeout_milliseconds := 30000);
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.request_email_code(text) from public, anon;
grant execute on function public.request_email_code(text) to authenticated;

create or replace function public.verify_email_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  r   public.email_codes;
  v_c text := regexp_replace(coalesce(p_code, ''), '\s', '', 'g');
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into r from public.email_codes e where e.customer_id = uid;
  if not found or r.expires_at < now() then
    return jsonb_build_object('ok', false, 'error', 'O código expirou. Pede um novo.');
  end if;
  if r.attempts >= 5 then
    return jsonb_build_object('ok', false, 'error', 'Demasiadas tentativas. Pede um código novo.');
  end if;
  if encode(extensions.digest(v_c || ':' || uid::text, 'sha256'), 'hex') <> r.code_hash then
    update public.email_codes set attempts = attempts + 1 where customer_id = uid;
    return jsonb_build_object('ok', false, 'error', 'Código errado. Confirma os 6 números do e-mail.');
  end if;
  perform set_config('mova.email_verified', '1', true);
  update public.customers set email = r.email, email_verified_at = now() where id = uid;
  perform set_config('mova.email_verified', '', true);
  delete from public.email_codes where customer_id = uid;
  return jsonb_build_object('ok', true, 'email', r.email);
end;
$$;
revoke all on function public.verify_email_code(text) from public, anon;
grant execute on function public.verify_email_code(text) to authenticated;

-- 6) Aviso de teste no telemóvel do administrador
create or replace function public.admin_test_push()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.notify_admins('Aviso de teste', 'Se vês isto no ecrã do telemóvel, as novas encomendas vão chegar assim.', null);
end;
$$;
revoke all on function public.admin_test_push() from public, anon;
grant execute on function public.admin_test_push() to authenticated;
