-- MOVA · Etapa 10c · Mais avisos automáticos
--   · Administrador: pagamento recebido (o que ele aprovou), novo cliente, nova avaliação.
--   · Clientes: nova loja, novo produto (agrupados, com espera para o admin acabar de editar) e festa do site (Natal, Dia da Mulher…).
--   · Avisos programados pelo admin: texto, hora, dias da semana e público (todos, novos, inativos, melhores ou um cliente).
--   · Interruptores («auto_settings») para ligar/desligar cada grupo; tudo corre de minuto a minuto (pg_cron, migração seguinte).
-- Regras: nenhum aviso automático bloqueia a operação que o originou (os gatilhos engolem erros); os clientes não recebem
-- avisos de novidades nem de festa entre as 21h e as 7h (hora de Luanda); o que já existe hoje não é anunciado (sem rajada).

-- 1) Tipos de aviso novos (ícone e destino no painel do administrador)
create or replace function private.notification_kind(p_title text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_title like 'Nova encomenda%'                        then 'new_order'
    when p_title like 'Comprovativo recebido%'                 then 'proof'
    when p_title like 'Comprovativo enviado%'                  then 'proof'
    when p_title like 'Pagamento recebido%'                    then 'payment_in'
    when p_title like 'Novo cliente%'                          then 'new_customer'
    when p_title like 'Nova avaliação%'                        then 'review'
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

-- 2) Interruptores dos avisos automáticos (uma só linha; só o administrador lê e altera)
create table public.auto_settings (
  id                  boolean primary key default true check (id),
  news_enabled        boolean not null default true,   -- clientes: nova loja / novo produto
  season_enabled      boolean not null default true,   -- clientes: mudança de festa do site
  admin_extra_enabled boolean not null default true,   -- administrador: novo cliente / nova avaliação
  last_season_key     text,                            -- festa já anunciada (não repete)
  last_season_at      timestamptz,
  last_run_at         timestamptz,                     -- última vez que o relógio automático correu
  last_error          text,
  updated_at          timestamptz not null default now()
);
insert into public.auto_settings (id) values (true);
comment on table public.auto_settings is
  'Interruptores dos avisos automáticos (novidades, festa, novo cliente/avaliação) e estado do relógio automático. Só o administrador.';
alter table public.auto_settings enable row level security;
create policy auto_settings_admin_select on public.auto_settings
  for select to authenticated using ((select public.is_admin()));
create policy auto_settings_admin_update on public.auto_settings
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
revoke all on public.auto_settings from anon;

-- 3) Avisos programados (o administrador escreve o texto e escolhe a hora, os dias e o público)
create table public.scheduled_notifications (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(name) between 1 and 60),
  title           text not null check (char_length(title) between 1 and 80),
  body            text not null check (char_length(body) between 1 and 300),
  link            text check (
                    link is null
                    or link in ('Main.dc.html', 'Pedidos.dc.html', 'favoritos.html', 'Carrinho.dc.html')
                    or link ~ '^(Restaurante\.dc\.html\?loja|Produto\.dc\.html\?produto)=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  audience        text not null default 'all' check (audience in ('all', 'new', 'inactive', 'top', 'one')),
  customer_id     uuid references public.customers (id) on delete cascade,
  send_time       time not null,                                   -- hora de Luanda
  days            smallint[] not null default '{1,2,3,4,5,6,7}'    -- 1 = segunda … 7 = domingo
                    check (cardinality(days) between 1 and 7 and days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  is_active       boolean not null default true,
  last_run_on     date,
  last_run_at     timestamptz,
  last_recipients integer,
  last_error      text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (audience <> 'one' or customer_id is not null)
);
comment on table public.scheduled_notifications is
  'Avisos que o administrador programa (ex.: 12h almoço). O relógio automático envia-os à hora, nos dias escolhidos, uma vez por dia.';
create trigger scheduled_notifications_set_updated_at before update on public.scheduled_notifications
  for each row execute function public.set_updated_at();
alter table public.scheduled_notifications enable row level security;
create policy scheduled_notifications_admin_all on public.scheduled_notifications
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));
revoke all on public.scheduled_notifications from anon;

-- 4) Lojas e produtos: marca de «já anunciado». O que existe hoje fica como já anunciado.
alter table public.stores   add column announced_at timestamptz default now();
alter table public.stores   alter column announced_at drop default;
alter table public.products add column announced_at timestamptz default now();
alter table public.products alter column announced_at drop default;
create index stores_unannounced_idx   on public.stores   (updated_at) where announced_at is null;
create index products_unannounced_idx on public.products (updated_at) where announced_at is null;

