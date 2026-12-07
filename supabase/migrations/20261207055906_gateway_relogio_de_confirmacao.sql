-- Etapa 11 (parte 3): rede de segurança dos pagamentos automáticos.
-- De minuto a minuto, se houver pagamentos Kambatime por pagar, chama a função gateway-sync, que pergunta à Kambatime
-- (GET /v1/payments/{id}) e aprova os que já foram pagos. Assim a aprovação não depende do aviso (webhook) nem de a página estar aberta.

create or replace function private.gateway_sync_tick() returns void
language plpgsql security definer set search_path = ''
as $$
declare
  tk text;
begin
  if not exists (
    select 1 from public.payments p
     where p.provider = 'kambatime' and p.status <> 'confirmed' and p.provider_ref is not null
       and p.provider_status not in ('failed', 'expired', 'cancelled', 'paid')
       and p.created_at > now() - interval '7 days'
  ) then
    return;
  end if;
  select decrypted_secret into tk from vault.decrypted_secrets where name = 'KAMBATIME_WEBHOOK_TOKEN';
  if tk is null or length(tk) < 16 then
    return;
  end if;
  perform net.http_post(
    url := 'https://klshoatsvvjaytiagved.supabase.co/functions/v1/gateway-sync?k=' || tk,
    body := '{}'::jsonb,
    headers := '{"Content-Type":"application/json"}'::jsonb,
    timeout_milliseconds := 20000
  );
exception when others then
  null; -- o relógio nunca deve falhar nem bloquear nada
end;
$$;

revoke all on function private.gateway_sync_tick() from public, anon, authenticated;

select cron.schedule('mova-gateway-sync', '* * * * *', 'select private.gateway_sync_tick()');
