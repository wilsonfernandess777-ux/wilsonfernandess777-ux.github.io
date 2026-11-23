-- MOVA · Finalização de compra · Parte 1 · Estrutura e segurança
-- Só adiciona. Não apaga nada.
--
-- Métodos de pagamento (configurados pelo administrador), definições da app (webhook), secções da
-- página inicial, destinos dos banners, dados de contacto e ponto de entrega nas encomendas.
-- Os pagamentos continuam manuais: o cliente envia o comprovativo e o administrador confirma ou recusa.
-- A localização (GPS) é só o ponto de entrega: uma coordenada guardada na encomenda, sem seguimento contínuo.

-- Esquema interno: não é exposto pela API. As funções auxiliares ficam aqui.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Envio de pedidos HTTP a partir da base de dados (webhook).
create extension if not exists pg_net;

-- ---------------------------------------------------------------- métodos de pagamento
create table public.payment_methods (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique check (code ~ '^[a-z0-9-]{2,40}$'),
  name             text not null check (char_length(name) between 2 and 60),
  kind             text not null default 'transfer' check (kind in ('transfer', 'mobile', 'cash')),
  instructions     text check (instructions is null or char_length(instructions) <= 500),
  account_holder   text check (account_holder is null or char_length(account_holder) <= 100),
  account_details  text check (account_details is null or char_length(account_details) <= 300),
  requires_proof   boolean not null default true,
  is_active        boolean not null default false,
  sort_order       integer not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- Um método de transferência/telemóvel só pode ficar ativo com os dados para pagar preenchidos.
  constraint payment_methods_active_needs_details
    check (not is_active or kind = 'cash' or coalesce(btrim(account_details), '') <> '')
);

comment on table public.payment_methods is
  'Métodos de pagamento manuais. Começam inativos; o administrador preenche os dados e ativa.';

-- Modelos iniciais, TODOS inativos: nada aparece ao cliente até o administrador configurar.
insert into public.payment_methods (code, name, kind, instructions, requires_proof, sort_order) values
  ('transferencia-bancaria', 'Transferência bancária', 'transfer',
   'Faça a transferência para a conta indicada e envie o comprovativo.', true, 1),
  ('multicaixa-express', 'Multicaixa Express', 'mobile',
   'Pague pelo Multicaixa Express para o número indicado e envie o comprovativo.', true, 2),
  ('pagar-na-entrega', 'Pagar na entrega', 'cash',
   'Pague em dinheiro ao entregador quando receber a encomenda.', false, 3);

-- ---------------------------------------------------------------- definições da app (uma única linha)
create table public.app_settings (
  id                   boolean primary key default true check (id),
  webhook_url          text check (
                         webhook_url is null or (
                           webhook_url ~ '^https://[^[:space:]]{4,1000}$'
                           and webhook_url !~* '^https://(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[)')),
  webhook_enabled      boolean not null default false,
  webhook_last_status  text,
  webhook_last_at      timestamptz,
  updated_at           timestamptz not null default now(),
  constraint app_settings_webhook_needs_url check (not webhook_enabled or webhook_url is not null)
);

insert into public.app_settings (id) values (true);

comment on table public.app_settings is
  'Definições privadas (webhook de notificações). Só administradores leem e alteram.';

-- ---------------------------------------------------------------- secções da página inicial
create table public.home_sections (
  key         text primary key check (key in ('banners', 'categories', 'popular', 'ordered', 'featured', 'promos', 'recommended')),
  title       text check (title is null or char_length(title) between 2 and 60),
  is_visible  boolean not null default true,
  sort_order  integer not null default 0,
  updated_at  timestamptz not null default now()
);

insert into public.home_sections (key, title, is_visible, sort_order) values
  ('banners',     null,                     true, 0),
  ('categories',  'Categorias',             true, 1),
  ('popular',     'Restaurantes populares', true, 2),
  ('ordered',     'Mais pedidos',           true, 3),
  ('featured',    'Produtos em destaque',   true, 4),
  ('promos',      'Promoções especiais',    true, 5),
  ('recommended', 'Lojas recomendadas',     true, 6);

-- ---------------------------------------------------------------- banners: destino e anunciante
alter table public.promotions
  add column if not exists target_store_id    uuid references public.stores (id) on delete set null,
  add column if not exists target_product_id  uuid references public.products (id) on delete set null,
  add column if not exists target_category_id uuid references public.categories (id) on delete set null,
  add column if not exists target_url         text,
  add column if not exists advertiser         text;

