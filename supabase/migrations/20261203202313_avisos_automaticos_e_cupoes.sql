-- MOVA · Avisos automáticos (encomenda e pagamento) + cupões com público
--
-- 1) Cada aviso novo dentro da app (tabela notifications) também vai para o ecrã do telemóvel, sem ninguém clicar em nada.
--    A base de dados chama a função notify-push (pg_net) com um segredo interno guardado no Vault (PUSH_TRIGGER_SECRET).
--    As campanhas do painel (campaign_id preenchido) continuam a ser enviadas pelo painel; aqui ficam só os avisos automáticos.
-- 2) Avisos ao cliente: compra registada, comprovativo enviado, pagamento confirmado/recusado, a preparar, a caminho, entregue, cancelada.
-- 3) Cupões: «público» (todos os clientes ou só os escolhidos), lista dos cupões que o cliente pode usar (sem escrever códigos)
--    e aviso aos clientes quando um cupão novo é criado.

-- ---------------------------------------------------------------------------------------------------------------- segredo interno
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'PUSH_TRIGGER_SECRET') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'PUSH_TRIGGER_SECRET',
      'Segredo interno: a base de dados usa-o para chamar a função notify-push (avisos automáticos).');
  end if;
end $$;

create or replace function public.get_vault_secret(p_name text)
returns text
language sql
stable security definer
set search_path to ''
as $$
  select decrypted_secret
  from vault.decrypted_secrets
  where name = p_name
    and p_name in ('VAPID_PRIVATE_KEY', 'PUSH_TRIGGER_SECRET')
  limit 1
$$;
revoke all on function public.get_vault_secret(text) from public, anon, authenticated;
grant execute on function public.get_vault_secret(text) to service_role;

-- ---------------------------------------------------------------------------------------------------------------- tipos e destinos dos avisos
alter table public.notifications drop constraint if exists notifications_link_check;
alter table public.notifications add constraint notifications_link_check check (
  link is null
  or link = any (array['Main.dc.html', 'Pedidos.dc.html', 'favoritos.html', 'Carrinho.dc.html'])
  or link ~ '^(Restaurante\.dc\.html\?loja|Produto\.dc\.html\?produto)=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');

create or replace function private.notification_kind(p_title text)
returns text
language sql
immutable
set search_path to ''
as $$
  select case
    when p_title like 'Nova encomenda%'                        then 'new_order'
    when p_title like 'Comprovativo recebido%'                 then 'proof'
    when p_title like 'Comprovativo enviado%'                  then 'proof'
    when p_title like 'Compra registada%'                      then 'placed'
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

-- ---------------------------------------------------------------------------------------------------------------- push automático
create or replace function private.notifications_push()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_secret text;
  v_ids    uuid[];
  v_i      integer;
begin
  -- só os avisos sem campanha, de contas que têm pelo menos um telemóvel registado
  select array_agg(n.id) into v_ids
    from new_rows n
   where n.campaign_id is null
     and exists (select 1 from public.push_subscriptions s where s.user_id = n.user_id);
  if v_ids is null then
    return null;
  end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'PUSH_TRIGGER_SECRET' limit 1;
  if v_secret is null then
    return null;
  end if;
  for v_i in 1 .. cardinality(v_ids) by 100 loop
    perform net.http_post(
      url := 'https://klshoatsvvjaytiagved.supabase.co/functions/v1/notify-push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
      body := jsonb_build_object('action', 'notify', 'ids', to_jsonb(v_ids[v_i : least(v_i + 99, cardinality(v_ids))])),
      timeout_milliseconds := 20000);
  end loop;
  return null;
exception when others then
  return null;   -- um problema no push nunca pode impedir o aviso dentro da app
end;
$$;
revoke all on function private.notifications_push() from public, anon, authenticated;

drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push
  after insert on public.notifications
  referencing new table as new_rows
  for each statement execute function private.notifications_push();