-- 5) Utilitários
create or replace function private.quiet_hours()
returns boolean
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Africa/Luanda')::time < time '07:00'
      or (now() at time zone 'Africa/Luanda')::time >= time '21:00';
$$;

create or replace function private.season_hello(p_season text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_season
    when 'natal'         then 'Feliz Natal! Boas festas da MOVA.'
    when 'ano-novo'      then 'Feliz Ano Novo! Tudo de bom da MOVA.'
    when 'aniversario'   then 'A MOVA faz anos! Obrigado por estares connosco.'
    when 'pascoa'        then 'Feliz Páscoa! Da equipa MOVA.'
    when 'namorados'     then 'Feliz Dia dos Namorados! Com carinho, MOVA.'
    when 'mulher'        then 'Feliz Dia da Mulher! A MOVA celebra-te.'
    when 'mae'           then 'Feliz Dia da Mãe! A MOVA celebra-te.'
    when 'crianca'       then 'Feliz Dia da Criança! Parabéns, pequenos!'
    when 'independencia' then 'Viva Angola! Feliz Dia da Independência.'
    when 'carnaval'      then 'Bom Carnaval! Com alegria, MOVA.'
    when 'black-friday'  then 'É Black Friday na MOVA!'
    else null
  end;
$$;

-- 6) Administrador: pagamento recebido (o que aprovou), novo cliente, nova avaliação
create or replace function private.payments_admin_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select coalesce(p.checkout_id, p.id)                       as grp,
           sum(p.amount)                                       as total,
           string_agg(distinct o.code, ', ')                   as codes,
           (array_agg(p.order_id order by o.code))[1]          as first_order,
           count(distinct p.order_id)                          as n,
           max(p.method)                                       as method
      from new_rows p
      join old_rows q on q.id = p.id
      join public.orders o on o.id = p.order_id
     where p.status = 'confirmed' and q.status is distinct from 'confirmed'
     group by coalesce(p.checkout_id, p.id)
  loop
    perform private.notify_admins(
      'Pagamento recebido · ' || private.kz(r.total),
      'Aprovado: encomenda' || case when r.n > 1 then 's ' else ' ' end || r.codes
        || coalesce(' · ' || nullif(r.method, ''), '') || '.',
      r.first_order);
  end loop;
  return null;
exception when others then
  return null;
end;
$$;
revoke all on function private.payments_admin_notice() from public, anon, authenticated;
create trigger payments_admin_notice after update on public.payments
  referencing old table as old_rows new table as new_rows
  for each statement execute function private.payments_admin_notice();

create or replace function private.customers_admin_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.admins a where a.user_id = new.id) then
    return null;
  end if;
  if (select s.admin_extra_enabled from public.auto_settings s where s.id) then
    perform private.notify_admins(
      'Novo cliente · ' || coalesce(nullif(trim(new.full_name), ''), 'sem nome'),
      coalesce(nullif(trim(new.phone), ''), 'Sem telemóvel') || ' criou conta na MOVA.',
      null);
  end if;
  return null;
exception when others then
  return null;
end;
$$;
revoke all on function private.customers_admin_notice() from public, anon, authenticated;
create trigger customers_admin_notice after insert on public.customers
  for each row execute function private.customers_admin_notice();

create or replace function private.reviews_admin_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store text;
begin
  if (select s.admin_extra_enabled from public.auto_settings s where s.id) then
    select st.name into v_store from public.stores st where st.id = new.store_id;
    perform private.notify_admins(
      'Nova avaliação · ' || coalesce(v_store, 'loja'),
      coalesce(new.store_stars::text, '–') || ' de 5 estrelas'
        || coalesce(' · “' || left(nullif(trim(new.comment), ''), 120) || '”', ''),
      new.order_id);
  end if;
  return null;
exception when others then
  return null;
end;
$$;
revoke all on function private.reviews_admin_notice() from public, anon, authenticated;
create trigger reviews_admin_notice after insert on public.reviews
  for each row execute function private.reviews_admin_notice();

