-- MOVA · Migração 3 · Clientes, entregadores, encomendas, pagamentos e notificações
-- Só adiciona. Não apaga nada. Sem dados de exemplo: as tabelas começam vazias.
--
-- Nesta etapa é só a estrutura e a segurança. A criação de encomendas e o envio de comprovativos
-- pelos clientes NÃO ficam abertos: vão ser feitos por funções seguras no servidor quando o
-- checkout for desenvolvido, para que o cliente nunca escolha os preços nem o estado do pedido.
-- Pagamentos automáticos não existem: o administrador confirma ou rejeita manualmente.

-- ---------------------------------------------------------------- clientes
create table public.customers (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text,
  phone       text,
  address     text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------- entregadores
create table public.couriers (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid unique references auth.users (id) on delete set null,
  full_name   text not null,
  phone       text,
  vehicle     text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------- encomendas
create sequence public.order_code_seq start with 1000;

create table public.orders (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique default ('MV-' || nextval('public.order_code_seq')),
  customer_id       uuid not null references public.customers (id) on delete restrict,
  store_id          uuid not null references public.stores (id) on delete restrict,
  courier_id        uuid references public.couriers (id) on delete set null,
  status            text not null default 'pending'
                    check (status in ('pending', 'preparing', 'on_the_way', 'delivered', 'cancelled')),
  delivery_address  text not null,
  notes             text,
  subtotal          numeric(12,2) not null default 0 check (subtotal >= 0),
  delivery_fee      numeric(12,2) not null default 0 check (delivery_fee >= 0),
  total             numeric(12,2) not null default 0 check (total >= 0),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index orders_customer_id_idx on public.orders (customer_id);
create index orders_store_id_idx on public.orders (store_id);
create index orders_courier_id_idx on public.orders (courier_id);
create index orders_status_idx on public.orders (status);

create table public.order_items (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid not null references public.orders (id) on delete cascade,
  product_id       uuid references public.products (id) on delete set null,
  product_name     text not null,
  unit_price       numeric(12,2) not null check (unit_price >= 0),
  quantity         integer not null check (quantity > 0),
  options_summary  text,
  note             text,
  created_at       timestamptz not null default now()
);
create index order_items_order_id_idx on public.order_items (order_id);
create index order_items_product_id_idx on public.order_items (product_id);

-- ---------------------------------------------------------------- pagamentos e comprovativos
create table public.payments (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders (id) on delete cascade,
  method        text not null,
  amount        numeric(12,2) not null check (amount >= 0),
  status        text not null default 'pending'
                check (status in ('pending', 'confirmed', 'rejected')),
  proof_path    text,
  confirmed_by  uuid references auth.users (id) on delete set null,
  confirmed_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index payments_order_id_idx on public.payments (order_id);
create index payments_confirmed_by_idx on public.payments (confirmed_by);

-- ---------------------------------------------------------------- notificações
create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  title       text not null,
  body        text,
  is_read     boolean not null default false,
  created_at  timestamptz not null default now()
);
create index notifications_user_id_idx on public.notifications (user_id);

-- ---------------------------------------------------------------- updated_at automático
do $$
declare t text;
begin
  foreach t in array array['customers','couriers','orders','payments'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- segurança (RLS)
alter table public.customers     enable row level security;
alter table public.couriers      enable row level security;
alter table public.orders        enable row level security;
alter table public.order_items   enable row level security;
alter table public.payments      enable row level security;
alter table public.notifications enable row level security;

-- Dados pessoais e financeiros: o papel anónimo não tem acesso nenhum.
revoke all on table public.customers, public.couriers, public.orders, public.order_items,
                    public.payments, public.notifications from anon;
revoke all on sequence public.order_code_seq from anon, authenticated;

-- Clientes: cada um lê, cria e altera apenas o seu próprio registo. Administradores leem todos.
create policy customers_select on public.customers
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

create policy customers_insert_own on public.customers
  for insert to authenticated
  with check (id = (select auth.uid()));

create policy customers_update_own on public.customers
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Entregadores: só administração (e o próprio entregador pode ler o seu registo).
create policy couriers_select on public.couriers
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

create policy couriers_admin_insert on public.couriers
  for insert to authenticated with check ((select public.is_admin()));
create policy couriers_admin_update on public.couriers
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy couriers_admin_delete on public.couriers
  for delete to authenticated using ((select public.is_admin()));

-- Encomendas: o cliente vê as suas; a administração vê todas e atualiza estado e entregador.
-- Não há política de INSERT nem de DELETE: a criação passa por função segura numa etapa futura.
create policy orders_select on public.orders
  for select to authenticated
  using (customer_id = (select auth.uid()) or (select public.is_admin()));

create policy orders_admin_update on public.orders
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- Itens e pagamentos seguem a visibilidade da encomenda (a política de "orders" já filtra).
create policy order_items_select on public.order_items
  for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_items.order_id));

create policy payments_select on public.payments
  for select to authenticated
  using (exists (select 1 from public.orders o where o.id = payments.order_id));

create policy payments_admin_update on public.payments
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- Notificações: cada utilizador lê as suas e só pode marcar como lidas. A administração cria.
create policy notifications_select on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

create policy notifications_admin_insert on public.notifications
  for insert to authenticated
  with check ((select public.is_admin()));

create policy notifications_update_own on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke update on table public.notifications from authenticated;
grant update (is_read) on table public.notifications to authenticated;
