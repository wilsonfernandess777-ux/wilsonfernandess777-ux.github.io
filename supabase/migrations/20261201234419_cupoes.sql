-- MOVA · Etapa 10a · Códigos de desconto (cupões).
-- O administrador cria os códigos; o cliente aplica-os ao finalizar; o SERVIDOR confirma tudo (regras, preços, limites).
-- Quem paga o desconto é a loja/MOVA: o valor total da encomenda desce, o frete não muda.

-- 1) Códigos. Só administradores os veem (o cliente nunca consegue listar os códigos); o cliente testa um código pela função check_coupon.
create table public.coupons (
  id           uuid primary key default gen_random_uuid(),
  code         text not null,
  title        text,
  kind         text not null check (kind in ('percent', 'fixed')),
  value        numeric(12,2) not null check (value > 0 and value <= 1000000000),
  max_discount numeric(12,2) check (max_discount is null or max_discount > 0),
  min_order    numeric(12,2) not null default 0 check (min_order >= 0),
  store_id     uuid references public.stores (id) on delete cascade,
  starts_at    timestamptz,
  ends_at      timestamptz,
  max_uses     integer check (max_uses is null or max_uses >= 1),
  per_customer integer not null default 1 check (per_customer >= 1),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint coupons_code_format check (code ~ '^[A-Z0-9_-]{3,20}$'),
  constraint coupons_percent_range check (kind <> 'percent' or value <= 100),
  constraint coupons_period check (starts_at is null or ends_at is null or ends_at > starts_at),
  constraint coupons_title_len check (title is null or char_length(title) <= 80)
);
create unique index coupons_code_key on public.coupons (code);
create index coupons_store_idx on public.coupons (store_id);
comment on table public.coupons is 'Códigos de desconto criados pelo administrador. Só administradores leem; o cliente usa check_coupon / place_order.';
comment on column public.coupons.kind is 'percent = percentagem dos produtos; fixed = valor fixo em Kz.';
comment on column public.coupons.store_id is 'Vazio = vale para todas as lojas; preenchido = só para os produtos dessa loja.';

create trigger coupons_set_updated_at before update on public.coupons
  for each row execute function public.set_updated_at();

alter table public.coupons enable row level security;
revoke all on table public.coupons from anon;
create policy coupons_admin_all on public.coupons
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- 2) Cada vez que um código é usado numa encomenda (uma linha por encomenda com desconto).
create table public.coupon_redemptions (
  id          uuid primary key default gen_random_uuid(),
  coupon_id   uuid not null references public.coupons (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  order_id    uuid not null unique references public.orders (id) on delete cascade,
  checkout_id uuid not null,
  amount      numeric(12,2) not null check (amount > 0),
  created_at  timestamptz not null default now()
);
create index coupon_redemptions_coupon_idx on public.coupon_redemptions (coupon_id);
create index coupon_redemptions_customer_idx on public.coupon_redemptions (customer_id, coupon_id);
alter table public.coupon_redemptions enable row level security;
revoke all on table public.coupon_redemptions from anon;
revoke insert, update, delete, truncate on table public.coupon_redemptions from authenticated;
create policy coupon_redemptions_admin_select on public.coupon_redemptions
  for select to authenticated using ((select public.is_admin()));

-- 3) Tentativas falhadas (para travar quem tenta adivinhar códigos). Só as funções do servidor escrevem e leem.
create table public.coupon_attempts (
  id          bigint generated always as identity primary key,
  customer_id uuid not null,
  created_at  timestamptz not null default now()
);
create index coupon_attempts_customer_idx on public.coupon_attempts (customer_id, created_at desc);
alter table public.coupon_attempts enable row level security;
revoke all on table public.coupon_attempts from anon, authenticated;

-- 4) A encomenda guarda o desconto e o código usado.
alter table public.orders
  add column discount    numeric(12,2) not null default 0 check (discount >= 0),
  add column coupon_id   uuid references public.coupons (id) on delete set null,
  add column coupon_code text,
  add constraint orders_discount_le_subtotal check (discount <= subtotal);
comment on column public.orders.discount is 'Desconto do código aplicado a esta encomenda (já subtraído do total).';

