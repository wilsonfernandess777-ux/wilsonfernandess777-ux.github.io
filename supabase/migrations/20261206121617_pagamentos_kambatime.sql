-- Etapa 11: pagamentos automáticos pela Kambatime (GPO · Gateway de Pagamentos).
--   · Dois métodos novos: «Multicaixa Express (automático)» (pedido de pagamento no telemóvel do cliente, /v1/mcx)
--     e «Pagamento por Referência (automático)» (entidade + referência, /v1/references). Nascem DESATIVADOS.
--   · A chave da API vive no Vault (KAMBATIME_API_KEY), nunca no site nem no código. O painel guarda-a por função.
--   · Só se podem ativar depois de a chave ser guardada e testada (gatilho). Os métodos antigos (comprovativo à mão)
--     ficam como estão e o administrador ativa ou desativa qualquer um, sem apagar.
--   · O pagamento é aprovado sozinho quando a Kambatime avisa (função gateway-webhook → public.gateway_settle).

-- 1) Tipos de método
alter table public.payment_methods drop constraint payment_methods_kind_check;
alter table public.payment_methods add constraint payment_methods_kind_check
  check (kind = any (array['transfer', 'mobile', 'reference', 'cash', 'gateway_mcx', 'gateway_reference']));
alter table public.payment_methods drop constraint payment_methods_active_needs_details;
alter table public.payment_methods add constraint payment_methods_active_needs_details
  check ((not is_active) or kind in ('cash', 'gateway_mcx', 'gateway_reference') or coalesce(btrim(account_details), '') <> '');

-- 2) Estado da ligação (uma só linha) e registo dos avisos recebidos
create table public.gateway_settings (
  id           boolean primary key default true check (id),
  provider     text not null default 'kambatime',
  mode         text not null default 'test' check (mode in ('test', 'live')),
  key_saved_at timestamptz,
  tested_at    timestamptz,
  last_error   text,
  updated_at   timestamptz not null default now()
);
insert into public.gateway_settings (id) values (true);
alter table public.gateway_settings enable row level security;
create policy gateway_settings_admin_select on public.gateway_settings for select to authenticated using ((select public.is_admin()));
revoke all on public.gateway_settings from anon;
revoke insert, update, delete, truncate on public.gateway_settings from authenticated;

create table public.gateway_events (
  id           bigint generated always as identity primary key,
  received_at  timestamptz not null default now(),
  ok           boolean not null default false,
  provider_ref text,
  status       text,
  note         text,
  raw          text
);
create index gateway_events_received_idx on public.gateway_events (received_at desc);
alter table public.gateway_events enable row level security;
create policy gateway_events_admin_select on public.gateway_events for select to authenticated using ((select public.is_admin()));
revoke all on public.gateway_events from anon;
revoke insert, update, delete, truncate on public.gateway_events from authenticated;

-- 3) Dados do pagamento online em cada pagamento
alter table public.payments
  add column provider        text check (provider is null or provider = 'kambatime'),
  add column provider_kind   text check (provider_kind is null or provider_kind in ('mcx', 'reference')),
  add column provider_ref    text,
  add column provider_status text,
  add column gw_entity       text,
  add column gw_reference    text,
  add column gw_due_at       timestamptz,
  add column gw_phone        text,
  add column gw_attempts     smallint not null default 0,
  add column gw_started_at   timestamptz;
create index payments_provider_ref_idx on public.payments (provider_ref) where provider_ref is not null;

-- Pagamentos novos de um método automático ficam marcados desde o início.
create or replace function private.payments_set_provider()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text;
begin
  select m.kind into k from public.payment_methods m where m.id = new.payment_method_id;
  if k in ('gateway_mcx', 'gateway_reference') then
    new.provider := 'kambatime';
    new.provider_kind := substr(k, 9);
  end if;
  return new;
end;
$$;
revoke all on function private.payments_set_provider() from public, anon, authenticated;
create trigger payments_set_provider before insert on public.payments
  for each row execute function private.payments_set_provider();

-- 4) Só se ativa um método automático com a chave guardada e testada
create or replace function private.gateway_ready()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.gateway_settings g where g.id and g.tested_at is not null)
     and exists (select 1 from vault.secrets s where s.name = 'KAMBATIME_API_KEY')
     and exists (select 1 from vault.secrets s where s.name = 'KAMBATIME_WEBHOOK_TOKEN');