-- 7) Clientes: nova loja e novo produto (espera 10 minutos depois da última edição; agrupa; nunca de noite)
create or replace function private.flush_news()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enabled  boolean;
  v_last     timestamptz;
  v_items    jsonb := '[]'::jsonb;
  v_stores   integer := 0;
  v_products integer := 0;
  s          record;
  g          record;
  it         jsonb;
  v_sent     integer := 0;
begin
  select a.news_enabled into v_enabled from public.auto_settings a where a.id;

  select max(greatest(c.created_at, c.updated_at)) into v_last from (
    select st.created_at, st.updated_at
      from public.stores st
     where st.announced_at is null and st.is_active
       and exists (select 1 from public.products p where p.store_id = st.id and p.is_available)
    union all
    select p.created_at, p.updated_at
      from public.products p
      join public.stores st on st.id = p.store_id
     where p.announced_at is null and p.is_available and st.is_active and st.announced_at is not null
  ) c;

  if v_last is null or v_last > now() - interval '10 minutes' then
    return 0;
  end if;
  if v_enabled and private.quiet_hours() then
    return 0;
  end if;

  -- lojas novas (com pelo menos um produto disponível): marcam-se com os produtos que já têm
  for s in
    with ann as (
      update public.stores st
         set announced_at = now()
       where st.announced_at is null and st.is_active
         and exists (select 1 from public.products p where p.store_id = st.id and p.is_available)
      returning st.id, st.name
    )
    select * from ann order by name
  loop
    update public.products p set announced_at = now()
     where p.store_id = s.id and p.announced_at is null and p.is_available;
    v_stores := v_stores + 1;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      't', 'Nova loja na MOVA: ' || left(s.name, 50),
      'b', 'Já pode ver o menu de ' || s.name || ' e pedir.',
      'l', 'Restaurante.dc.html?loja=' || s.id));
  end loop;

  -- produtos novos de lojas já anunciadas (um aviso por loja)
  for g in
    with ann as (
      update public.products p
         set announced_at = now()
        from public.stores st
       where st.id = p.store_id and p.announced_at is null and p.is_available
         and st.is_active and st.announced_at is not null
      returning p.id, p.name, p.price, p.store_id, st.name as store_name
    )
    select a.store_id, a.store_name, count(*) as n,
           (array_agg(a.name order by a.name))[1:3] as names,
           (array_agg(a.id order by a.name))[1]     as first_id,
           (array_agg(a.price order by a.name))[1]  as first_price
      from ann a
     group by a.store_id, a.store_name
     order by a.store_name
  loop
    v_products := v_products + g.n;
    if g.n = 1 then
      v_items := v_items || jsonb_build_array(jsonb_build_object(
        't', 'Novo produto: ' || left(g.names[1], 50),
        'b', private.kz(g.first_price) || ' em ' || g.store_name || '.',
        'l', 'Produto.dc.html?produto=' || g.first_id));
    else
      v_items := v_items || jsonb_build_array(jsonb_build_object(
        't', 'Novidades em ' || left(g.store_name, 50),
        'b', g.n || ' produtos novos: ' || array_to_string(g.names, ', ') || case when g.n > 3 then ' e mais.' else '.' end,
        'l', 'Restaurante.dc.html?loja=' || g.store_id));
    end if;
  end loop;

  if not v_enabled or jsonb_array_length(v_items) = 0 then
    return 0;
  end if;

  -- muitas novidades de uma vez: um só aviso (sem encher o telemóvel)
  if jsonb_array_length(v_items) > 3 then
    v_items := jsonb_build_array(jsonb_build_object(
      't', 'Novidades na MOVA',
      'b', trim(both ' ' from
            case when v_stores > 0 then v_stores || case when v_stores = 1 then ' loja nova' else ' lojas novas' end else '' end
            || case when v_stores > 0 and v_products > 0 then ' e ' else '' end
            || case when v_products > 0 then v_products || case when v_products = 1 then ' produto novo' else ' produtos novos' end else '' end)
          || '. Venha ver!',
      'l', 'Main.dc.html'));
  end if;

  for it in select * from jsonb_array_elements(v_items) loop
    insert into public.notifications (user_id, title, body, link, kind)
    select t, it->>'t', it->>'b', it->>'l', 'news'
      from private.notify_targets('all') t;
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end;
$$;
revoke all on function private.flush_news() from public, anon, authenticated;

-- 8) Clientes: aviso quando o administrador muda a festa do site (uma vez por festa)
create or replace function private.flush_season()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  t         record;
  a         record;
  v_key     text;
  v_today   date := (now() at time zone 'Africa/Luanda')::date;
  v_title   text;