-- ---------------------------------------------------------------------------------------------------------------- avisos da encomenda
create or replace function private.orders_status_notify()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_store text;
begin
  if new.status is distinct from old.status and new.status <> 'pending' then
    -- quem cancela a própria encomenda já sabe
    if new.status = 'cancelled' and (select auth.uid()) is not distinct from new.customer_id then
      return new;
    end if;
    select s.name into v_store from public.stores s where s.id = new.store_id;
    insert into public.notifications (user_id, title, body, order_id, link)
    values (
      new.customer_id,
      case new.status
        when 'preparing'  then 'A sua encomenda está a ser preparada'
        when 'on_the_way' then 'A sua encomenda está a caminho'
        when 'delivered'  then 'Encomenda entregue'
        else 'Encomenda cancelada'
      end,
      'Encomenda ' || new.code || coalesce(' · ' || v_store, '') ||
      case new.status
        when 'preparing'  then ' · a loja já está a tratar do seu pedido.'
        when 'on_the_way' then ' · já saiu e o entregador vai a caminho.'
        when 'delivered'  then ' · chegou! Obrigado por comprar na MOVA.'
        else ' · qualquer dúvida, fale com a equipa MOVA.'
      end,
      new.id,
      'Pedidos.dc.html');
  end if;
  return new;
end;
$$;

-- aviso único por compra (uma compra pode ter várias encomendas, uma por loja)
create or replace function private.notify_checkout(p_uid uuid, p_checkout uuid, p_method text, p_proof boolean)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_codes text;
  v_total numeric;
  v_first uuid;
begin
  select string_agg(o.code, ', ' order by o.code), coalesce(sum(o.total), 0), (array_agg(o.id order by o.code))[1]
    into v_codes, v_total, v_first
    from public.orders o
   where o.checkout_id = p_checkout and o.customer_id = p_uid;
  if v_codes is null then
    return;
  end if;
  insert into public.notifications (user_id, title, body, order_id, link)
  values (
    p_uid,
    'Compra registada',
    'Encomenda(s) ' || v_codes || ' · ' || private.kz(v_total) ||
    case when p_proof then ' · envie o comprovativo do pagamento (' || p_method || ') para começarmos a preparar.'
         else ' · pagamento: ' || p_method || '.' end,
    v_first,
    'Pedidos.dc.html');
end;
$$;
revoke all on function private.notify_checkout(uuid, uuid, text, boolean) from public, anon, authenticated;

-- place_order, attach_payment_proofs, review_payment: acrescenta os avisos ao cliente (sem reescrever o resto das funções)
do $m$
declare
  d  text;
  d2 text;