alter table public.promotions
  add constraint promotions_target_url_https check (target_url is null or target_url ~ '^https://[^[:space:]]{4,500}$'),
  add constraint promotions_advertiser_len check (advertiser is null or char_length(advertiser) <= 60),
  add constraint promotions_one_target check (
    (target_store_id is not null)::int + (target_product_id is not null)::int
    + (target_category_id is not null)::int + (target_url is not null)::int <= 1);

create index if not exists promotions_target_store_id_idx    on public.promotions (target_store_id);
create index if not exists promotions_target_product_id_idx  on public.promotions (target_product_id);
create index if not exists promotions_target_category_id_idx on public.promotions (target_category_id);

-- ---------------------------------------------------------------- encomendas: contacto, ponto de entrega, agrupamento
alter table public.orders
  add column if not exists contact_name        text,
  add column if not exists contact_phone       text,
  add column if not exists delivery_reference  text,
  add column if not exists delivery_lat        numeric(9,6),
  add column if not exists delivery_lng        numeric(9,6),
  add column if not exists delivery_accuracy_m integer,
  add column if not exists checkout_id         uuid,
  add column if not exists request_key         uuid;

alter table public.orders
  add constraint orders_delivery_lat_range check (delivery_lat is null or delivery_lat between -90 and 90),
  add constraint orders_delivery_lng_range check (delivery_lng is null or delivery_lng between -180 and 180),
  add constraint orders_delivery_point_pair check ((delivery_lat is null) = (delivery_lng is null)),
  add constraint orders_delivery_accuracy_range check (delivery_accuracy_m is null or delivery_accuracy_m between 0 and 100000);

create index if not exists orders_checkout_id_idx on public.orders (checkout_id);
-- Evita encomendas duplicadas se o cliente tocar duas vezes em "Finalizar" (a mesma compra tem a mesma chave).
create unique index if not exists orders_request_key_key on public.orders (customer_id, request_key, store_id)
  where request_key is not null;

-- ---------------------------------------------------------------- pagamentos: método, compra e motivo
alter table public.payments
  add column if not exists payment_method_id uuid references public.payment_methods (id) on delete set null,
  add column if not exists checkout_id       uuid,
  add column if not exists review_note       text;

create index if not exists payments_payment_method_id_idx on public.payments (payment_method_id);
create index if not exists payments_checkout_id_idx       on public.payments (checkout_id);

-- ---------------------------------------------------------------- notificações: ligação à encomenda
alter table public.notifications
  add column if not exists order_id uuid references public.orders (id) on delete set null;
create index if not exists notifications_order_id_idx on public.notifications (order_id);

-- ---------------------------------------------------------------- updated_at automático
do $$
declare t text;
begin
  foreach t in array array['payment_methods', 'app_settings', 'home_sections'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- segurança (RLS)
alter table public.payment_methods enable row level security;
alter table public.app_settings    enable row level security;
alter table public.home_sections   enable row level security;

-- Métodos de pagamento: clientes com sessão veem só os ativos (precisam dos dados para pagar). Admin vê e gere tudo.
revoke all on table public.payment_methods from anon;
create policy payment_methods_select on public.payment_methods
  for select to authenticated
  using (is_active or (select public.is_admin()));
create policy payment_methods_admin_insert on public.payment_methods
  for insert to authenticated with check ((select public.is_admin()));
create policy payment_methods_admin_update on public.payment_methods
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
-- Sem política de DELETE: métodos não se apagam, desativam-se.
revoke delete, truncate on table public.payment_methods from authenticated;

-- Definições: só administradores. Uma linha fixa; não se cria nem se apaga.
revoke all on table public.app_settings from anon;
revoke insert, delete, truncate on table public.app_settings from authenticated;
create policy app_settings_admin_select on public.app_settings
  for select to authenticated using ((select public.is_admin()));
create policy app_settings_admin_update on public.app_settings
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- Secções da página inicial: leitura pública (não há nada secreto). Só o administrador altera, e só as existentes.
revoke insert, delete, truncate on table public.home_sections from anon, authenticated;
revoke update on table public.home_sections from anon;
create policy home_sections_select on public.home_sections
  for select to anon, authenticated using (true);
create policy home_sections_admin_update on public.home_sections
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
