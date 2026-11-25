-- MOVA · Etapa 5 · Favoritos, foto de perfil, confirmação de receção, notificações com tipo
-- e ações seguras do administrador (clientes, melhores clientes, remover loja).
-- Só acrescenta. Nenhum dado existente é apagado.

-- ---------------------------------------------------------------- 1. Foto de perfil do cliente
alter table public.customers add column if not exists avatar_path text;
alter table public.customers drop constraint if exists customers_avatar_path_ok;
alter table public.customers add constraint customers_avatar_path_ok check (
  avatar_path is null or avatar_path ~ ('^' || id::text || '/[A-Za-z0-9._-]{1,100}$'));
grant select (avatar_path) on public.customers to authenticated;
grant update (avatar_path) on public.customers to authenticated;

-- Bucket público de leitura (a foto aparece no perfil e no painel); só o próprio cliente escreve na sua pasta.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists avatars_select_own on storage.objects;
create policy avatars_select_own on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists avatars_insert_own on storage.objects;
create policy avatars_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists avatars_update_own on storage.objects;
create policy avatars_update_own on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists avatars_delete_own on storage.objects;
create policy avatars_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------- 2. Favoritos (produtos e lojas)
create table if not exists public.favorites (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id) on delete cascade,
  product_id  uuid references public.products (id) on delete cascade,
  store_id    uuid references public.stores (id) on delete cascade,
  created_at  timestamptz not null default now(),
  constraint favorites_one_target check ((product_id is null) <> (store_id is null))
);
create unique index if not exists favorites_customer_product_uq on public.favorites (customer_id, product_id) where product_id is not null;
create unique index if not exists favorites_customer_store_uq   on public.favorites (customer_id, store_id)   where store_id is not null;
create index if not exists favorites_product_idx on public.favorites (product_id) where product_id is not null;
create index if not exists favorites_store_idx   on public.favorites (store_id)   where store_id is not null;

alter table public.favorites enable row level security;
revoke all on table public.favorites from anon, authenticated;
grant select, insert, delete on table public.favorites to authenticated;

drop policy if exists favorites_select_own on public.favorites;
create policy favorites_select_own on public.favorites for select to authenticated
  using (customer_id = (select auth.uid()));
drop policy if exists favorites_insert_own on public.favorites;
create policy favorites_insert_own on public.favorites for insert to authenticated
  with check (customer_id = (select auth.uid()));
drop policy if exists favorites_delete_own on public.favorites;
create policy favorites_delete_own on public.favorites for delete to authenticated
  using (customer_id = (select auth.uid()));

create or replace function private.favorites_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.favorites where customer_id = new.customer_id) >= 300 then
    raise exception 'Chegou ao limite de favoritos.';
  end if;
  return new;
end;
$$;
revoke execute on function private.favorites_limit() from public, anon, authenticated;
drop trigger if exists favorites_limit on public.favorites;
create trigger favorites_limit before insert on public.favorites
  for each row execute function private.favorites_limit();

-- ---------------------------------------------------------------- 3. Notificações com tipo (som, ícone e destino na app)
alter table public.notifications add column if not exists kind text not null default 'info';

