-- Um telemóvel pode receber os avisos de várias contas ao mesmo tempo, mas só de UM cliente + as contas de administração.
-- Antes, o mesmo telemóvel só podia pertencer a uma conta: se o administrador ativava os avisos do painel e depois alguém
-- abria a app de cliente nesse telemóvel, os avisos «roubavam-se» um ao outro e o administrador deixava de receber as encomendas.
--
-- Regra nova: (endpoint, user_id) é único.
--   * Quem NÃO é administrador: ao registar o telemóvel, saem os registos de OUTROS clientes nesse mesmo telemóvel
--     (continua a não haver avisos de um cliente a aparecer no telemóvel de outro).
--   * Administrador: o registo dele convive com o do cliente (não apaga ninguém) e ninguém apaga o dele.

alter table public.push_subscriptions drop constraint if exists push_subscriptions_endpoint_key;
alter table public.push_subscriptions add constraint push_subscriptions_endpoint_user_key unique (endpoint, user_id);
create index if not exists push_subscriptions_endpoint_idx on public.push_subscriptions (endpoint);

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
  if not exists (select 1 from public.admins a where a.user_id = uid) then
    delete from public.push_subscriptions s
     where s.endpoint = p_endpoint and s.user_id <> uid
       and not exists (select 1 from public.admins a where a.user_id = s.user_id);
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint, user_id) do update
    set p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, updated_at = now(), fail_count = 0;
end;
$$;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- Quantos telemóveis/computadores recebem os avisos desta conta de administração (para o painel mostrar e diagnosticar).
create or replace function public.admin_push_devices()
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (select count(*)::int from public.push_subscriptions s where s.user_id = auth.uid());
end;
$$;
revoke all on function public.admin_push_devices() from public, anon;
grant execute on function public.admin_push_devices() to authenticated;
