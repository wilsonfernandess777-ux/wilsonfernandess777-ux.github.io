-- MOVA · Etapa 8b · Frete editável, pedido mínimo, loja aberta/fechada, «Poupe» e cancelar pedido.
-- Tudo é validado AQUI (no servidor): o ecrã só mostra o que a base de dados vai aplicar.

-- 1) Regras gerais da loja (uma só linha). Leitura pública (o carrinho precisa de as conhecer); só o administrador altera.
create table public.shop_settings (
  id                  boolean primary key default true check (id),
  shipping_mode       text    not null default 'per_store' check (shipping_mode in ('per_store', 'flat')),
  flat_fee            numeric not null default 0 check (flat_fee >= 0 and flat_fee <= 10000000),
  free_from           numeric check (free_from is null or (free_from > 0 and free_from <= 1000000000)),
  poupe_enabled       boolean not null default true,
  suggestions_enabled boolean not null default true,
  updated_at          timestamptz not null default now()
);
insert into public.shop_settings (id) values (true);

comment on table public.shop_settings is
  'Regras de entrega do marketplace: frete por loja ou igual para todas, entrega grátis a partir de um valor, cartão «Poupe» e sugestões no carrinho. Leitura pública, só o administrador altera.';

create trigger shop_settings_set_updated_at before update on public.shop_settings
  for each row execute function public.set_updated_at();

alter table public.shop_settings enable row level security;
revoke insert, delete, truncate on table public.shop_settings from anon, authenticated;
revoke update on table public.shop_settings from anon;
create policy shop_settings_select on public.shop_settings
  for select to anon, authenticated using (true);
create policy shop_settings_admin_update on public.shop_settings
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- 2) Regras de cada loja.
alter table public.stores
  add column min_order  numeric not null default 0 check (min_order >= 0 and min_order <= 1000000000),
  add column free_from  numeric check (free_from is null or (free_from > 0 and free_from <= 1000000000)),
  add column is_open    boolean not null default true,
  add column opens_at   time,
  add column closes_at  time;

comment on column public.stores.min_order is 'Pedido mínimo (produtos) em Kz. 0 = sem mínimo.';
comment on column public.stores.free_from is 'Entrega grátis a partir deste valor de produtos, só para esta loja. Vazio = usa a regra geral (shop_settings.free_from).';
comment on column public.stores.is_open   is 'Interruptor manual: desligado = loja fechada (não recebe encomendas).';
comment on column public.stores.opens_at  is 'Hora de abertura (Luanda). Com closes_at define o horário; vazio = sem horário (aberta enquanto o interruptor estiver ligado).';
comment on column public.stores.closes_at is 'Hora de fecho (Luanda). Se for menor que a de abertura, passa da meia-noite.';

-- 3) Funções partilhadas pelo carrinho e pelo servidor.
create or replace function private.store_is_open(p_is_open boolean, p_opens time, p_closes time)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  t time := (now() at time zone 'Africa/Luanda')::time;
begin
  if not coalesce(p_is_open, true) then
    return false;
  end if;
  if p_opens is null or p_closes is null or p_opens = p_closes then
    return true;
  end if;
  if p_opens < p_closes then
    return t >= p_opens and t < p_closes;
  end if;
  return t >= p_opens or t < p_closes;   -- horário que passa da meia-noite
end;
$$;

create or replace function private.delivery_fee_for(p_store uuid, p_subtotal numeric)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when coalesce(s.free_from, g.free_from) is not null and p_subtotal >= coalesce(s.free_from, g.free_from) then 0
           when g.shipping_mode = 'flat' then g.flat_fee
           else s.delivery_fee
         end
    from public.stores s
   cross join public.shop_settings g
   where s.id = p_store;
$$;

revoke execute on function private.store_is_open(boolean, time, time) from public;
revoke execute on function private.delivery_fee_for(uuid, numeric) from public;

-- 4) place_order: o servidor aplica loja fechada, pedido mínimo e frete (já não confia no valor da loja sem regras).
create or replace function public.place_order(
  p_request_key uuid, p_items jsonb, p_customer jsonb, p_payment_method uuid, p_location jsonb default null)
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

    insert into public.orders (
      customer_id, store_id, status, delivery_address, notes, subtotal, delivery_fee, total,
      contact_name, contact_phone, delivery_reference, delivery_lat, delivery_lng, delivery_accuracy_m,
      checkout_id, request_key)
    values (
      v_uid, v_store.store_id, 'pending', v_addr, v_notes, v_sub, v_fee, v_sub + v_fee,
      v_name, v_phone, v_ref, v_lat, v_lng, v_acc,
      v_checkout, p_request_key)
    returning * into v_order;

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

-- 5) O cliente cancela a encomenda enquanto ela ainda está «pendente» e o pagamento não foi confirmado.
create or replace function public.cancel_order(p_order uuid)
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
  if p_order is null then
    raise exception 'Pedido inválido.';
  end if;
  select * into v_o from public.orders where id = p_order and customer_id = v_uid for update;
  if not found then
    raise exception 'Encomenda não encontrada.';
  end if;
  if v_o.status = 'cancelled' then
    return jsonb_build_object('already', true);
  end if;
  if v_o.status <> 'pending' then
    raise exception 'Esta encomenda já está a ser tratada e não pode ser cancelada aqui. Fala com a equipa MOVA.';
  end if;
  if exists (select 1 from public.payments where order_id = v_o.id and status = 'confirmed') then
    raise exception 'O pagamento desta encomenda já foi confirmado. Fala com a equipa MOVA para a cancelar.';
  end if;

  update public.orders set status = 'cancelled' where id = v_o.id;
  update public.payments
     set status = 'rejected', review_note = coalesce(review_note, 'Encomenda cancelada pelo cliente.')
   where order_id = v_o.id and status = 'pending';

  perform private.notify_admins(
    'Cliente cancelou a encomenda',
    'Encomenda ' || v_o.code || coalesce(' · ' || nullif(v_o.contact_name, ''), '') || coalesce(' · ' || nullif(v_o.contact_phone, ''), ''),
    v_o.id);
  perform private.send_webhook(
    'order.cancelled',
    format('❌ Encomenda cancelada pelo cliente · %s', v_o.code),
    jsonb_build_object('order', v_o.code));

  return jsonb_build_object('cancelled', true);
end;
$$;

revoke all on function public.cancel_order(uuid) from public, anon;
grant execute on function public.cancel_order(uuid) to authenticated;