$$;
revoke all on function private.gateway_ready() from public, anon, authenticated;

create or replace function private.payment_methods_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind in ('gateway_mcx', 'gateway_reference') and new.is_active and not private.gateway_ready() then
    raise exception 'Guarda e testa a chave da Kambatime (Pagamentos online) antes de ativar este método.' using errcode = 'P0001';
  end if;
  new.requires_proof := new.kind not in ('cash', 'gateway_mcx', 'gateway_reference');
  return new;
end;
$$;
revoke all on function private.payment_methods_guard() from public, anon, authenticated;
create trigger payment_methods_guard before insert or update on public.payment_methods
  for each row execute function private.payment_methods_guard();

-- 5) Os dois métodos novos (desativados até a chave estar testada)
insert into public.payment_methods (code, name, kind, instructions, requires_proof, is_active, sort_order, logo_url)
values
  ('kambatime-express', 'Multicaixa Express (automático)', 'gateway_mcx',
   'Recebes um pedido de pagamento no telemóvel. Confirma com o teu PIN do Multicaixa Express: o pagamento é aprovado sozinho, sem comprovativo.',
   false, false, 0, '/art/pay-express.webp'),
  ('kambatime-referencia', 'Pagamento por Referência (automático)', 'gateway_reference',
   'Geramos a entidade e a referência na hora. Paga no Multicaixa (ATM ou Express): o pagamento é aprovado sozinho, sem comprovativo.',
   false, false, 0, '/art/pay-multicaixa.webp')
on conflict (code) do nothing;

-- 6) Vault: as funções do servidor podem ler estes segredos (e mais nada)
create or replace function public.get_vault_secret(p_name text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret
  from vault.decrypted_secrets
  where name = p_name
    and p_name in ('VAPID_PRIVATE_KEY', 'PUSH_TRIGGER_SECRET', 'GMAIL_APP_PASSWORD',
                   'KAMBATIME_API_KEY', 'KAMBATIME_WEBHOOK_TOKEN', 'KAMBATIME_WEBHOOK_SECRET')
  limit 1
$$;

-- 7) Painel: guardar, ver e remover a ligação (só administrador)
create or replace function public.admin_set_gateway(p_key text, p_mode text, p_secret text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key  text := btrim(coalesce(p_key, ''));
  v_sec  text := btrim(coalesce(p_secret, ''));
  v_id   uuid;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_mode not in ('test', 'live') then
    return jsonb_build_object('ok', false, 'error', 'Escolhe o modo: teste ou real.');
  end if;
  if v_key <> '' then
    if char_length(v_key) < 16 or char_length(v_key) > 300 or v_key ~ '[[:space:]]' then
      return jsonb_build_object('ok', false, 'error', 'A chave parece incompleta. Copia-a inteira do painel da Kambatime, sem espaços.');
    end if;
    select s.id into v_id from vault.secrets s where s.name = 'KAMBATIME_API_KEY';
    if v_id is null then
      perform vault.create_secret(v_key, 'KAMBATIME_API_KEY', 'Chave da API da Kambatime (pagamentos automáticos da MOVA)');
    else
      perform vault.update_secret(v_id, v_key);
    end if;
  elsif not exists (select 1 from vault.secrets s where s.name = 'KAMBATIME_API_KEY') then
    return jsonb_build_object('ok', false, 'error', 'Cola a chave da API que a Kambatime te deu.');
  end if;
  if v_sec <> '' then
    select s.id into v_id from vault.secrets s where s.name = 'KAMBATIME_WEBHOOK_SECRET';
    if v_id is null then
      perform vault.create_secret(v_sec, 'KAMBATIME_WEBHOOK_SECRET', 'Segredo dos avisos (webhook) da Kambatime');
    else
      perform vault.update_secret(v_id, v_sec);
    end if;
  end if;
  if not exists (select 1 from vault.secrets s where s.name = 'KAMBATIME_WEBHOOK_TOKEN') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'KAMBATIME_WEBHOOK_TOKEN', 'Código no endereço dos avisos da Kambatime');
  end if;
  update public.gateway_settings set mode = p_mode, key_saved_at = now(), tested_at = null, last_error = null, updated_at = now() where id;
  -- uma chave nova tem de ser testada outra vez: os métodos automáticos desligam-se
  update public.payment_methods set is_active = false where kind in ('gateway_mcx', 'gateway_reference') and is_active;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.admin_set_gateway(text, text, text) from public, anon;
