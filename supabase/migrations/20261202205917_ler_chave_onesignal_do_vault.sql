-- A função notify-push lê a chave do OneSignal dos segredos da função; se não existir lá, lê do Vault.
-- Só o service_role (a própria Edge Function) pode chamar, e só para estes dois nomes.
create or replace function public.get_vault_secret(p_name text)
returns text
language sql
security definer
set search_path = ''
stable
as $$
  select decrypted_secret
  from vault.decrypted_secrets
  where name = p_name
    and p_name in ('ONESIGNAL_REST_API_KEY', 'ONESIGNAL_APP_ID')
  limit 1
$$;

revoke all on function public.get_vault_secret(text) from public, anon, authenticated;
grant execute on function public.get_vault_secret(text) to service_role;
