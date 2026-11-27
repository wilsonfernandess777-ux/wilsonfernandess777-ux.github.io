-- MOVA · Etapa 6 · Notificações enviadas pelo administrador aos clientes
-- Aditiva: não apaga nem altera dados existentes.
--   1. As notificações passam a poder ter um destino (loja, produto, início, pedidos ou favoritos).
--   2. notification_campaigns guarda o histórico de envios (só o administrador lê; só as funções escrevem).
--   3. Funções do painel: contar o público e enviar. Só administradores as podem usar.

-- ---------------------------------------------------------------- 1. destino e campanha nas notificações
alter table public.notifications add column if not exists link text;
alter table public.notifications add column if not exists campaign_id uuid;

-- O destino é sempre uma página da própria app (nunca um endereço externo).
alter table public.notifications drop constraint if exists notifications_link_check;
alter table public.notifications add constraint notifications_link_check check (
  link is null
  or link in ('Main.dc.html', 'Pedidos.dc.html', 'favoritos.html')
  or link ~ '^(Restaurante\.dc\.html\?loja|Produto\.dc\.html\?produto)=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
);

-- ---------------------------------------------------------------- 2. histórico de envios
create table if not exists public.notification_campaigns (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (char_length(title) between 1 and 80),
  body          text check (body is null or char_length(body) <= 300),
  link          text,
  audience      text not null check (audience in ('all', 'new', 'inactive', 'top', 'one')),
  customer_id   uuid references public.customers (id) on delete set null,
  recipients    integer not null default 0,
  -- Estado do envio para o telemóvel (push). 'none' = ainda não tentado.
  push_status   text not null default 'none' check (push_status in ('none', 'sent', 'nobody', 'not_configured', 'failed')),
  push_message_id text,
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists notification_campaigns_created_idx on public.notification_campaigns (created_at desc);
create index if not exists notification_campaigns_customer_idx on public.notification_campaigns (customer_id);
create index if not exists notification_campaigns_created_by_idx on public.notification_campaigns (created_by);

alter table public.notifications drop constraint if exists notifications_campaign_id_fkey;
alter table public.notifications add constraint notifications_campaign_id_fkey
  foreign key (campaign_id) references public.notification_campaigns (id) on delete set null;
create index if not exists notifications_campaign_idx on public.notifications (campaign_id);

alter table public.notification_campaigns enable row level security;
revoke all on table public.notification_campaigns from anon;
revoke insert, update, delete on table public.notification_campaigns from authenticated;

drop policy if exists notification_campaigns_admin_select on public.notification_campaigns;
create policy notification_campaigns_admin_select on public.notification_campaigns
  for select to authenticated
  using ((select public.is_admin()));

-- ---------------------------------------------------------------- 3. quem recebe
-- Números por cliente (sem contas bloqueadas). Só para uso das funções abaixo.
create or replace function private.customer_stats()
returns table (id uuid, orders_count bigint, last_order_at timestamptz, paid_total numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id,
         count(o.id) filter (where o.status <> 'cancelled'),
         max(o.created_at) filter (where o.status <> 'cancelled'),
         coalesce(sum(o.total) filter (
           where o.status <> 'cancelled'
             and exists (select 1 from public.payments pp where pp.order_id = o.id and pp.status = 'confirmed')), 0)
    from public.customers c
    join auth.users u on u.id = c.id
    left join public.orders o on o.customer_id = c.id
   where not (u.banned_until is not null and u.banned_until > now())
   group by c.id;
$$;
revoke execute on function private.customer_stats() from public, anon, authenticated;

-- Públicos: all (todos), new (nunca compraram), inactive (compraram mas há mais de 30 dias que não compram),
-- top (os 20 que mais pagaram), one (um cliente à escolha).
create or replace function private.notify_targets(p_audience text, p_customer uuid default null)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_audience = 'top' then
    return query select s.id from private.customer_stats() s where s.paid_total > 0 order by s.paid_total desc, s.id limit 20;
  elsif p_audience = 'all' then
    return query select s.id from private.customer_stats() s;
  elsif p_audience = 'new' then
    return query select s.id from private.customer_stats() s where s.orders_count = 0;
  elsif p_audience = 'inactive' then
    return query select s.id from private.customer_stats() s where s.orders_count > 0 and s.last_order_at < now() - interval '30 days';
  elsif p_audience = 'one' then
    return query select s.id from private.customer_stats() s where s.id = p_customer;
  end if;
  return;
end;
$$;
revoke execute on function private.notify_targets(text, uuid) from public, anon, authenticated;

-- Quantos clientes vão receber (para mostrar antes de enviar).
create or replace function public.admin_notify_count(p_audience text, p_customer uuid default null)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if p_audience is null or p_audience not in ('all', 'new', 'inactive', 'top', 'one') then
    raise exception 'Escolhe a quem enviar.';
  end if;
  return (select count(*)::integer from private.notify_targets(p_audience, p_customer));
end;
$$;
revoke execute on function public.admin_notify_count(text, uuid) from public, anon;
grant execute on function public.admin_notify_count(text, uuid) to authenticated;

-- Envia: cria a notificação dentro da app para cada cliente do público e regista o envio no histórico.
create or replace function public.admin_send_notification(
  p_title text, p_body text, p_link text, p_audience text, p_customer uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_body  text := nullif(btrim(coalesce(p_body, '')), '');
  v_link  text := nullif(btrim(coalesce(p_link, '')), '');
  v_ids   uuid[];
  v_n     integer;
  v_id    uuid;
  v_ref   text;
begin
  if not public.is_admin() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if char_length(v_title) < 1 or char_length(v_title) > 80 then
    raise exception 'Escreve um título com até 80 letras.';
  end if;
  if v_body is not null and char_length(v_body) > 300 then
    raise exception 'A mensagem pode ter até 300 letras.';
  end if;
  if p_audience is null or p_audience not in ('all', 'new', 'inactive', 'top', 'one') then
    raise exception 'Escolhe a quem enviar.';
  end if;
  if p_audience = 'one' and (p_customer is null or not exists (select 1 from public.customers c where c.id = p_customer)) then
    raise exception 'Escolhe o cliente.';
  end if;

  -- O destino tem de existir (para o cliente nunca tocar num aviso que leva a lado nenhum).
  if v_link is not null then
    if v_link not in ('Main.dc.html', 'Pedidos.dc.html', 'favoritos.html') then
      v_ref := substring(v_link from '=([0-9a-f-]{36})$');
      if v_link like 'Restaurante.dc.html?loja=%' then
        if v_ref is null or not exists (select 1 from public.stores s where s.id = v_ref::uuid) then
          raise exception 'Essa loja já não existe.';
        end if;
      elsif v_link like 'Produto.dc.html?produto=%' then
        if v_ref is null or not exists (select 1 from public.products p where p.id = v_ref::uuid) then
          raise exception 'Esse produto já não existe.';
        end if;
      else
        raise exception 'Destino inválido.';
      end if;
    end if;
  end if;

  -- Evita enviar duas vezes por um duplo toque.
  if exists (
    select 1 from public.notification_campaigns k
     where k.created_by = (select auth.uid()) and k.title = v_title and k.audience = p_audience
       and k.created_at > now() - interval '1 minute') then
    raise exception 'Esta notificação já foi enviada há instantes.';
  end if;

  select array_agg(t) into v_ids from private.notify_targets(p_audience, p_customer) t;
  v_n := coalesce(cardinality(v_ids), 0);
  if v_n = 0 then
    raise exception 'Não há clientes neste público.';
  end if;

  insert into public.notification_campaigns (title, body, link, audience, customer_id, recipients, created_by)
  values (v_title, v_body, v_link, p_audience, case when p_audience = 'one' then p_customer end, v_n, (select auth.uid()))
  returning id into v_id;

  insert into public.notifications (user_id, title, body, kind, link, campaign_id)
  select u, v_title, v_body, 'promo', v_link, v_id from unnest(v_ids) as u;

  return jsonb_build_object('ok', true, 'campaign_id', v_id, 'recipients', v_n);
end;
$$;
revoke execute on function public.admin_send_notification(text, text, text, text, uuid) from public, anon;
grant execute on function public.admin_send_notification(text, text, text, text, uuid) to authenticated;