-- 5) A regra do desconto, num só sítio (usada pelo carrinho e pela encomenda).
--    p_stores = [{"store_id": uuid, "subtotal": número}, ...]  (produtos por loja)
--    Devolve {ok:true, coupon_id, code, title, kind, value, discount, per_store:[{store_id, discount}]}  ou  {ok:false, error}.
create or replace function private.coupon_apply(p_code text, p_customer uuid, p_stores jsonb, p_lock boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code   text := upper(btrim(coalesce(p_code, '')));
  c        public.coupons;
  v_elig   numeric := 0;
  v_disc   numeric;
  v_left   numeric := 0;
  v_used   integer;
  v_mine   integer;
  v_parts  jsonb := '[]'::jsonb;
  v_row    record;
  v_share  numeric;
  v_sname  text;
  v_first_sub numeric;
  v_total  numeric := 0;
  v_bad    constant text := 'Este código não existe ou já não está ativo.';
begin
  if (select count(*) from public.coupon_attempts where customer_id = p_customer and created_at > now() - interval '10 minutes') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'Demasiadas tentativas com códigos errados. Espera uns minutos e tenta de novo.');
  end if;

  if v_code !~ '^[A-Z0-9_-]{3,20}$' then
    insert into public.coupon_attempts (customer_id) values (p_customer);
    return jsonb_build_object('ok', false, 'error', v_bad);
  end if;

  if p_lock then
    select * into c from public.coupons where code = v_code and is_active for update;
  else
    select * into c from public.coupons where code = v_code and is_active;
  end if;
  if not found then
    insert into public.coupon_attempts (customer_id) values (p_customer);
    return jsonb_build_object('ok', false, 'error', v_bad);
  end if;

  if c.starts_at is not null and c.starts_at > now() then
    return jsonb_build_object('ok', false, 'error', 'Este código ainda não está disponível.');
  end if;
  if c.ends_at is not null and c.ends_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'Este código já expirou.');
  end if;

  -- Utilizações (encomendas canceladas devolvem a utilização).
  select count(distinct r.checkout_id) into v_used
    from public.coupon_redemptions r join public.orders o on o.id = r.order_id
   where r.coupon_id = c.id and o.status <> 'cancelled';
  if c.max_uses is not null and v_used >= c.max_uses then
    return jsonb_build_object('ok', false, 'error', 'Este código já atingiu o limite de utilizações.');
  end if;
  select count(distinct r.checkout_id) into v_mine
    from public.coupon_redemptions r join public.orders o on o.id = r.order_id
   where r.coupon_id = c.id and r.customer_id = p_customer and o.status <> 'cancelled';
  if v_mine >= c.per_customer then
    return jsonb_build_object('ok', false, 'error',
      case when c.per_customer = 1 then 'Já usaste este código.' else 'Já usaste este código o máximo de vezes.' end);
  end if;

  -- Produtos a que o código se aplica.
  select coalesce(sum((e->>'subtotal')::numeric), 0) into v_elig
    from jsonb_array_elements(p_stores) e
   where c.store_id is null or (e->>'store_id')::uuid = c.store_id;
  if c.store_id is not null then
    select name into v_sname from public.stores where id = c.store_id;
    if v_elig <= 0 then
      return jsonb_build_object('ok', false, 'error',
        'Este código só vale para a loja "' || coalesce(v_sname, '') || '". Junta produtos dessa loja ao carrinho.');
    end if;
  end if;
  if v_elig < c.min_order then
    return jsonb_build_object('ok', false, 'error',
      'Este código precisa de pelo menos ' || private.kz(c.min_order) || ' em produtos' ||
      case when c.store_id is not null then ' da loja "' || coalesce(v_sname, '') || '"' else '' end || '. Junta mais produtos.');
  end if;

  v_disc := case when c.kind = 'percent' then round(v_elig * c.value / 100) else round(c.value) end;
  if c.kind = 'percent' and c.max_discount is not null then
    v_disc := least(v_disc, round(c.max_discount));
  end if;
  v_disc := least(v_disc, round(v_elig));
  if v_disc <= 0 then
    return jsonb_build_object('ok', false, 'error', 'Este código não dá desconto neste carrinho.');
  end if;

  -- Reparte o desconto pelas lojas, em proporção aos produtos (o resto vai para a loja com mais produtos).
  -- Cada encomenda fica sempre com pelo menos 1 Kz de produtos (não há encomendas de valor zero).
  v_left := v_disc;
  for v_row in
    select (e->>'store_id')::uuid as sid, (e->>'subtotal')::numeric as sub
      from jsonb_array_elements(p_stores) e
     where c.store_id is null or (e->>'store_id')::uuid = c.store_id
     order by (e->>'subtotal')::numeric desc, (e->>'store_id')
  loop
    v_share := greatest(0, least(v_row.sub - 1, round(v_disc * v_row.sub / v_elig)));
    v_parts := v_parts || jsonb_build_object('store_id', v_row.sid, 'discount', v_share, 'subtotal', v_row.sub);
    v_left := v_left - v_share;
  end loop;
  if v_left <> 0 and jsonb_array_length(v_parts) > 0 then
    v_first_sub := (v_parts->0->>'subtotal')::numeric;
    v_parts := jsonb_set(v_parts, '{0,discount}',
                 to_jsonb(greatest(0, least(v_first_sub - 1, (v_parts->0->>'discount')::numeric + v_left))));
  end if;
  select coalesce(sum((p->>'discount')::numeric), 0) into v_total from jsonb_array_elements(v_parts) p;
  if v_total <= 0 then
    return jsonb_build_object('ok', false, 'error', 'Este código não dá desconto neste carrinho.');
  end if;

  return jsonb_build_object(
    'ok', true, 'coupon_id', c.id, 'code', c.code, 'title', c.title, 'kind', c.kind, 'value', c.value,
    'discount', v_total,
    'per_store', (select jsonb_agg(jsonb_build_object('store_id', p->>'store_id', 'discount', (p->>'discount')::numeric))
                    from jsonb_array_elements(v_parts) p));
