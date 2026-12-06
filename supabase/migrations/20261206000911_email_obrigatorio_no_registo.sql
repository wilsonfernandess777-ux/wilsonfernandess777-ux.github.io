-- MOVA · Confirmar o e-mail ao criar conta (Etapa 10e)
-- Regra: quando o administrador liga o Gmail E o teste de envio correu bem E o interruptor «Pedir confirmação do e-mail a quem cria conta»
-- está ligado, as contas NOVAS (criadas a partir de 6 Dez 2026) têm de confirmar o e-mail com um código antes de entrar na app e antes de comprar.
-- As contas antigas não são obrigadas. O interruptor existe para o administrador desligar tudo se o Gmail falhar um dia (ninguém fica sem poder comprar).

alter table public.auto_settings add column email_confirm_signup boolean not null default true;

-- O Gmail está pronto e o administrador quer pedir confirmação?
create or replace function private.email_gate_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select a.email_confirm_signup and a.mail_user is not null and a.mail_tested_at is not null
                     from public.auto_settings a where a.id), false)
     and exists (select 1 from vault.secrets s where s.name = 'GMAIL_APP_PASSWORD');
$$;
revoke all on function private.email_gate_on() from public, anon, authenticated;

-- Esta conta tem de confirmar o e-mail agora?
create or replace function private.email_required_for(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.email_gate_on()
     and exists (select 1 from public.customers c
                  where c.id = p_uid and c.email_verified_at is null
                    and c.created_at >= timestamptz '2026-12-06 00:00:00+01');
$$;
revoke all on function private.email_required_for(uuid) from public, anon, authenticated;

-- A página de criar conta pergunta (sem sessão) se deve pedir o e-mail. Só devolve sim/não.
create or replace function public.email_confirmation_required()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select private.email_gate_on() $$;
revoke all on function public.email_confirmation_required() from public;
grant execute on function public.email_confirmation_required() to anon, authenticated;

-- Depois de entrar: esta conta ainda tem de confirmar o e-mail?
create or replace function public.my_email_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  c   public.customers;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into c from public.customers x where x.id = uid;
  return jsonb_build_object(
    'required', private.email_required_for(uid),
    'verified', c.email_verified_at is not null,
    'email', c.email);
end;
$$;
revoke all on function public.my_email_status() from public, anon;
grant execute on function public.my_email_status() to authenticated;

-- O servidor não deixa criar encomendas a quem ainda tem de confirmar o e-mail (mesmo que alguém salte o ecrã).
create or replace function private.orders_need_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and private.email_required_for(auth.uid()) then
    raise exception 'Confirma o teu e-mail para poderes comprar: abre o Perfil e toca em «E-mail».' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.orders_need_email() from public, anon, authenticated;
create trigger orders_need_email before insert on public.orders
  for each row execute function private.orders_need_email();