grant execute on function public.admin_set_gateway(text, text, text) to authenticated;

create or replace function public.admin_gateway_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  g public.gateway_settings;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into g from public.gateway_settings where id;
  return jsonb_build_object(
    'key_saved', exists (select 1 from vault.secrets s where s.name = 'KAMBATIME_API_KEY'),
    'has_secret', exists (select 1 from vault.secrets s where s.name = 'KAMBATIME_WEBHOOK_SECRET'),
    'mode', g.mode,
    'key_saved_at', g.key_saved_at,
    'tested_at', g.tested_at,
    'last_error', g.last_error,
    'webhook_token', (select decrypted_secret from vault.decrypted_secrets where name = 'KAMBATIME_WEBHOOK_TOKEN' limit 1));
end;
$$;
revoke all on function public.admin_gateway_status() from public, anon;
grant execute on function public.admin_gateway_status() to authenticated;

create or replace function public.admin_clear_gateway()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from vault.secrets where name in ('KAMBATIME_API_KEY', 'KAMBATIME_WEBHOOK_SECRET');
  update public.gateway_settings set key_saved_at = null, tested_at = null, last_error = null, updated_at = now() where id;
  update public.payment_methods set is_active = false where kind in ('gateway_mcx', 'gateway_reference') and is_active;
end;
$$;
revoke all on function public.admin_clear_gateway() from public, anon;
grant execute on function public.admin_clear_gateway() to authenticated;

-- 8) Aprovar (ou marcar como não concluído) os pagamentos de uma cobrança. Só a função do servidor (service_role) chama.
create or replace function public.gateway_settle(p_ref text, p_status text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n       integer := 0;
  v_total numeric;
  v_codes text;
  v_cust  uuid;
  v_first uuid;
begin
  if coalesce(p_ref, '') = '' or p_status not in ('paid', 'failed', 'expired', 'cancelled') then
    return 0;
  end if;

  if p_status = 'paid' then
    with u as (
      update public.payments p
         set status = 'confirmed', confirmed_at = now(), confirmed_by = null, review_note = null, provider_status = 'paid'
       where p.provider_ref = p_ref and p.status <> 'confirmed'
      returning p.order_id, p.amount
    )
    select count(*), coalesce(sum(u.amount), 0), string_agg(o.code, ', ' order by o.code),
           (array_agg(o.customer_id))[1], (array_agg(o.id order by o.code))[1]
      into n, v_total, v_codes, v_cust, v_first
      from u join public.orders o on o.id = u.order_id;
    if n > 0 then
      insert into public.notifications (user_id, title, body, order_id, link)
      values (v_cust, 'Pagamento confirmado',
              'Encomenda(s) ' || v_codes || ' · já estamos a tratar do seu pedido', v_first, 'Pedidos.dc.html');
    end if;
    return n;
  end if;

  with u as (
    update public.payments p
       set provider_status = p_status
     where p.provider_ref = p_ref and p.status <> 'confirmed' and p.provider_status is distinct from p_status
    returning p.order_id
  )
  select count(*), string_agg(o.code, ', ' order by o.code), (array_agg(o.customer_id))[1], (array_agg(o.id order by o.code))[1]
    into n, v_codes, v_cust, v_first
    from u join public.orders o on o.id = u.order_id;
  if n > 0 then
    insert into public.notifications (user_id, title, body, order_id, link)
    values (v_cust, 'Pagamento não concluído',
            'Encomenda(s) ' || v_codes || ' · ' ||
            case p_status when 'expired' then 'o tempo para pagar terminou' when 'cancelled' then 'o pagamento foi cancelado' else 'o pagamento falhou' end ||
            '. Abre o pedido e tenta pagar de novo.', v_first, 'Pedidos.dc.html');
  end if;
  return n;
end;
$$;
revoke all on function public.gateway_settle(text, text) from public, anon, authenticated;
grant execute on function public.gateway_settle(text, text) to service_role;
