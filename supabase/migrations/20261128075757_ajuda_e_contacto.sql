-- MOVA · Etapa 7 · Ajuda e contacto da app (editável pelo administrador)
-- Uma única linha. Leitura pública (são só os contactos que a MOVA quer mostrar aos clientes); só o administrador altera.
-- Não inventa contactos: tudo começa vazio e o ecrã «Ajuda» só mostra o que o administrador preencher.
create table public.help_info (
  id         boolean primary key default true check (id),
  intro      text check (intro is null or char_length(intro) <= 600),
  whatsapp   text check (whatsapp is null or whatsapp ~ '^\+?[0-9 ]{9,18}$'),
  phone      text check (phone is null or phone ~ '^\+?[0-9 ]{9,18}$'),
  email      text check (email is null or (char_length(email) <= 200 and email ~ '^[^@[:space:]]{1,64}@[^@[:space:]]{1,190}\.[^@[:space:]]{2,}$')),
  hours      text check (hours is null or char_length(hours) <= 120),
  updated_at timestamptz not null default now()
);

insert into public.help_info (id) values (true);

comment on table public.help_info is
  'Contactos e texto do ecrã Ajuda da app. Leitura pública, só o administrador altera.';

create trigger help_info_set_updated_at before update on public.help_info
  for each row execute function public.set_updated_at();

alter table public.help_info enable row level security;

revoke insert, delete, truncate on table public.help_info from anon, authenticated;
revoke update on table public.help_info from anon;
create policy help_info_select on public.help_info
  for select to anon, authenticated using (true);
create policy help_info_admin_update on public.help_info
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
