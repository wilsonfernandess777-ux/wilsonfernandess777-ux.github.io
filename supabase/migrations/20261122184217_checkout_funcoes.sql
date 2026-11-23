-- MOVA · Finalização de compra · Parte 2 · Funções seguras no servidor
-- Só adiciona (create or replace de funções novas). Não apaga nada.
--
-- Regra de ouro: o cliente envia SÓ o que quer (produto, quantidade, opções) e os seus dados. Os preços,
-- o estado, os totais e a taxa de entrega são calculados aqui, no servidor, a partir do catálogo.
-- Ninguém consegue criar encomendas nem alterar pagamentos directamente pela API (continua sem política de INSERT).

-- ---------------------------------------------------------------- auxiliares internas (esquema "private")
create or replace function private.kz(n numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select replace(to_char(round(n), 'FM999,999,999,999'), ',', ' ') || ' Kz';
$$;

-- Notificação na app para todos os administradores.
create or replace function private.notify_admins(p_title text, p_body text, p_order uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, title, body, order_id)
  select a.user_id, p_title, p_body, p_order from public.admins a;
$$;

-- Envia o webhook (se estiver configurado e ativo). Nunca falha: um webhook em baixo não pode impedir uma encomenda.
-- p_force = true ignora o interruptor "ativo" (usado só no botão de teste do painel).
create or replace function private.send_webhook(p_event text, p_text text, p_data jsonb, p_force boolean default false)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  s record;
  v_id bigint;
begin
  select webhook_url, webhook_enabled into s from public.app_settings where id;
  if not found or s.webhook_url is null or not (s.webhook_enabled or p_force) then
    return null;
  end if;
  begin
    select net.http_post(
      url := s.webhook_url,
      -- "text" (Slack, Make, Zapier, n8n) e "content" (Discord) com a mesma frase; "data" tem os detalhes.
      body := jsonb_build_object('event', p_event, 'text', p_text, 'content', p_text,
                                 'sent_at', now(), 'data', coalesce(p_data, '{}'::jsonb)),
      headers := jsonb_build_object('Content-Type', 'application/json', 'User-Agent', 'MOVA-Webhook/1.0')
    ) into v_id;
  exception when others then
    update public.app_settings
       set webhook_last_status = 'Erro ao enviar: ' || left(sqlerrm, 150), webhook_last_at = now()
     where id;
    return null;
  end;
  return v_id;
end;
$$;

-- Resumo de uma compra (todas as encomendas criadas com a mesma chave). Usado por place_order.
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
    'method',         (array_agg(p.method))[1],
    'requires_proof', coalesce(bool_or(pm.requires_proof), false),
    'orders',         jsonb_agg(jsonb_build_object('id', o.id, 'code', o.code, 'store', s.name, 'total', o.total)
                                order by o.created_at, o.code)
  )
  from public.orders o
  join public.stores s on s.id = o.store_id
  left join public.payments p on p.order_id = o.id
  left join public.payment_methods pm on pm.id = p.payment_method_id
  where o.customer_id = p_customer and o.request_key = p_request_key;
$$;

-- Avisa o cliente na app quando o estado da encomenda muda.
create or replace function private.orders_status_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status and new.status <> 'pending' then
    insert into public.notifications (user_id, title, body, order_id)
    values (
      new.customer_id,
      case new.status
        when 'preparing'  then 'A sua encomenda está a ser preparada'
        when 'on_the_way' then 'A sua encomenda está a caminho'
        when 'delivered'  then 'Encomenda entregue'
        else 'Encomenda cancelada'
      end,
      'Encomenda ' || new.code,
      new.id
    );
  end if;
  return new;
end;
$$;

drop trigger if exists orders_status_notify on public.orders;
create trigger orders_status_notify
  after update of status on public.orders
  for each row execute function private.orders_status_notify();

