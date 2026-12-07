-- O modo (teste ou real) é detetado pelo início da chave da Kambatime: gpo_live_… = real, gpo_test_… = teste.
-- Se a chave tiver outro formato, vale o que o administrador escolheu.
create or replace function public.admin_set_gateway(p_key text, p_mode text, p_secret text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key  text := btrim(coalesce(p_key, ''));
  v_sec  text := btrim(coalesce(p_secret, ''));
  v_mode text := p_mode;
  v_id   uuid;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_mode not in ('test', 'live') then
    return jsonb_build_object('ok', false, 'error', 'Escolhe o modo: teste ou real.');
  end if;
  if v_key <> '' then
    if char_length(v_key) < 16 or char_length(v_key) > 300 or v_key ~ '[[:space:]]' then
      return jsonb_build_object('ok', false, 'error', 'A chave parece incompleta. Copia-a inteira do painel da Kambatime, sem espaços.');
    end if;
    if v_key like 'gpo\_live\_%' then v_mode := 'live';
    elsif v_key like 'gpo\_test\_%' then v_mode := 'test';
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
  update public.gateway_settings set mode = v_mode, key_saved_at = now(), tested_at = null, last_error = null, updated_at = now() where id;
  update public.payment_methods set is_active = false where kind in ('gateway_mcx', 'gateway_reference') and is_active;
  return jsonb_build_object('ok', true, 'mode', v_mode);
end;
$$;
revoke all on function public.admin_set_gateway(text, text, text) from public, anon;
grant execute on function public.admin_set_gateway(text, text, text) to authenticated;
