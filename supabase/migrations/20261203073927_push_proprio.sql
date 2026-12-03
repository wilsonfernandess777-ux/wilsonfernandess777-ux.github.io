-- Push próprio (Web Push padrão, sem OneSignal): onde ficam os telemóveis registados e as chaves VAPID.
-- - push_subscriptions: um registo por telemóvel/navegador (endpoint + chaves públicas dessa subscrição), ligado à conta do cliente.
-- - push_config: chave PÚBLICA do servidor (VAPID). A chave PRIVADA fica só no Vault (VAPID_PRIVATE_KEY) e só o service_role lê.
-- - Ninguém (anon/authenticated) lê ou escreve estas tabelas diretamente; os clientes usam as duas funções abaixo.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_ok_at timestamptz,
  fail_count integer not null default 0
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

create table if not exists public.push_config (
  id integer primary key check (id = 1),
  public_key text not null,
  created_at timestamptz not null default now()
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;

-- O telemóvel do cliente regista-se (ou volta a registar-se: o mesmo endpoint passa para a conta de quem está com sessão).
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or length(p_endpoint) > 1000
     or coalesce(length(p_p256dh), 0) not between 80 and 100
     or coalesce(length(p_auth), 0) not between 20 and 30 then
    raise exception 'invalid_subscription' using errcode = '22023';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, updated_at = now(), fail_count = 0;
end;
$$;

-- Ao terminar sessão: este telemóvel deixa de receber os avisos desta conta.
create or replace function public.delete_push_subscription(p_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid()
$$;

revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
revoke all on function public.delete_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.delete_push_subscription(text) to authenticated;

-- A função notify-push gera o par de chaves na primeira vez e guarda-o aqui; o par que ficar primeiro é o definitivo.
-- A chave privada vai direto para o Vault (nunca passa pelo código nem pelo GitHub).
create or replace function public.ensure_push_keys(p_public text, p_private text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur text;
begin
  select public_key into cur from public.push_config where id = 1;
  if cur is not null then
    return cur;
  end if;
  insert into public.push_config (id, public_key) values (1, p_public) on conflict (id) do nothing;
  select public_key into cur from public.push_config where id = 1;
  if cur = p_public then
    perform vault.create_secret(p_private, 'VAPID_PRIVATE_KEY', 'MOVA: chave privada do push (Web Push). Não partilhar.');
  end if;
  return cur;
end;
$$;
revoke all on function public.ensure_push_keys(text, text) from public, anon, authenticated;
grant execute on function public.ensure_push_keys(text, text) to service_role;

-- Leitura do Vault (só service_role e só estes nomes). O OneSignal deixou de ser usado.
create or replace function public.get_vault_secret(p_name text)
returns text
language sql
security definer
set search_path = ''
stable
as $$
  select decrypted_secret
  from vault.decrypted_secrets
  where name = p_name
    and p_name in ('VAPID_PRIVATE_KEY')
  limit 1
$$;
revoke all on function public.get_vault_secret(text) from public, anon, authenticated;
grant execute on function public.get_vault_secret(text) to service_role;
