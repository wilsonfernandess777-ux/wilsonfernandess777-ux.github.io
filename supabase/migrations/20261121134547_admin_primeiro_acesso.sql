-- Primeiro acesso da administração: a conta de administrador só pode ser criada UMA vez.
-- A criação passa por uma Edge Function (admin-setup) que usa a chave de serviço do próprio Supabase.
-- Estas funções só podem ser chamadas por essa chave (service_role): nunca pelo site nem por visitantes.

alter table public.admins add column if not exists phone text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'admins_phone_format' and conrelid = 'public.admins'::regclass) then
    alter table public.admins add constraint admins_phone_format check (phone is null or phone ~ '^\+?[0-9]{9,15}$');
  end if;
end $$;

-- Trinco: quando existe uma linha aqui, a criação do administrador fica fechada para sempre,
-- mesmo que a conta de admin venha a ser apagada mais tarde. Só se reabre por decisão expressa no Supabase.
create table if not exists public.admin_setup (
  id         boolean primary key default true check (id),
  claimed_by uuid,
  claimed_at timestamptz not null default now()
);
alter table public.admin_setup enable row level security;
revoke all on table public.admin_setup from anon, authenticated;

create or replace function public.setup_is_open()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from public.admin_setup)
     and not exists (select 1 from public.admins);
$$;

create or replace function public.claim_first_admin(p_user_id uuid, p_phone text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Serializa pedidos simultâneos: só um chega a inserir.
  perform pg_advisory_xact_lock(hashtext('mova_first_admin'));
  if exists (select 1 from public.admin_setup) or exists (select 1 from public.admins) then
    return false;
  end if;
  insert into public.admins (user_id, phone) values (p_user_id, p_phone);
  insert into public.admin_setup (claimed_by) values (p_user_id);
  return true;
end;
$$;

revoke execute on function public.setup_is_open() from public, anon, authenticated;
revoke execute on function public.claim_first_admin(uuid, text) from public, anon, authenticated;
grant execute on function public.setup_is_open() to service_role;
grant execute on function public.claim_first_admin(uuid, text) to service_role;
