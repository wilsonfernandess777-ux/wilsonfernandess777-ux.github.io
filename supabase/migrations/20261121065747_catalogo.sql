-- MOVA · Migração 2 · Catálogo (categorias, lojas, menus, produtos, opções, promoções)
-- Só adiciona. Não apaga nada. Sem dados de exemplo: as tabelas começam vazias.
--
-- Leitura pública apenas do que está ativo. Escrita apenas por administradores.

-- ---------------------------------------------------------------- categorias
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  name        text not null,
  glyph       text,
  tone        text,
  image_path  text,
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------- lojas e restaurantes
create table public.stores (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique,
  name             text not null,
  category_id      uuid references public.categories (id) on delete set null,
  kind             text,
  description      text,
  tone             text,
  glyph            text,
  logo_path        text,
  cover_path       text,
  address          text,
  phone            text,
  hours_text       text,
  delivery_fee     numeric(12,2) not null default 0 check (delivery_fee >= 0),
  eta_min_minutes  integer check (eta_min_minutes is null or eta_min_minutes >= 0),
  eta_max_minutes  integer check (eta_max_minutes is null or eta_max_minutes >= 0),
  is_verified      boolean not null default false,
  is_popular       boolean not null default false,
  is_recommended   boolean not null default false,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index stores_category_id_idx on public.stores (category_id);

-- ---------------------------------------------------------------- menus (secções de cada loja)
create table public.menu_sections (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores (id) on delete cascade,
  name        text not null,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index menu_sections_store_id_idx on public.menu_sections (store_id);

-- ---------------------------------------------------------------- produtos
create table public.products (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null references public.stores (id) on delete cascade,
  section_id   uuid references public.menu_sections (id) on delete set null,
  name         text not null,
  description  text,
  price        numeric(12,2) not null check (price >= 0),
  old_price    numeric(12,2),
  tone         text,
  glyph        text,
  image_path   text,
  is_popular   boolean not null default false,
  is_featured  boolean not null default false,
  is_available boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint products_old_price_check check (old_price is null or old_price > price)
);
create index products_store_id_idx on public.products (store_id);
create index products_section_id_idx on public.products (section_id);

-- ---------------------------------------------------------------- opções do produto
create table public.product_option_groups (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid not null references public.products (id) on delete cascade,
  title        text not null,
  note         text,
  is_required  boolean not null default false,
  is_multiple  boolean not null default false,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index product_option_groups_product_id_idx on public.product_option_groups (product_id);

create table public.product_options (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.product_option_groups (id) on delete cascade,
  label        text not null,
  extra_price  numeric(12,2) not null default 0 check (extra_price >= 0),
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index product_options_group_id_idx on public.product_options (group_id);

-- ---------------------------------------------------------------- promoções e banners
create table public.promotions (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  text        text,
  cta_label   text,
  tone        text,
  glyph       text,
  image_path  text,
  starts_at   timestamptz,
  ends_at     timestamptz,
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint promotions_period_check check (ends_at is null or starts_at is null or ends_at > starts_at)
);

-- ---------------------------------------------------------------- updated_at automático
do $$
declare t text;
begin
  foreach t in array array['categories','stores','menu_sections','products','product_option_groups','product_options','promotions'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- segurança (RLS)
alter table public.categories            enable row level security;
alter table public.stores                enable row level security;
alter table public.menu_sections         enable row level security;
alter table public.products              enable row level security;
alter table public.product_option_groups enable row level security;
alter table public.product_options       enable row level security;
alter table public.promotions            enable row level security;

-- Leitura: visitantes e clientes só veem o que está ativo; administradores veem tudo.
create policy categories_select on public.categories
  for select to anon, authenticated
  using (is_active or (select public.is_admin()));

create policy stores_select on public.stores
  for select to anon, authenticated
  using (is_active or (select public.is_admin()));

create policy menu_sections_select on public.menu_sections
  for select to anon, authenticated
  using (exists (select 1 from public.stores s where s.id = menu_sections.store_id));

create policy products_select on public.products
  for select to anon, authenticated
  using (
    (is_available and exists (select 1 from public.stores s where s.id = products.store_id))
    or (select public.is_admin())
  );

create policy product_option_groups_select on public.product_option_groups
  for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_option_groups.product_id));

create policy product_options_select on public.product_options
  for select to anon, authenticated
  using (exists (select 1 from public.product_option_groups g where g.id = product_options.group_id));

create policy promotions_select on public.promotions
  for select to anon, authenticated
  using (
    (is_active
      and (starts_at is null or starts_at <= now())
      and (ends_at is null or ends_at > now()))
    or (select public.is_admin())
  );

-- Escrita: só administradores.
do $$
declare t text;
begin
  foreach t in array array['categories','stores','menu_sections','products','product_option_groups','product_options','promotions'] loop
    execute format('create policy %I on public.%I for insert to authenticated with check ((select public.is_admin()))', t || '_admin_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', t || '_admin_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select public.is_admin()))', t || '_admin_delete', t);
    execute format('revoke insert, update, delete, truncate on table public.%I from anon', t);
  end loop;
end $$;
