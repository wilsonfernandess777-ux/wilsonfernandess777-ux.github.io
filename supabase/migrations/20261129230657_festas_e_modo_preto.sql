-- MOVA · Etapa 8b · Festas e modo preto do site (botões no painel admin)
-- Uma única linha. Leitura pública (a app precisa de saber a festa e o aspeto para se desenhar); só o administrador altera.
-- Começa sem festa e com o aspeto claro: o site fica exatamente como estava até o administrador escolher outra coisa.
create table public.site_theme (
  id         boolean primary key default true check (id),
  season     text not null default 'none' check (season in (
               'none','natal','ano-novo','aniversario','pascoa','namorados','mulher','mae','crianca','independencia','carnaval','black-friday')),
  greeting   text check (greeting is null or char_length(greeting) <= 140),
  starts_on  date,
  ends_on    date,
  appearance text not null default 'light' check (appearance in ('light','dark','auto')),
  effects    boolean not null default true,
  updated_at timestamptz not null default now(),
  check (starts_on is null or ends_on is null or starts_on <= ends_on)
);

insert into public.site_theme (id) values (true);

comment on table public.site_theme is
  'Festa ativa (cores, fita de boas-festas, efeitos), datas opcionais e aspeto padrão (claro, escuro ou automático) do site do cliente. Leitura pública, só o administrador altera.';

create trigger site_theme_set_updated_at before update on public.site_theme
  for each row execute function public.set_updated_at();

alter table public.site_theme enable row level security;

revoke insert, delete, truncate on table public.site_theme from anon, authenticated;
revoke update on table public.site_theme from anon;
create policy site_theme_select on public.site_theme
  for select to anon, authenticated using (true);
create policy site_theme_admin_update on public.site_theme
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
