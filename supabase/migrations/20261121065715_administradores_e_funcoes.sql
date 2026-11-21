-- MOVA · Migração 1 · Administradores e funções de apoio
-- Só adiciona. Não apaga nada. Executar apenas no projeto Supabase "Mova Startup".
--
-- Regra de segurança central: ninguém se torna administrador pela API.
-- A tabela "admins" só tem política de LEITURA do próprio registo. Não existe política de
-- escrita, por isso inserir, alterar ou apagar administradores só é possível no servidor
-- (SQL Editor / papel de serviço), nunca a partir da aplicação.

create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

comment on table public.admins is
  'Utilizadores com acesso ao painel administrativo. Escrita apenas no servidor.';

alter table public.admins enable row level security;

-- Defesa em profundidade: o papel anónimo não precisa de nada aqui e o autenticado só lê.
revoke all on table public.admins from anon;
revoke insert, update, delete, truncate on table public.admins from authenticated;

drop policy if exists admins_select_own on public.admins;
create policy admins_select_own on public.admins
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Indica se o utilizador da sessão é administrador.
-- SECURITY INVOKER: corre com as permissões de quem chama e só vê o próprio registo em "admins".
create or replace function public.is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1 from public.admins a where a.user_id = (select auth.uid())
  );
$$;

-- Atualiza "updated_at" automaticamente. Só é chamada por triggers.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke execute on function public.set_updated_at() from public, anon, authenticated;
