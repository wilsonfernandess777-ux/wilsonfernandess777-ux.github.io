-- Frete por distância, segunda categoria da loja («2 abas») e preço-base de cada produto (só o administrador vê).
-- 1) Lojas: coordenadas e regras do frete por distância. Tudo editável no painel (Lojas).
--    Frete = taxa base (campo «Taxa de entrega») até «fee_included_m» metros; depois soma «fee_step_price» a cada «fee_step_m» metros.
--    A distância é em linha reta (Haversine) multiplicada por «fee_road_factor» (as ruas são mais longas que a linha reta).
alter table public.stores
  add column if not exists lat numeric,
  add column if not exists lng numeric,
  add column if not exists fee_by_distance boolean not null default false,
  add column if not exists fee_included_m integer not null default 1000,
  add column if not exists fee_step_m integer not null default 500,
  add column if not exists fee_step_price numeric not null default 150,
  add column if not exists fee_road_factor numeric not null default 1.3,
  add column if not exists max_distance_m integer,
  add column if not exists category2_id uuid references public.categories (id) on delete set null;

alter table public.stores
  add constraint stores_lat_lng_ok check ((lat is null) = (lng is null) and (lat is null or (lat between -90 and 90 and lng between -180 and 180))),
  add constraint stores_fee_dist_ok check (fee_included_m between 0 and 50000 and fee_step_m between 100 and 10000 and fee_step_price >= 0
                                           and fee_road_factor between 1 and 3 and (max_distance_m is null or max_distance_m > 0));

-- 2) Distância em metros entre dois pontos (linha reta).
create or replace function private.distance_m(p_lat1 numeric, p_lng1 numeric, p_lat2 numeric, p_lng2 numeric)
returns double precision
language sql immutable set search_path = ''
as $$
  select 2 * 6371000 * asin(least(1, sqrt(
           power(sin(radians((p_lat2 - p_lat1)::float8) / 2), 2)
         + cos(radians(p_lat1::float8)) * cos(radians(p_lat2::float8)) * power(sin(radians((p_lng2 - p_lng1)::float8) / 2), 2))));
$$;
revoke execute on function private.distance_m(numeric, numeric, numeric, numeric) from public;

-- 3) Frete de uma loja: grátis a partir do valor definido; igual para todas (modo «flat»); por distância; ou a taxa fixa da loja.
drop function if exists private.delivery_fee_for(uuid, numeric);
create or replace function private.delivery_fee_for(p_store uuid, p_subtotal numeric, p_lat numeric default null, p_lng numeric default null)
returns numeric
language plpgsql stable security definer set search_path = ''
as $$
declare
  s     public.stores;
  g     public.shop_settings;
  v_d   double precision;
  v_n   integer;
begin
  select * into s from public.stores where id = p_store;
  select * into g from public.shop_settings limit 1;
  if s.id is null then return null; end if;

  if coalesce(s.free_from, g.free_from) is not null and p_subtotal >= coalesce(s.free_from, g.free_from) then return 0; end if;
  if g.shipping_mode = 'flat' then return g.flat_fee; end if;

  -- Por distância (só se a loja já tem a sua localização guardada; sem ela, vale a taxa base).
  if s.fee_by_distance and s.lat is not null then
    if p_lat is null or p_lng is null then
      raise exception 'Para calcular a entrega de "%" precisamos da tua localização. Toca em «Usar a minha localização».', s.name;
    end if;
    v_d := private.distance_m(s.lat, s.lng, p_lat, p_lng) * s.fee_road_factor::float8;
    if s.max_distance_m is not null and v_d > s.max_distance_m then
      raise exception 'A loja "%" não entrega tão longe (máximo de % km).', s.name, replace(round(s.max_distance_m / 1000.0, 1)::text, '.', ',');
    end if;
    v_n := ceil(greatest(0, v_d - s.fee_included_m) / s.fee_step_m)::integer;
    return s.delivery_fee + v_n * s.fee_step_price;
  end if;
  return s.delivery_fee;
end;
$$;
revoke execute on function private.delivery_fee_for(uuid, numeric, numeric, numeric) from public;

-- 4) A encomenda passa a calcular o frete com o ponto de entrega do cliente (o servidor decide, não o telemóvel).
do $$
declare d text;
begin
  select pg_get_functiondef('public.place_order(uuid,jsonb,jsonb,uuid,jsonb,text)'::regprocedure) into d;
  if position('private.delivery_fee_for(v_store.store_id, v_sub)' in d) = 0 then
    raise exception 'place_order: não encontrei a chamada do frete para atualizar';
  end if;
  execute replace(d, 'private.delivery_fee_for(v_store.store_id, v_sub)', 'private.delivery_fee_for(v_store.store_id, v_sub, v_lat, v_lng)');
end $$;

-- 5) Preço-base de cada produto (o que o restaurante cobra) e a repartição da margem. Só o administrador lê e escreve.
create table if not exists public.product_costs (
  product_id   uuid primary key references public.products (id) on delete cascade,
  base_price   numeric not null check (base_price >= 0),
  profit_pct   numeric not null default 15 check (profit_pct >= 0),
  delivery_pct numeric not null default 10 check (delivery_pct >= 0),
  updated_at   timestamptz not null default now()
);
alter table public.product_costs enable row level security;
create policy product_costs_admin on public.product_costs for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
revoke all on public.product_costs from anon;