begin
  select * into a from public.auto_settings where id;
  select * into t from public.site_theme where id;
  if t.season = 'none' then
    -- passou-se um tempo sem festa: a próxima (mesmo a do ano seguinte) volta a ser anunciada
    update public.auto_settings
       set last_season_key = null
     where id and last_season_key is not null and last_season_at < now() - interval '3 days';
    return false;
  end if;
  if (t.starts_on is not null and v_today < t.starts_on) or (t.ends_on is not null and v_today > t.ends_on) then
    return false;   -- fora das datas: o site continua normal, ainda não é altura de avisar
  end if;
  v_key := t.season || ':' || coalesce(t.starts_on::text, '');
  if v_key = coalesce(a.last_season_key, '') then
    return false;
  end if;
  if a.season_enabled and private.quiet_hours() then
    return false;
  end if;

  update public.auto_settings set last_season_key = v_key, last_season_at = now() where id;
  if not a.season_enabled then
    return false;
  end if;

  v_title := left(coalesce(nullif(trim(t.greeting), ''), private.season_hello(t.season), 'Novidades na MOVA'), 80);
  insert into public.notifications (user_id, title, body, link, kind)
  select x, v_title, 'Abra a MOVA e veja as novidades.', 'Main.dc.html', 'news'
    from private.notify_targets('all') x;
  return true;
end;
$$;
revoke all on function private.flush_season() from public, anon, authenticated;

-- 9) Avisos programados: envia à hora (janela de 2 horas, uma vez por dia, hora de Luanda)
create or replace function private.run_schedules()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now   timestamp := now() at time zone 'Africa/Luanda';
  v_today date      := (now() at time zone 'Africa/Luanda')::date;
  v_dow   integer   := extract(isodow from (now() at time zone 'Africa/Luanda'))::integer;
  r       record;
  n       integer;
  v_id    uuid;
  v_err   text;
  v_runs  integer := 0;
begin
  for r in
    with due as (
      update public.scheduled_notifications s
         set last_run_on = v_today, last_run_at = now()
       where s.is_active
         and s.last_run_on is distinct from v_today
         and v_dow = any (s.days)
         and v_now >= (v_today + s.send_time)
         and v_now <  (v_today + s.send_time) + interval '2 hours'
      returning s.*
    )
    select * from due
  loop
    v_err := null;
    n := 0;
    if r.link like 'Restaurante.dc.html?loja=%' then
      v_id := substring(r.link from '=([0-9a-f-]{36})$')::uuid;
      if not exists (select 1 from public.stores st where st.id = v_id and st.is_active) then
        v_err := 'A loja da ligação já não existe ou está inativa.';
      end if;
    elsif r.link like 'Produto.dc.html?produto=%' then
      v_id := substring(r.link from '=([0-9a-f-]{36})$')::uuid;
      if not exists (select 1 from public.products p join public.stores st on st.id = p.store_id
                      where p.id = v_id and p.is_available and st.is_active) then
        v_err := 'O produto da ligação já não existe ou não está disponível.';
      end if;
    end if;

    if v_err is null then
      insert into public.notifications (user_id, title, body, link, kind)
      select t, r.title, r.body, r.link, 'promo'
        from private.notify_targets(r.audience, r.customer_id) t;
      get diagnostics n = row_count;
    end if;
    update public.scheduled_notifications
       set last_recipients = n, last_error = v_err
     where id = r.id;
    v_runs := v_runs + 1;
  end loop;
  return v_runs;
end;
$$;
revoke all on function private.run_schedules() from public, anon, authenticated;

-- 10) O relógio: corre as três tarefas; um erro numa não pára as outras
create or replace function private.run_automatic()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_err text := '';
begin
  begin perform private.flush_news();
  exception when others then v_err := v_err || 'novidades: ' || sqlerrm || '. '; end;
  begin perform private.flush_season();
  exception when others then v_err := v_err || 'festa: ' || sqlerrm || '. '; end;
  begin perform private.run_schedules();
  exception when others then v_err := v_err || 'programados: ' || sqlerrm || '. '; end;

  update public.auto_settings
     set last_run_at = now(), last_error = nullif(v_err, '')
   where id and (last_error is distinct from nullif(v_err, '') or last_run_at is null or last_run_at < now() - interval '5 minutes');
end;
$$;
revoke all on function private.run_automatic() from public, anon, authenticated;