-- ---------------------------------------------------------------- place_order (o cliente finaliza a compra)
-- p_items:    [{ "product_id": uuid, "quantity": 1..99, "options": [uuid, ...], "note": "..." }]
-- p_customer: { "full_name", "phone", "address", "reference", "notes" }
-- p_location: null ou { "lat", "lng", "accuracy" }  (ponto de entrega, capturado uma única vez)
-- Cria UMA encomenda por loja, com o respetivo pagamento pendente, e avisa os administradores.
create or replace function public.place_order(
  p_request_key    uuid,
  p_items          jsonb,
  p_customer       jsonb,
  p_payment_method uuid,
  p_location       jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
    select s.id as store_id, s.name, s.delivery_fee
      from public.stores s
     where s.id in (select (l->>'store_id')::uuid from jsonb_array_elements(v_lines) l)
     order by s.name
  loop
    select coalesce(sum((l->>'unit')::numeric * (l->>'qty')::integer), 0) into v_sub
      from jsonb_array_elements(v_lines) l
     where (l->>'store_id')::uuid = v_store.store_id;

    insert into public.orders (
      customer_id, store_id, status, delivery_address, notes, subtotal, delivery_fee, total,
      contact_name, contact_phone, delivery_reference, delivery_lat, delivery_lng, delivery_accuracy_m,
      checkout_id, request_key)
    values (
      v_uid, v_store.store_id, 'pending', v_addr, v_notes, v_sub, v_store.delivery_fee, v_sub + v_store.delivery_fee,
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
$$;

-- ---------------------------------------------------------------- attach_payment_proofs (o cliente envia o comprovativo)
-- O ficheiro já foi carregado para o armazenamento privado "payment-proofs", na pasta do próprio cliente.
create or replace function public.attach_payment_proofs(p_checkout uuid, p_path text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_n     integer;
  v_total numeric;
  v_codes text;
begin
  if v_uid is null then
    raise exception 'Inicie sessão.' using errcode = '28000';
  end if;
  if p_checkout is null or p_path is null or char_length(p_path) > 200
     or p_path !~ ('^' || v_uid::text || '/[A-Za-z0-9._-]+$') then
    raise exception 'Comprovativo inválido.';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'payment-proofs' and name = p_path) then
    raise exception 'O ficheiro do comprovativo não foi encontrado. Envie-o outra vez.';
  end if;

  with u as (
    update public.payments p
       set proof_path = p_path, status = 'pending', review_note = null
      from public.orders o
     where p.checkout_id = p_checkout and o.id = p.order_id and o.customer_id = v_uid
       and p.status in ('pending', 'rejected')
    returning p.amount, o.code, o.id as order_id
  )
  select count(*), coalesce(sum(amount), 0), string_agg(code, ', ' order by code)
    into v_n, v_total, v_codes
    from u;

  if v_n = 0 then
    raise exception 'Não há pagamento por confirmar nesta compra.';
  end if;

  perform private.notify_admins(
    'Comprovativo recebido',
    'Encomenda(s) ' || v_codes || ' · ' || private.kz(v_total),
    (select o.id from public.orders o where o.checkout_id = p_checkout and o.customer_id = v_uid order by o.code limit 1));

  perform private.send_webhook(
    'payment.proof_received',
    format('🧾 Comprovativo recebido · %s · %s', v_codes, private.kz(v_total)),
    jsonb_build_object('orders', v_codes, 'total', v_total));

  return jsonb_build_object('updated', v_n, 'orders', v_codes, 'total', v_total);
end;
$$;

-- ---------------------------------------------------------------- review_payment (o administrador confirma ou recusa)
-- Uma transferência pode cobrir várias encomendas da mesma compra: a decisão aplica-se a todas.
create or replace function public.review_payment(p_order uuid, p_decision text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_o     public.orders;
  v_note  text;
  v_n     integer;
  v_total numeric;
  v_codes text;
begin
  if not public.is_admin() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if p_decision not in ('confirmed', 'rejected') then
    raise exception 'Decisão inválida.';
  end if;
  select * into v_o from public.orders where id = p_order;
  if not found then
    raise exception 'Encomenda não encontrada.';
  end if;
  v_note := nullif(left(btrim(coalesce(p_note, '')), 200), '');
  if p_decision = 'rejected' and v_note is null then
    raise exception 'Indique o motivo da recusa para o cliente saber o que corrigir.';
  end if;

  with u as (
    update public.payments p
       set status = p_decision,
           confirmed_by = case when p_decision = 'confirmed' then v_uid end,
           confirmed_at = case when p_decision = 'confirmed' then now() end,
           review_note = v_note
      from public.orders o
     where o.id = p.order_id
       and p.status in ('pending', 'rejected')
       and (p.order_id = v_o.id or (v_o.checkout_id is not null and p.checkout_id = v_o.checkout_id))
    returning p.amount, o.code
  )
  select count(*), coalesce(sum(amount), 0), string_agg(code, ', ' order by code)
    into v_n, v_total, v_codes
    from u;

  if v_n = 0 then
    raise exception 'Este pagamento já foi confirmado.';
  end if;

  insert into public.notifications (user_id, title, body, order_id)
  values (
    v_o.customer_id,
    case p_decision when 'confirmed' then 'Pagamento confirmado' else 'Pagamento recusado' end,
    'Encomenda(s) ' || v_codes || coalesce(' · ' || v_note, ''),
    v_o.id);

  return jsonb_build_object('updated', v_n, 'orders', v_codes, 'total', v_total, 'decision', p_decision);
end;
$$;

-- ---------------------------------------------------------------- webhook: teste e resultado (só administradores)
create or replace function public.send_test_webhook()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if not public.is_admin() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if (select webhook_url from public.app_settings where id) is null then
    raise exception 'Guarde primeiro o endereço do webhook.';
  end if;
  v_id := private.send_webhook(
    'test', '✅ MOVA: a ligação do webhook está a funcionar.',
    jsonb_build_object('note', 'Mensagem de teste enviada pelo painel de administração.'), true);
  if v_id is null then
    raise exception 'Não foi possível enviar o teste.';
  end if;
  return v_id;
end;
$$;

-- Devolve a resposta do teste (null enquanto o servidor ainda não respondeu) e guarda-a como último estado.
create or replace function public.webhook_result(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_txt text;
begin
  if not public.is_admin() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  select status_code, timed_out, error_msg into r from net._http_response where id = p_id;
  if not found then
    return null;
  end if;
  v_txt := case
    when r.timed_out then 'Sem resposta (tempo esgotado)'
    when r.error_msg is not null then 'Erro: ' || left(r.error_msg, 150)
    when r.status_code between 200 and 299 then 'Recebido (código ' || r.status_code || ')'
    else 'O destino respondeu com o código ' || r.status_code
  end;
  update public.app_settings set webhook_last_status = v_txt, webhook_last_at = now() where id;
  return jsonb_build_object('ok', coalesce(r.status_code between 200 and 299, false), 'status', r.status_code, 'message', v_txt);
end;
$$;

-- ---------------------------------------------------------------- permissões de execução
revoke execute on function private.kz(numeric) from public;
revoke execute on function private.notify_admins(text, text, uuid) from public;
revoke execute on function private.send_webhook(text, text, jsonb, boolean) from public;
revoke execute on function private.checkout_summary(uuid, uuid) from public;
revoke execute on function private.orders_status_notify() from public;

revoke execute on function public.place_order(uuid, jsonb, jsonb, uuid, jsonb) from public, anon;
revoke execute on function public.attach_payment_proofs(uuid, text) from public, anon;
revoke execute on function public.review_payment(uuid, text, text) from public, anon;
revoke execute on function public.send_test_webhook() from public, anon;
revoke execute on function public.webhook_result(bigint) from public, anon;
grant execute on function public.place_order(uuid, jsonb, jsonb, uuid, jsonb) to authenticated;
grant execute on function public.attach_payment_proofs(uuid, text) to authenticated;
grant execute on function public.review_payment(uuid, text, text) to authenticated;
grant execute on function public.send_test_webhook() to authenticated;
grant execute on function public.webhook_result(bigint) to authenticated;