create or replace function private.notification_kind(p_title text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_title like 'Nova encomenda%'                        then 'new_order'
    when p_title like 'Comprovativo recebido%'                 then 'proof'
    when p_title like 'Pagamento confirmado%'                  then 'payment_ok'
    when p_title like 'Pagamento recusado%'                    then 'payment_bad'
    when p_title like 'A sua encomenda está a ser preparada%'  then 'preparing'
    when p_title like 'A sua encomenda está a caminho%'        then 'on_the_way'
    when p_title like 'Encomenda entregue%'                    then 'delivered'
    when p_title like 'Encomenda cancelada%'                   then 'cancelled'
    when p_title like 'Cliente confirmou%'                     then 'received_yes'
    when p_title like 'Cliente diz que não recebeu%'           then 'received_no'
    else 'info'
  end;
$$;

create or replace function private.notifications_set_kind()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind = 'info' then
    new.kind := private.notification_kind(new.title);
  end if;
  return new;
end;
$$;
revoke execute on function private.notifications_set_kind() from public, anon, authenticated;
drop trigger if exists notifications_set_kind on public.notifications;
create trigger notifications_set_kind before insert on public.notifications
  for each row execute function private.notifications_set_kind();

update public.notifications set kind = private.notification_kind(title) where kind = 'info';

create index if not exists notifications_user_created_idx on public.notifications (user_id, created_at desc);

-- ---------------------------------------------------------------- 4. O cliente confirma que recebeu a encomenda
alter table public.orders
  add column if not exists received_answer text,
  add column if not exists received_at     timestamptz;
alter table public.orders drop constraint if exists orders_received_answer_check;
alter table public.orders add constraint orders_received_answer_check check (received_answer in ('yes', 'no'));

create or replace function public.confirm_receipt(p_order uuid, p_received boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_o   public.orders;
begin
  if v_uid is null then
    raise exception 'Inicie sessão.' using errcode = '28000';
  end if;
  if p_order is null or p_received is null then
    raise exception 'Pedido inválido.';
  end if;
  select * into v_o from public.orders where id = p_order and customer_id = v_uid for update;
  if not found then
    raise exception 'Encomenda não encontrada.';
  end if;
  if v_o.status <> 'delivered' then
    raise exception 'Só pode confirmar depois de a encomenda ser entregue.';
  end if;
  if v_o.received_answer is not null then
    return jsonb_build_object('already', true, 'answer', v_o.received_answer);
  end if;

  update public.orders
     set received_answer = case when p_received then 'yes' else 'no' end, received_at = now()
   where id = v_o.id;

  perform private.notify_admins(
    case when p_received then 'Cliente confirmou a receção' else 'Cliente diz que não recebeu' end,
    'Encomenda ' || v_o.code || coalesce(' · ' || nullif(v_o.contact_name, ''), '') || coalesce(' · ' || nullif(v_o.contact_phone, ''), ''),
    v_o.id);

  perform private.send_webhook(
    case when p_received then 'order.received' else 'order.not_received' end,
    case when p_received then format('✅ Receção confirmada · %s', v_o.code)
                         else format('⚠️ O cliente diz que NÃO recebeu · %s · %s', v_o.code, coalesce(v_o.contact_phone, '')) end,
    jsonb_build_object('order', v_o.code, 'received', p_received));

  return jsonb_build_object('answer', case when p_received then 'yes' else 'no' end);
end;
$$;
revoke execute on function public.confirm_receipt(uuid, boolean) from public, anon;
grant execute on function public.confirm_receipt(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- 5. Logótipo dos métodos de pagamento
alter table public.payment_methods add column if not exists logo_url text;
alter table public.payment_methods drop constraint if exists payment_methods_logo_url_ok;
alter table public.payment_methods add constraint payment_methods_logo_url_ok check (
  logo_url is null or (char_length(logo_url) <= 500 and logo_url ~ '^(/art/[A-Za-z0-9._-]+|https://[^[:space:]]+)$'));
update public.payment_methods set logo_url = '/art/pay-express.webp'     where code = 'multicaixa-express'      and logo_url is null;
update public.payment_methods set logo_url = '/art/pay-multicaixa.webp'  where code = 'pagamento-por-referencia' and logo_url is null;

-- ---------------------------------------------------------------- 6. Painel: clientes, melhores clientes e edição
create or replace function private.normalize_phone(p_raw text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  n text := regexp_replace(coalesce(p_raw, ''), '[[:space:]().-]', '', 'g');
begin
  if n ~ '^00[0-9]+$' then n := '+' || substr(n, 3); end if;
  if n ~ '^9[0-9]{8}$' then n := '+244' || n;
  elsif n ~ '^244[0-9]{9}$' then n := '+' || n;
  end if;
  if n ~ '^\+?[0-9]{9,15}$' then return n; end if;
  return null;
end;
$$;
revoke execute on function private.normalize_phone(text) from public, anon, authenticated;

-- p_sort: 'recent' (mais recentes) ou 'top' (quem mais pagou). Só administradores.
create or replace function public.admin_customers(
  p_search text default null,
  p_sort   text default 'recent',
  p_limit  integer default 100,
  p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(btrim(left(coalesce(p_search, ''), 60)), '');
begin
  if not public.is_admin() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  return coalesce((
    with agg as (
      select c.id, c.full_name, c.phone, c.email, c.address, c.avatar_path, c.created_at,
             (u.banned_until is not null and u.banned_until > now())                   as blocked,
             count(o.id) filter (where o.status <> 'cancelled')                         as orders_count,
             coalesce(sum(o.total) filter (where o.status <> 'cancelled' and pd.paid), 0) as paid_total,
             max(o.created_at)                                                          as last_order_at
        from public.customers c
        left join auth.users u on u.id = c.id
        left join public.orders o on o.customer_id = c.id
        left join lateral (
          select exists (select 1 from public.payments pp where pp.order_id = o.id and pp.status = 'confirmed') as paid
        ) pd on true
       where v_q is null
          or c.full_name ilike '%' || v_q || '%'
          or c.phone ilike '%' || v_q || '%'
          or coalesce(c.email, '') ilike '%' || v_q || '%'
       group by c.id, u.banned_until
    ), ranked as (
      select a.*, row_number() over (
               order by case when p_sort = 'top' then a.paid_total end desc nulls last, a.created_at desc) as rk
        from agg a
    )
    select jsonb_agg(to_jsonb(r) - 'rk' order by r.rk)
      from (select * from ranked order by rk
             limit least(greatest(coalesce(p_limit, 100), 1), 500) offset greatest(coalesce(p_offset, 0), 0)) r
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.admin_customers(text, text, integer, integer) from public, anon;
grant execute on function public.admin_customers(text, text, integer, integer) to authenticated;

-- Editar os dados de um cliente (nome, telemóvel, morada). O telemóvel é o que ele usa para entrar.
create or replace function public.admin_update_customer(p_id uuid, p_name text, p_phone text, p_address text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text;
  v_name  text := nullif(btrim(left(coalesce(p_name, ''), 100)), '');
  v_addr  text := nullif(btrim(left(coalesce(p_address, ''), 300)), '');
begin
  if not public.is_admin() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  v_phone := private.normalize_phone(p_phone);
  if v_phone is null then
    raise exception 'Indique um número de telemóvel válido.';
  end if;
  if exists (select 1 from public.customers where phone = v_phone and id <> p_id) then
    raise exception 'Já existe um cliente com esse número.';
  end if;
  update public.customers set full_name = v_name, phone = v_phone, address = v_addr where id = p_id;
  if not found then
    raise exception 'Cliente não encontrado.';
  end if;
  return jsonb_build_object('ok', true, 'phone', v_phone);
end;
$$;
revoke execute on function public.admin_update_customer(uuid, text, text, text) from public, anon;
grant execute on function public.admin_update_customer(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------- 7. Painel: remover uma loja com segurança
-- Sem encomendas: apaga a loja (e os seus menus e produtos). Com encomendas: arquiva (deixa de aparecer na app),
-- porque o histórico de encomendas e pagamentos não se perde.
create or replace function public.admin_remove_store(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_orders integer;
begin
  if not public.is_admin() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.stores where id = p_id) then
    raise exception 'Loja não encontrada.';
  end if;
  select count(*) into v_orders from public.orders where store_id = p_id;
  if v_orders > 0 then
    update public.stores set is_active = false where id = p_id;
    return jsonb_build_object('action', 'archived', 'orders', v_orders);
  end if;
  delete from public.stores where id = p_id;
  return jsonb_build_object('action', 'deleted');
end;
$$;
revoke execute on function public.admin_remove_store(uuid) from public, anon;
grant execute on function public.admin_remove_store(uuid) to authenticated;