end;
$$;

-- Teste do código no carrinho (o cliente manda os totais por loja; ao encomendar, o servidor recalcula tudo).
create or replace function public.check_coupon(p_code text, p_stores jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_clean jsonb;
  v_el    jsonb;
begin
  if v_uid is null then
    raise exception 'Inicie sessão.' using errcode = '28000';
  end if;
  if not exists (select 1 from public.customers where id = v_uid) then
    raise exception 'Conta de cliente não encontrada. Termine a sessão e entre de novo.';
  end if;
  if p_stores is null or jsonb_typeof(p_stores) <> 'array' or jsonb_array_length(p_stores) not between 1 and 20 then
    raise exception 'Carrinho inválido.';
  end if;
  for v_el in select value from jsonb_array_elements(p_stores) loop
    if jsonb_typeof(v_el) <> 'object' or coalesce(v_el->>'store_id', '') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       or jsonb_typeof(v_el->'subtotal') <> 'number' or (v_el->>'subtotal')::numeric < 0 or (v_el->>'subtotal')::numeric > 1000000000 then
      raise exception 'Carrinho inválido.';
    end if;
  end loop;
  select jsonb_agg(jsonb_build_object('store_id', t.sid, 'subtotal', t.sub)) into v_clean
    from (select (e->>'store_id')::uuid as sid, sum((e->>'subtotal')::numeric) as sub
            from jsonb_array_elements(p_stores) e group by 1) t;
  return private.coupon_apply(p_code, v_uid, v_clean, false);
end;
$$;

-- Uso de cada código (só administradores; encomendas canceladas não contam).
create or replace function public.admin_coupon_usage()
returns table (coupon_id uuid, uses bigint, discount numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.coupon_id, count(distinct r.checkout_id), coalesce(sum(r.amount), 0)
    from public.coupon_redemptions r
    join public.orders o on o.id = r.order_id
   where o.status <> 'cancelled' and public.is_admin()
   group by r.coupon_id;
$$;

-- 6) O resumo da compra passa a incluir o desconto.
create or replace function private.checkout_summary(p_customer uuid, p_request_key uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'checkout_id',    (array_agg(o.checkout_id))[1],
    'total',          sum(o.total),
    'discount',       sum(o.discount),
    'method',         (array_agg(p.method))[1],
    'requires_proof', coalesce(bool_or(pm.requires_proof), false),
    'orders',         jsonb_agg(jsonb_build_object('id', o.id, 'code', o.code, 'store', s.name, 'total', o.total, 'discount', o.discount)
                                order by o.created_at, o.code)
  )
  from public.orders o
  join public.stores s on s.id = o.store_id
  left join public.payments p on p.order_id = o.id
  left join public.payment_methods pm on pm.id = p.payment_method_id
  where o.customer_id = p_customer and o.request_key = p_request_key;
$$;

-- 7) place_order passa a aceitar o código (a assinatura antiga deixa de existir para não haver duas).
drop function public.place_order(uuid, jsonb, jsonb, uuid, jsonb);
create or replace function public.place_order(
  p_request_key uuid, p_items jsonb, p_customer jsonb, p_payment_method uuid, p_location jsonb default null,
  p_coupon text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid       uuid := (select auth.uid());
  v_cust      public.customers;
  v_pm        public.payment_methods;
  v_name      text;
  v_phone     text;
  v_addr      text;
  v_ref       text;
  v_notes     text;
  v_lat       numeric;
  v_lng       numeric;
  v_acc       integer;
  v_lines     jsonb := '[]'::jsonb;
  v_el        jsonb;
  v_pid       uuid;
  v_qty       integer;
  v_prod      record;
  v_opt_ids   uuid[];
  v_n_raw     integer;
  v_cnt       integer;
  v_extra     numeric;
  v_summary   text;
  v_grp       record;
  v_checkout  uuid := gen_random_uuid();
  v_store     record;
  v_order     public.orders;
  v_sub       numeric;
  v_fee       numeric;
  v_cp        jsonb;
  v_disc      numeric;
  v_uuid_re   constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
begin
  if v_uid is null then
    raise exception 'Inicie sessão para fazer a encomenda.' using errcode = '28000';
  end if;
  if p_request_key is null then
    raise exception 'Pedido inválido. Tente novamente.';
  end if;

  -- Duas chamadas ao mesmo tempo com a mesma chave ficam em fila; a segunda devolve o resultado da primeira.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || p_request_key::text, 0));
  if exists (select 1 from public.orders where customer_id = v_uid and request_key = p_request_key) then
    return private.checkout_summary(v_uid, p_request_key);
  end if;

  select * into v_cust from public.customers where id = v_uid;
  if not found then
    raise exception 'Conta de cliente não encontrada. Termine a sessão e entre de novo.';
  end if;

  -- Limite simples contra abuso.
  if (select count(*) from public.orders where customer_id = v_uid and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Fez demasiadas encomendas numa hora. Tente mais tarde.';
  end if;

  -- Dados do cliente.
  if p_customer is null or jsonb_typeof(p_customer) <> 'object' then
    raise exception 'Preencha os seus dados.';
  end if;
  v_name  := btrim(coalesce(p_customer->>'full_name', ''));
  v_phone := regexp_replace(coalesce(nullif(btrim(p_customer->>'phone'), ''), v_cust.phone, ''), '[[:space:]().-]', '', 'g');
  v_addr  := btrim(coalesce(p_customer->>'address', ''));
  v_ref   := nullif(btrim(coalesce(p_customer->>'reference', '')), '');
  v_notes := nullif(btrim(coalesce(p_customer->>'notes', '')), '');

  if char_length(v_name) not between 2 and 100 then
    raise exception 'Indique o seu nome.';
  end if;
  if v_phone !~ '^\+?[0-9]{9,15}$' then
    raise exception 'Indique um número de telemóvel válido.';
  end if;
  if char_length(v_addr) not between 5 and 300 then
    raise exception 'Indique a morada de entrega (rua, bairro e casa).';
  end if;
  if char_length(coalesce(v_ref, '')) > 200 or char_length(coalesce(v_notes, '')) > 300 then
    raise exception 'O ponto de referência ou as notas estão demasiado longos.';
  end if;

  -- Ponto de entrega (opcional): uma única coordenada.
  if p_location is not null and jsonb_typeof(p_location) = 'object'
     and jsonb_typeof(p_location->'lat') = 'number' and jsonb_typeof(p_location->'lng') = 'number' then
    v_lat := round((p_location->>'lat')::numeric, 6);
    v_lng := round((p_location->>'lng')::numeric, 6);
    if v_lat not between -90 and 90 or v_lng not between -180 and 180 then
      raise exception 'Localização inválida.';
    end if;
    if jsonb_typeof(p_location->'accuracy') = 'number' then
      v_acc := least(100000, greatest(0, round((p_location->>'accuracy')::numeric)))::integer;
    end if;
  end if;

  -- Método de pagamento (tem de estar ativo).
  select * into v_pm from public.payment_methods where id = p_payment_method and is_active;
  if not found then
    raise exception 'Escolha um método de pagamento disponível.';
  end if;

  -- Itens: o servidor confirma cada produto e calcula o preço.
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'O carrinho está vazio ou é demasiado grande.';
  end if;

  for v_el in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_el) <> 'object' or coalesce(v_el->>'product_id', '') !~ v_uuid_re then
      raise exception 'Há um produto inválido no carrinho.';
    end if;
    if coalesce(v_el->>'quantity', '') !~ '^[0-9]{1,2}$' or (v_el->>'quantity')::integer < 1 then
      raise exception 'Quantidade inválida (1 a 99).';
    end if;
    v_pid := (v_el->>'product_id')::uuid;
    v_qty := (v_el->>'quantity')::integer;

    select p.id, p.name, p.price, p.store_id into v_prod
      from public.products p join public.stores s on s.id = p.store_id
     where p.id = v_pid and p.is_available and s.is_active;
    if not found then
      raise exception 'Um dos produtos já não está disponível. Atualize o carrinho.';
    end if;

    -- Opções escolhidas (sem repetidas e todas pertencentes a este produto).
    v_opt_ids := '{}';
    v_n_raw := 0;
    if jsonb_typeof(v_el->'options') = 'array' then
      v_n_raw := jsonb_array_length(v_el->'options');
      if v_n_raw > 30 or exists (
           select 1 from jsonb_array_elements(v_el->'options') x
            where jsonb_typeof(x) <> 'string' or (x #>> '{}') !~ v_uuid_re) then
        raise exception 'Uma das opções escolhidas é inválida.';
      end if;
      select coalesce(array_agg(distinct (x #>> '{}')::uuid), '{}') into v_opt_ids
        from jsonb_array_elements(v_el->'options') x;
    end if;

    select count(*), coalesce(sum(o.extra_price), 0),
           string_agg(o.label, ', ' order by g.sort_order, o.sort_order, o.label)
      into v_cnt, v_extra, v_summary
      from public.product_options o
      join public.product_option_groups g on g.id = o.group_id
     where o.id = any (v_opt_ids) and g.product_id = v_pid;
    if v_cnt <> coalesce(array_length(v_opt_ids, 1), 0) or v_n_raw <> v_cnt then
      raise exception 'Uma das opções escolhidas já não existe. Atualize o produto.';
    end if;

    for v_grp in
      select g.title, g.is_required, g.is_multiple,
             exists (select 1 from public.product_options o where o.group_id = g.id) as has_options,
             (select count(*) from public.product_options o where o.group_id = g.id and o.id = any (v_opt_ids)) as chosen
        from public.product_option_groups g
       where g.product_id = v_pid
    loop
      if v_grp.is_required and v_grp.has_options and v_grp.chosen = 0 then
        raise exception 'Escolha uma opção em "%" para % .', v_grp.title, v_prod.name;
      end if;
      if not v_grp.is_multiple and v_grp.chosen > 1 then
        raise exception 'Só pode escolher uma opção em "%".', v_grp.title;
      end if;
    end loop;

    v_lines := v_lines || jsonb_build_object(
      'product_id', v_pid,
      'name',       v_prod.name,
      'store_id',   v_prod.store_id,
      'qty',        v_qty,
      'unit',       v_prod.price + v_extra,
      'summary',    v_summary,
      'note',       nullif(left(btrim(coalesce(v_el->>'note', '')), 200), '')
    );
  end loop;

  -- Código de desconto (opcional): calculado aqui, com os preços do servidor. Se não servir, não se cria nada
  -- e devolve-se o motivo (sem erro, para a tentativa falhada ficar registada).
  if p_coupon is not null and btrim(p_coupon) <> '' then
    v_cp := private.coupon_apply(
      p_coupon, v_uid,
      (select coalesce(jsonb_agg(jsonb_build_object('store_id', t.store_id, 'subtotal', t.sub)), '[]'::jsonb)
         from (select (l->>'store_id')::uuid as store_id,
                      sum((l->>'unit')::numeric * (l->>'qty')::integer) as sub
                 from jsonb_array_elements(v_lines) l
                group by 1) t),
      true);
    if not coalesce((v_cp->>'ok')::boolean, false) then
      return jsonb_build_object('coupon_error', v_cp->>'error');
    end if;
  end if;

  -- Uma encomenda por loja.
  for v_store in
    select s.id as store_id, s.name, s.min_order, s.is_open, s.opens_at, s.closes_at
      from public.stores s
     where s.id in (select (l->>'store_id')::uuid from jsonb_array_elements(v_lines) l)
     order by s.name
  loop
    select coalesce(sum((l->>'unit')::numeric * (l->>'qty')::integer), 0) into v_sub
      from jsonb_array_elements(v_lines) l
     where (l->>'store_id')::uuid = v_store.store_id;

    if not private.store_is_open(v_store.is_open, v_store.opens_at, v_store.closes_at) then
      raise exception 'A loja "%" está fechada neste momento. Tira os produtos dela do carrinho ou tenta mais tarde.', v_store.name;
    end if;
    if v_sub < v_store.min_order then
      raise exception 'O pedido mínimo na loja "%" é de %. Adiciona mais produtos.', v_store.name, private.kz(v_store.min_order);
    end if;
    v_fee := private.delivery_fee_for(v_store.store_id, v_sub);
    v_disc := 0;
    if v_cp is not null then
      select coalesce(sum((e->>'discount')::numeric), 0) into v_disc
        from jsonb_array_elements(v_cp->'per_store') e
       where (e->>'store_id')::uuid = v_store.store_id;
    end if;

    insert into public.orders (
      customer_id, store_id, status, delivery_address, notes, subtotal, delivery_fee, discount, coupon_id, coupon_code, total,
      contact_name, contact_phone, delivery_reference, delivery_lat, delivery_lng, delivery_accuracy_m,
      checkout_id, request_key)
    values (
      v_uid, v_store.store_id, 'pending', v_addr, v_notes, v_sub, v_fee, v_disc,
      case when v_disc > 0 then (v_cp->>'coupon_id')::uuid end,
      case when v_disc > 0 then v_cp->>'code' end,
      v_sub + v_fee - v_disc,
      v_name, v_phone, v_ref, v_lat, v_lng, v_acc,
      v_checkout, p_request_key)
    returning * into v_order;

    if v_disc > 0 then
      insert into public.coupon_redemptions (coupon_id, customer_id, order_id, checkout_id, amount)
      values ((v_cp->>'coupon_id')::uuid, v_uid, v_order.id, v_checkout, v_disc);
    end if;

    insert into public.order_items (order_id, product_id, product_name, unit_price, quantity, options_summary, note)
    select v_order.id, (l->>'product_id')::uuid, l->>'name', (l->>'unit')::numeric,
           (l->>'qty')::integer, l->>'summary', l->>'note'
      from jsonb_array_elements(v_lines) l
     where (l->>'store_id')::uuid = v_store.store_id;

    insert into public.payments (order_id, method, amount, status, checkout_id, payment_method_id)
    values (v_order.id, v_pm.name, v_order.total, 'pending', v_checkout, v_pm.id);

    perform private.notify_admins(
      'Nova encomenda ' || v_order.code,
      v_name || ' · ' || v_store.name || ' · ' || private.kz(v_order.total) || ' · ' || v_pm.name,
      v_order.id);

    perform private.send_webhook(
      'order.created',
      format('🛵 Nova encomenda %s · %s · %s · %s', v_order.code, v_store.name, private.kz(v_order.total), v_pm.name),
      jsonb_build_object('order', jsonb_build_object(
        'code', v_order.code,
        'store', v_store.name,
        'subtotal', v_order.subtotal,
        'delivery_fee', v_order.delivery_fee,
        'discount', v_order.discount,
        'coupon', v_order.coupon_code,
        'total', v_order.total,
        'items', (select jsonb_agg(jsonb_build_object(
                    'name', oi.product_name, 'quantity', oi.quantity, 'unit_price', oi.unit_price,
                    'options', oi.options_summary, 'note', oi.note) order by oi.created_at, oi.product_name)
                  from public.order_items oi where oi.order_id = v_order.id),
        'customer', jsonb_build_object('name', v_name, 'phone', v_phone, 'address', v_addr,
                                       'reference', v_ref, 'notes', v_notes),
        'location', case when v_lat is not null then jsonb_build_object(
                      'lat', v_lat, 'lng', v_lng, 'accuracy_m', v_acc,
                      'maps_url', 'https://www.google.com/maps?q=' || v_lat || ',' || v_lng) end,
        'payment', jsonb_build_object('method', v_pm.name, 'requires_proof', v_pm.requires_proof, 'status', 'pending'))));
  end loop;

  -- Guarda nome e morada no perfil do cliente para a próxima compra (o telemóvel e o Gmail não mudam).
  update public.customers
     set full_name = v_name, address = v_addr
   where id = v_uid and (full_name is distinct from v_name or address is distinct from v_addr);

  return private.checkout_summary(v_uid, p_request_key);
end;
$function$;

revoke execute on function public.place_order(uuid, jsonb, jsonb, uuid, jsonb, text) from public, anon;
grant execute on function public.place_order(uuid, jsonb, jsonb, uuid, jsonb, text) to authenticated;
revoke execute on function private.coupon_apply(text, uuid, jsonb, boolean) from public;
revoke execute on function public.check_coupon(text, jsonb) from public, anon;
grant execute on function public.check_coupon(text, jsonb) to authenticated;
revoke execute on function public.admin_coupon_usage() from public, anon;
grant execute on function public.admin_coupon_usage() to authenticated;
