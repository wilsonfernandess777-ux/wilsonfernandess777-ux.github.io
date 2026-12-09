-- MOVA · Gmail com dois métodos ao mesmo tempo (palavra-passe de aplicação e script do Google).
-- O método principal envia primeiro; se falhar (ou a quota do dia acabar), a MOVA tenta o outro, se estiver guardado.
-- Guardar um método já não apaga o outro. «Remover» continua a apagar tudo.

create or replace function public.admin_set_mail(p_user text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user text := lower(trim(coalesce(p_user, '')));
  v_pw   text := lower(regexp_replace(coalesce(p_password, ''), '\s', '', 'g'));
  v_id   uuid;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_user !~ '^[a-z0-9._%+-]+@(gmail|googlemail)\.com$' then
    return jsonb_build_object('ok', false, 'error', 'Escreve o teu Gmail completo (termina em @gmail.com).');
  end if;
  if v_pw <> '' then
    if v_pw !~ '^[a-z]{16}$' then
      return jsonb_build_object('ok', false, 'error', 'A palavra-passe de aplicação tem 16 letras (o Google mostra-as em 4 grupos de 4). Copia-a de novo.');
    end if;
    select s.id into v_id from vault.secrets s where s.name = 'GMAIL_APP_PASSWORD';
    if v_id is null then
      perform vault.create_secret(v_pw, 'GMAIL_APP_PASSWORD', 'Palavra-passe de aplicação do Gmail (e-mails da MOVA)');
    else
      perform vault.update_secret(v_id, v_pw);
    end if;
  elsif not exists (select 1 from vault.secrets s where s.name = 'GMAIL_APP_PASSWORD') then
    return jsonb_build_object('ok', false, 'error', 'Escreve a palavra-passe de aplicação que o Google te deu.');
  end if;
  update public.auto_settings set mail_user = v_user, mail_transport = 'smtp', mail_tested_at = null where id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.admin_set_mail_script(p_user text, p_url text, p_secret text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user text := lower(trim(coalesce(p_user, '')));
  v_url  text := trim(coalesce(p_url, ''));
  v_sec  text := trim(coalesce(p_secret, ''));
  v_id   uuid;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_user !~ '^[a-z0-9._%+-]+@(gmail|googlemail)\.com$' then
    return jsonb_build_object('ok', false, 'error', 'Escreve o teu Gmail completo (termina em @gmail.com).');
  end if;
  if v_url !~ '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]{20,200}/exec$' then
    return jsonb_build_object('ok', false, 'error', 'O endereço tem de ser o da aplicação web do Google (começa por https://script.google.com/macros/s/ e termina em /exec). Copia-o de novo da janela «Implementação».');
  end if;
  if v_sec !~ '^[A-Za-z0-9]{16,64}$' then
    return jsonb_build_object('ok', false, 'error', 'O segredo do código não é válido. Atualiza a página, copia o código de novo e repete a implementação.');
  end if;
  select s.id into v_id from vault.secrets s where s.name = 'GMAIL_SCRIPT_URL';
  if v_id is null then
    perform vault.create_secret(v_url, 'GMAIL_SCRIPT_URL', 'Endereço do script do Google que envia os e-mails da MOVA');
  else
    perform vault.update_secret(v_id, v_url);
  end if;
  select s.id into v_id from vault.secrets s where s.name = 'GMAIL_SCRIPT_SECRET';
  if v_id is null then
    perform vault.create_secret(v_sec, 'GMAIL_SCRIPT_SECRET', 'Segredo que protege o script do Google dos e-mails da MOVA');
  else
    perform vault.update_secret(v_id, v_sec);
  end if;
  update public.auto_settings set mail_user = v_user, mail_transport = 'script', mail_tested_at = null where id;
  return jsonb_build_object('ok', true);
end;
$$;

-- Que métodos estão guardados? (só diz se existem; nunca devolve segredos)
create or replace function public.admin_mail_methods()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'smtp', exists (select 1 from vault.secrets s where s.name = 'GMAIL_APP_PASSWORD'),
    'script', exists (select 1 from vault.secrets s where s.name = 'GMAIL_SCRIPT_URL')
              and exists (select 1 from vault.secrets s where s.name = 'GMAIL_SCRIPT_SECRET')
  );
end;
$$;
revoke all on function public.admin_mail_methods() from public, anon;
grant execute on function public.admin_mail_methods() to authenticated;

-- Escolher o método principal (só entre os que estão guardados).
create or replace function public.admin_set_mail_transport(p_transport text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m jsonb;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_transport not in ('smtp', 'script') then
    return jsonb_build_object('ok', false, 'error', 'Método inválido.');
  end if;
  v_m := public.admin_mail_methods();
  if not coalesce((v_m ->> p_transport)::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'Esse método ainda não está guardado.');
  end if;
  update public.auto_settings set mail_transport = p_transport where id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.admin_set_mail_transport(text) from public, anon;
grant execute on function public.admin_set_mail_transport(text) to authenticated;