begin
  -- compra registada
  d := pg_get_functiondef('public.place_order(uuid,jsonb,jsonb,uuid,jsonb,text)'::regprocedure);
  d2 := replace(d,
$a$
  return private.checkout_summary(v_uid, p_request_key);
end;
$a$,
$b$
  perform private.notify_checkout(v_uid, v_checkout, v_pm.name, v_pm.requires_proof);

  return private.checkout_summary(v_uid, p_request_key);
end;
$b$);
  if d2 = d then raise exception 'place_order: ponto de inserção não encontrado'; end if;
  execute d2;

  -- comprovativo enviado
  d := pg_get_functiondef('public.attach_payment_proofs(uuid,text)'::regprocedure);
  d2 := replace(d,
$a$
  perform private.notify_admins(
    'Comprovativo recebido',
$a$,
$b$
  insert into public.notifications (user_id, title, body, order_id, link)
  values (
    v_uid,
    'Comprovativo enviado',
    'Encomenda(s) ' || v_codes || ' · a equipa MOVA vai confirmar o pagamento em breve.',
    (select o.id from public.orders o where o.checkout_id = p_checkout and o.customer_id = v_uid order by o.code limit 1),
    'Pedidos.dc.html');

  perform private.notify_admins(
    'Comprovativo recebido',
$b$);
  if d2 = d then raise exception 'attach_payment_proofs: ponto de inserção não encontrado'; end if;
  execute d2;

  -- pagamento confirmado / recusado
  d := pg_get_functiondef('public.review_payment(uuid,text,text)'::regprocedure);
  d2 := replace(d,
$a$  insert into public.notifications (user_id, title, body, order_id)
  values (
    v_o.customer_id,
    case p_decision when 'confirmed' then 'Pagamento confirmado' else 'Pagamento recusado' end,
    'Encomenda(s) ' || v_codes || coalesce(' · ' || v_note, ''),
    v_o.id);$a$,
$b$  insert into public.notifications (user_id, title, body, order_id, link)
  values (
    v_o.customer_id,
    case p_decision when 'confirmed' then 'Pagamento confirmado' else 'Pagamento recusado' end,
    'Encomenda(s) ' || v_codes ||
      case when p_decision = 'confirmed' then ' · já estamos a tratar do seu pedido' else '' end ||
      coalesce(' · ' || v_note, ''),
    v_o.id,
    'Pedidos.dc.html');$b$);
  if d2 = d then raise exception 'review_payment: ponto de inserção não encontrado'; end if;
  execute d2;
end $m$;

-- ---------------------------------------------------------------------------------------------------------------- cupões: público
alter table public.coupons add column if not exists audience text not null default 'all';
alter table public.coupons drop constraint if exists coupons_audience_check;
alter table public.coupons add constraint coupons_audience_check check (audience in ('all', 'selected'));
alter table public.coupons add column if not exists notified_at timestamptz;

create table if not exists public.coupon_audience (
  coupon_id   uuid not null references public.coupons (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (coupon_id, customer_id)
);
create index if not exists coupon_audience_customer_idx on public.coupon_audience (customer_id);
alter table public.coupon_audience enable row level security;
drop policy if exists coupon_audience_admin_all on public.coupon_audience;
create policy coupon_audience_admin_all on public.coupon_audience
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));
revoke all on public.coupon_audience from anon;

-- um cupão só para clientes escolhidos não existe para os outros (mesma resposta que um código errado)
do $m$
declare
  d  text;
  d2 text;
begin
  d := pg_get_functiondef('private.coupon_apply(text,uuid,jsonb,boolean)'::regprocedure);
  d2 := replace(d,
$a$
  if c.starts_at is not null and c.starts_at > now() then
$a$,
$b$
  if c.audience = 'selected'
     and not exists (select 1 from public.coupon_audience a where a.coupon_id = c.id and a.customer_id = p_customer) then
    insert into public.coupon_attempts (customer_id) values (p_customer);
    return jsonb_build_object('ok', false, 'error', v_bad);
  end if;

  if c.starts_at is not null and c.starts_at > now() then
$b$);
  if d2 = d then raise exception 'coupon_apply: ponto de inserção não encontrado'; end if;
  execute d2;
end $m$;

-- Cupões que ESTE cliente pode usar agora (o cliente nunca escreve códigos). Com o carrinho, diz também quanto poupa
-- ou o que falta para o cupão valer.
create or replace function public.my_coupons(p_stores jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_clean jsonb;
  v_el    jsonb;
  c       record;
  r       jsonb;
  v_used  integer;
  v_mine  integer;
  v_out   jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'Inicie sessão.' using errcode = '28000';
  end if;
  if not exists (select 1 from public.customers where id = v_uid) then
    return '[]'::jsonb;
  end if;

  if p_stores is not null and jsonb_typeof(p_stores) = 'array' and jsonb_array_length(p_stores) between 1 and 20 then
    v_clean := '[]'::jsonb;
    for v_el in select value from jsonb_array_elements(p_stores) loop
      if jsonb_typeof(v_el) <> 'object' or coalesce(v_el->>'store_id', '') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
         or jsonb_typeof(v_el->'subtotal') <> 'number' or (v_el->>'subtotal')::numeric < 0 or (v_el->>'subtotal')::numeric > 1000000000 then
        v_clean := null;
        exit;
      end if;
    end loop;
    if v_clean is not null then
      select jsonb_agg(jsonb_build_object('store_id', t.sid, 'subtotal', t.sub)) into v_clean
        from (select (e->>'store_id')::uuid as sid, sum((e->>'subtotal')::numeric) as sub
                from jsonb_array_elements(p_stores) e group by 1) t;
    end if;
  end if;

  for c in
    select cp.*, s.name as store_name
      from public.coupons cp
      left join public.stores s on s.id = cp.store_id
     where cp.is_active
       and (cp.starts_at is null or cp.starts_at <= now())
       and (cp.ends_at is null or cp.ends_at > now())
       and (cp.audience = 'all'
            or exists (select 1 from public.coupon_audience a where a.coupon_id = cp.id and a.customer_id = v_uid))
     order by cp.created_at desc
     limit 30
  loop
    select count(distinct x.checkout_id) into v_used
      from public.coupon_redemptions x join public.orders o on o.id = x.order_id
     where x.coupon_id = c.id and o.status <> 'cancelled';
    continue when c.max_uses is not null and v_used >= c.max_uses;
    select count(distinct x.checkout_id) into v_mine
      from public.coupon_redemptions x join public.orders o on o.id = x.order_id
     where x.coupon_id = c.id and x.customer_id = v_uid and o.status <> 'cancelled';
    continue when v_mine >= c.per_customer;

    r := null;
    if v_clean is not null then
      r := private.coupon_apply(c.code, v_uid, v_clean, false);
    end if;
    v_out := v_out || jsonb_build_object(
      'code', c.code, 'title', c.title, 'kind', c.kind, 'value', c.value, 'max_discount', c.max_discount,
      'min_order', c.min_order, 'store_id', c.store_id, 'store_name', c.store_name, 'ends_at', c.ends_at,
      'ok', case when r is null then null else coalesce((r->>'ok')::boolean, false) end,
      'discount', case when r is not null and coalesce((r->>'ok')::boolean, false) then (r->>'discount')::numeric end,
      'reason', case when r is not null and not coalesce((r->>'ok')::boolean, false) then replace(coalesce(r->>'error', ''), 'código', 'cupão') end);
  end loop;

  select coalesce(jsonb_agg(e order by ((e->>'ok') = 'true') desc nulls last, coalesce((e->>'discount')::numeric, 0) desc, e->>'code'), '[]'::jsonb)
    into v_out from jsonb_array_elements(v_out) e;
  return v_out;
end;
$$;
revoke all on function public.my_coupons(jsonb) from public, anon;
grant execute on function public.my_coupons(jsonb) to authenticated;

-- Painel: define o público do cupão e (opcional) avisa os clientes por notificação (dentro da app + telemóvel).
create or replace function public.admin_coupon_audience(
  p_coupon uuid, p_audience text, p_customers uuid[] default '{}', p_notify boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  c        public.coupons;
  v_cust   uuid[] := coalesce(p_customers, '{}');
  v_ids    uuid[];
  v_n      integer := 0;
  v_err    text;
  v_value  text;
  v_store  text;
begin
  if not public.is_admin() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if p_audience is null or p_audience not in ('all', 'selected') then
    raise exception 'Escolhe a quem se destina o cupão.';
  end if;
  if cardinality(v_cust) > 2000 then
    raise exception 'Escolheste clientes a mais (máximo 2000).';
  end if;
  select * into c from public.coupons where id = p_coupon for update;
  if not found then
    raise exception 'Cupão não encontrado.';
  end if;

  delete from public.coupon_audience where coupon_id = c.id;
  if p_audience = 'selected' then
    insert into public.coupon_audience (coupon_id, customer_id)
    select c.id, u.x from (select distinct unnest(v_cust) as x) u
     where exists (select 1 from public.customers cu where cu.id = u.x);
    get diagnostics v_n = row_count;
    if v_n = 0 then
      raise exception 'Escolhe pelo menos um cliente para este cupão.';
    end if;
  end if;
  update public.coupons set audience = p_audience where id = c.id;

  if p_notify then
    if not c.is_active then
      v_err := 'O cupão está inativo; ative-o antes de avisar os clientes.';
    elsif c.ends_at is not null and c.ends_at <= now() then
      v_err := 'Este cupão já terminou.';
    elsif c.notified_at is not null and c.notified_at > now() - interval '1 minute' then
      v_err := 'Os clientes já foram avisados há instantes.';
    else
      if p_audience = 'all' then
        select array_agg(cu.id) into v_ids from public.customers cu;
      else
        select array_agg(a.customer_id) into v_ids from public.coupon_audience a where a.coupon_id = c.id;
      end if;
      if v_ids is null then
        v_err := 'Ainda não há clientes para avisar.';
      else
        v_value := case when c.kind = 'percent' then trim_scale(c.value)::text || '%' else private.kz(c.value) end;
        select s.name into v_store from public.stores s where s.id = c.store_id;
        insert into public.notifications (user_id, title, body, kind, link)
        select u, 'Cupão disponível para si',
               coalesce(nullif(c.title, ''), 'Desconto') || ' · ' || v_value || ' de desconto' ||
               case when v_store is not null then ' na loja ' || v_store else '' end ||
               case when c.ends_at is not null then ' · até ' || to_char(c.ends_at at time zone 'Africa/Luanda' - interval '1 second', 'DD/MM') else '' end ||
               ' · use-o ao finalizar a compra.',
               'promo', 'Carrinho.dc.html'
          from unnest(v_ids) as u;
        v_n := cardinality(v_ids);
        update public.coupons set notified_at = now() where id = c.id;
      end if;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'audience', p_audience,
    'notified', case when p_notify and v_err is null then v_n else 0 end,
    'notify_error', v_err);
end;
$$;
revoke all on function public.admin_coupon_audience(uuid, text, uuid[], boolean) from public, anon;
grant execute on function public.admin_coupon_audience(uuid, text, uuid[], boolean) to authenticated;
