-- Produtos com categoria própria e layout de categoria (produtos primeiro / lojas primeiro).
alter table public.products add column if not exists category_id uuid references public.categories(id) on delete set null;
create index if not exists products_category_idx on public.products(category_id);
alter table public.categories add column if not exists layout text not null default 'auto';
alter table public.categories drop constraint if exists categories_layout_check;
alter table public.categories add constraint categories_layout_check check (layout in ('auto','products','stores'));
update public.categories set layout='stores' where slug in ('restaurantes','fast-food');
-- Catálogo MOVA existente: categoria por secção.
update public.products p set category_id = c.id
  from public.stores s, public.menu_sections ms, public.categories c
 where s.slug='mova' and p.store_id=s.id and p.section_id=ms.id
   and c.slug = case when ms.name in ('Telemóveis','Portáteis','Televisores') then 'tecnologia' when ms.name='Calçado' then 'moda-e-calcado' else 'eletrodomesticos' end
   and p.category_id is null;
