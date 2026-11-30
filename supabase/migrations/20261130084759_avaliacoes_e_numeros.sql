-- MOVA · Etapa 9a · Avaliações reais e números (pedidos, entregas, estrelas)
-- • Depois de receber o pedido, o cliente avalia a loja (e o entregador, se houve). Só quem fez o pedido, uma vez por pedido.
-- • Os números mostrados são os REAIS (pedidos entregues, médias das avaliações). O administrador pode preencher «números mostrados»
--   (ex.: histórico de vendas antes da MOVA); se estiver vazio, vale o real.
-- • O entregador tem mini foto de perfil; o cliente vê o cartão do entregador do seu pedido (sem telefone).

alter table public.stores
  add column shown_orders  integer      check (shown_orders  is null or shown_orders  >= 0),
  add column shown_rating  numeric(2,1) check (shown_rating  is null or (shown_rating >= 1 and shown_rating <= 5)),
  add column shown_reviews integer      check (shown_reviews is null or shown_reviews >= 0);

alter table public.couriers
  add column avatar_path      text         check (avatar_path is null or char_length(avatar_path) <= 300),
  add column shown_deliveries integer      check (shown_deliveries is null or shown_deliveries >= 0),
  add column shown_rating     numeric(2,1) check (shown_rating is null or (shown_rating >= 1 and shown_rating <= 5)),
  add column shown_reviews    integer      check (shown_reviews is null or shown_reviews >= 0);

create table public.reviews (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null unique references public.orders(id) on delete cascade,
  customer_id  uuid not null references public.customers(id) on delete cascade,
  store_id     uuid not null references public.stores(id) on delete cascade,
  courier_id   uuid references public.couriers(id) on delete set null,
  store_stars  smallint not null check (store_stars between 1 and 5),
  courier_stars smallint check (courier_stars between 1 and 5),
  comment      text check (comment is null or char_length(comment) between 1 and 300),
  created_at   timestamptz not null default now()
);
create index reviews_store_idx    on public.reviews (store_id, created_at desc);
create index reviews_courier_idx  on public.reviews (courier_id) where courier_id is not null;
create index reviews_customer_idx on public.reviews (customer_id);
comment on table public.reviews is 'Avaliação (1 a 5 estrelas) de um pedido entregue: loja e entregador. Escrita só pela função submit_review.';

alter table public.reviews enable row level security;
revoke all on table public.reviews from anon, authenticated;
grant select, delete on table public.reviews to authenticated;
create policy reviews_select on public.reviews
  for select to authenticated using (customer_id = (select auth.uid()) or (select public.is_admin()));
create policy reviews_admin_delete on public.reviews
  for delete to authenticated using ((select public.is_admin()));

-- Avaliar: só o dono do pedido, só pedidos entregues, uma vez.
create or replace function public.submit_review(p_order uuid, p_store_stars integer, p_courier_stars integer default null, p_comment text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  c text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  if (select auth.uid()) is null then raise exception 'Entra na tua conta para avaliar.' using errcode = '42501'; end if;
  select * into o from public.orders where id = p_order and customer_id = (select auth.uid());
  if not found then raise exception 'Não encontrámos este pedido na tua conta.' using errcode = 'P0002'; end if;
  if o.status <> 'delivered' then raise exception 'Só podes avaliar depois de receber o pedido.' using errcode = 'P0001'; end if;
  if p_store_stars is null or p_store_stars < 1 or p_store_stars > 5 then raise exception 'Escolhe de 1 a 5 estrelas para a loja.' using errcode = 'P0001'; end if;
  if p_courier_stars is not null and (o.courier_id is null or p_courier_stars < 1 or p_courier_stars > 5) then
    raise exception 'Escolhe de 1 a 5 estrelas para o entregador.' using errcode = 'P0001';
  end if;
  if c is not null and char_length(c) > 300 then raise exception 'O comentário pode ter até 300 letras.' using errcode = 'P0001'; end if;
  begin
    insert into public.reviews (order_id, customer_id, store_id, courier_id, store_stars, courier_stars, comment)
    values (o.id, o.customer_id, o.store_id, o.courier_id, p_store_stars, case when o.courier_id is null then null else p_courier_stars end, c);
  exception when unique_violation then
    raise exception 'Já avaliaste este pedido. Obrigado!' using errcode = 'P0001';
  end;
end $$;
revoke all on function public.submit_review(uuid, integer, integer, text) from public, anon;
grant execute on function public.submit_review(uuid, integer, integer, text) to authenticated;

-- Números das lojas (públicos): pedidos entregues, nota média e nº de avaliações. «Mostrados» do admin substituem os reais.
create or replace function public.store_stats()
returns table (store_id uuid, orders_count integer, rating numeric, reviews_count integer)
language sql stable security definer set search_path = '' as $$
  select s.id,
         coalesce(s.shown_orders,  (select count(*)::int from public.orders o where o.store_id = s.id and o.status = 'delivered')),
         coalesce(s.shown_rating,  (select round(avg(r.store_stars)::numeric, 1) from public.reviews r where r.store_id = s.id)),
         coalesce(s.shown_reviews, (select count(*)::int from public.reviews r where r.store_id = s.id))
  from public.stores s
  where s.is_active
$$;
revoke all on function public.store_stats() from public;
grant execute on function public.store_stats() to anon, authenticated;

-- Últimos comentários de uma loja (só o primeiro nome de quem avaliou).
create or replace function public.store_reviews(p_store uuid, p_limit integer default 10)
returns table (stars integer, comment text, author text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.store_stars::int, r.comment, coalesce(nullif(split_part(btrim(c.full_name), ' ', 1), ''), 'Cliente'), r.created_at
  from public.reviews r join public.customers c on c.id = r.customer_id
  where r.store_id = p_store and r.comment is not null
  order by r.created_at desc
  limit greatest(1, least(coalesce(p_limit, 10), 30))
$$;
revoke all on function public.store_reviews(uuid, integer) from public;
grant execute on function public.store_reviews(uuid, integer) to anon, authenticated;

-- Cartão do entregador dos pedidos do cliente (a caminho ou entregues). Sem telefone.
create or replace function public.my_couriers()
returns table (order_id uuid, full_name text, avatar_path text, vehicle text, deliveries integer, rating numeric, reviews integer)
language sql stable security definer set search_path = '' as $$
  select o.id, c.full_name, c.avatar_path, c.vehicle,
         coalesce(c.shown_deliveries, (select count(*)::int from public.orders d where d.courier_id = c.id and d.status = 'delivered')),
         coalesce(c.shown_rating,     (select round(avg(r.courier_stars)::numeric, 1) from public.reviews r where r.courier_id = c.id and r.courier_stars is not null)),
         coalesce(c.shown_reviews,    (select count(r.courier_stars)::int from public.reviews r where r.courier_id = c.id))
  from public.orders o join public.couriers c on c.id = o.courier_id
  where o.customer_id = (select auth.uid()) and o.status in ('on_the_way', 'delivered')
  order by o.created_at desc
  limit 50
$$;
revoke all on function public.my_couriers() from public, anon;
grant execute on function public.my_couriers() to authenticated;
