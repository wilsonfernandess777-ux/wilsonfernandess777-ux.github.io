-- MOVA · Produtos da própria MOVA (sem loja parceira) e secção «Produtos da MOVA» no Início
-- Em vez de espalhar «produto sem loja» por todo o sistema (carrinho, encomendas, pagamentos, avisos), a MOVA passa a ter
-- uma loja interna («MOVA»). Os produtos dela são os «produtos fora das lojas»: aparecem no Início e no carrinho como
-- «MOVA», mas não aparecem na lista de lojas. Só pode existir uma e não se pode eliminar.

alter table public.stores add column is_house boolean not null default false;
comment on column public.stores.is_house is
  'Loja interna «MOVA»: dona dos produtos vendidos pela própria MOVA, sem loja parceira. Só existe uma e não se elimina.';
create unique index stores_one_house on public.stores ((true)) where is_house;

create or replace function private.protect_house_store()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'A loja «MOVA» (produtos da própria MOVA) não se pode eliminar. Podes desativar produtos um a um.';
end;
$$;
revoke all on function private.protect_house_store() from public, anon, authenticated;
create trigger stores_protect_house before delete on public.stores
  for each row when (old.is_house) execute function private.protect_house_store();

-- Secção nova do Início (o administrador mostra/esconde, renomeia e reordena como as outras).
alter table public.home_sections drop constraint home_sections_key_check;
alter table public.home_sections add constraint home_sections_key_check
  check (key = any (array['banners', 'categories', 'popular', 'mova', 'ordered', 'featured', 'promos', 'recommended']));
update public.home_sections set sort_order = sort_order + 1 where key in ('ordered', 'featured', 'promos', 'recommended');
insert into public.home_sections (key, title, is_visible, sort_order)
values ('mova', 'Produtos da MOVA', true, 3)
on conflict (key) do nothing;

-- A loja interna. announced_at preenchido: a MOVA não se «anuncia» a si própria como loja nova.
insert into public.stores
  (slug, name, kind, description, glyph, tone, is_house, is_active, is_open, is_verified, delivery_fee, min_order, announced_at)
values
  ('mova', 'MOVA', 'Produtos da MOVA', 'Produtos escolhidos pela MOVA, vendidos e entregues por nós.',
   'bag', 'night', true, true, true, true, 0, 0, now())
on conflict (slug) do nothing;
