-- Etapa 10e (parte 2): o limite diário de ofertas não se aplica aos donos da loja
-- e o admin pode enviar um aviso de TESTE só para si, antes de o programar.

create or replace function private.marketing_push_allowed(
  p_user uuid, p_id uuid, p_created timestamptz, p_kind text
) returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_kind not in ('news', 'promo')
      or exists (select 1 from public.admins a where a.user_id = p_user)
      or (select count(*) from public.notifications x
           where x.user_id = p_user and x.kind in ('news', 'promo')
             and x.created_at >= (date_trunc('day', now() at time zone 'Africa/Luanda') at time zone 'Africa/Luanda')
             and (x.created_at < p_created or (x.created_at = p_created and x.id <= p_id))
         ) <= coalesce((select a.push_daily_cap from public.auto_settings a where a.id), 3);
$$;

revoke all on function private.marketing_push_allowed(uuid, uuid, timestamptz, text) from public, anon, authenticated;

create or replace function public.admin_preview_notification(
  p_title text, p_body text, p_link text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  t text := btrim(coalesce(p_title, ''));
  b text := btrim(coalesce(p_body, ''));
  l text := nullif(btrim(coalesce(p_link, '')), '');
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if t = '' or b = '' then
    return jsonb_build_object('ok', false, 'error', 'Escreve o título e a mensagem para ver o teste.');
  end if;
  begin
    insert into public.notifications (user_id, title, body, link)
    values (auth.uid(), left('Teste · ' || t, 120), left(b, 300), l);
  exception when check_violation then
    return jsonb_build_object('ok', false, 'error', 'O destino escolhido para o aviso não é válido.');
  end;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_preview_notification(text, text, text) from public, anon;
grant execute on function public.admin_preview_notification(text, text, text) to authenticated;
