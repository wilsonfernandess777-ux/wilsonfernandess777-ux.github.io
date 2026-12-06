-- MOVA · Limite diário de avisos de oferta no telemóvel de cada cliente (Etapa 10e)
-- Os avisos de «novidades» e «ofertas» (kind news/promo) que saem sozinhos (loja nova, produto novo, festa, avisos programados, cupões)
-- só tocam no telemóvel até ao limite por dia (hora de Luanda). Passado o limite, o aviso continua na app (no sino/Notificações), mas o telemóvel não toca.
-- Avisos de encomenda e pagamento nunca são limitados. Campanhas que o administrador envia à mão também não são bloqueadas (mas contam para o limite).

alter table public.auto_settings add column push_daily_cap smallint not null default 3 check (push_daily_cap between 1 and 20);

create or replace function private.marketing_push_allowed(p_user uuid, p_id uuid, p_created timestamptz, p_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_kind not in ('news', 'promo')
      or (select count(*) from public.notifications x
           where x.user_id = p_user and x.kind in ('news', 'promo')
             and x.created_at >= (date_trunc('day', now() at time zone 'Africa/Luanda') at time zone 'Africa/Luanda')
             and (x.created_at < p_created or (x.created_at = p_created and x.id <= p_id))
         ) <= coalesce((select a.push_daily_cap from public.auto_settings a where a.id), 3);
$$;
revoke all on function private.marketing_push_allowed(uuid, uuid, timestamptz, text) from public, anon, authenticated;

create or replace function private.notifications_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
  v_ids    uuid[];
  v_i      integer;
begin
  select array_agg(n.id) into v_ids
    from new_rows n
   where n.campaign_id is null
     and exists (select 1 from public.push_subscriptions s where s.user_id = n.user_id)
     and private.marketing_push_allowed(n.user_id, n.id, n.created_at, n.kind);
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
  return null;
end;
$$;
