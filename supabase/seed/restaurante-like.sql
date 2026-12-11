-- Restaurante Like: loja, menus por abas e produtos. Preço na app = preço do restaurante + 25 % (15 % lucro + 10 % frete), arredondado para cima a 50 Kz.
-- O preço do restaurante fica em product_costs (só o administrador vê). Corre uma vez; as imagens estão em site/media/like/.
insert into public.stores (slug, name, category_id, category2_id, kind, description, tone, glyph, logo_path, cover_path, phone, delivery_fee,
                           min_order, is_popular, is_recommended, is_active, fee_by_distance, fee_included_m, fee_step_m, fee_step_price, max_distance_m)
select 'restaurante-like', 'Restaurante Like',
       (select id from public.categories where slug = 'restaurantes'), (select id from public.categories where slug = 'fast-food'),
       'Restaurante · Fast food',
       'Sabor que dá like. Bitoque, churrasco, hambúrgueres, fahitas, cachorro quente e matabicho, com entrega rápida e fácil.',
       'grill', 'burger', '/media/like/logo.webp', '/media/like/capa.webp', '927 321 958 / 932 998 220', 500,
       1000, true, true, true, true, 1000, 500, 150, 15000
where not exists (select 1 from public.stores where slug = 'restaurante-like');

insert into public.menu_sections (store_id, name, sort_order)
select s.id, v.n, v.o from public.stores s,
  (values ('Churrasco', 1), ('Bitoque e prego', 2), ('Hambúrgueres', 3), ('Fahitas', 4), ('Cachorro quente', 5), ('Matabicho', 6), ('Chá e café', 7), ('Bebidas', 8)) v(n, o)
where s.slug = 'restaurante-like' and not exists (select 1 from public.menu_sections m where m.store_id = s.id);

with p (sec, ord, name, base, descr, img, feat, pop, tone, glyph) as (values
  ('Churrasco', 101, 'Churrasco Completo', 8000, 'Frango de churrasco completo, com batatas fritas e salada.', '/media/like/churrasco-completo.webp', true, true, 'grill', 'bowl'),
  ('Churrasco', 102, 'Meio Churrasco', 4400, 'Meio frango de churrasco, com batatas fritas e salada.', '/media/like/meio-churrasco.webp', true, false, 'grill', 'bowl'),
  ('Churrasco', 103, 'Coxa de Frango', 3400, 'Coxa de frango, com batatas fritas e salada.', '/media/like/coxa-batatas-salada.webp', false, false, 'grill', 'bowl'),
  ('Bitoque e prego', 201, 'Bitoque', 5500, 'Bife com ovo estrelado, batatas fritas, arroz e salada.', '/media/like/bitoque.webp', true, true, 'grill', 'bowl'),
  ('Bitoque e prego', 202, 'Prego no Prato', 3000, 'Bife de prego com ovo, batatas fritas e salada.', '/media/like/prego-no-prato.webp', true, false, 'grill', 'bowl'),
  ('Bitoque e prego', 203, 'Prego no Pão', 2500, 'Bife no pão com queijo, alface e tomate.', '/media/like/prego-no-pao.webp', false, true, 'grill', 'burger'),
  ('Hambúrgueres', 301, 'Hambúrguer Normal', 1500, 'Hambúrguer com alface e tomate.', '/media/like/hamburguer-normal.webp', false, true, 'grill', 'burger'),
  ('Hambúrgueres', 302, 'Hambúrguer Especial', 3000, 'Hambúrguer especial com queijo, alface e tomate.', '/media/like/hamburguer-especial.webp', true, false, 'grill', 'burger'),
  ('Hambúrgueres', 303, 'Hambúrguer Duplo', 2500, 'Dois hambúrgueres com queijo e legumes frescos.', '/media/like/hamburguer-duplo.webp', true, false, 'grill', 'burger'),
  ('Hambúrgueres', 304, 'Hambúrguer Vegetariano', 1200, 'Hambúrguer vegetariano com queijo e legumes.', '/media/like/hamburguer-vegetariano.webp', false, false, 'fresh', 'burger'),
  ('Fahitas', 401, 'Fahita Especial', 3200, 'Fahita recheada, servida com batatas fritas.', '/media/like/fahita-especial.webp', true, false, 'grill', 'burger'),
  ('Fahitas', 402, 'Fahita de Carne', 2500, 'Fahita de carne com legumes e molho.', '/media/like/fahita-de-carne.webp', false, false, 'grill', 'burger'),
  ('Fahitas', 403, 'Fahita de Frango', 2500, 'Fahita de frango com legumes e molho.', '/media/like/fahita-de-frango.webp', false, true, 'grill', 'burger'),
  ('Fahitas', 404, 'Fahita Vegetariana', 1700, 'Fahita com legumes e molho.', '/media/like/fahita-vegetariana.webp', false, false, 'fresh', 'burger'),
  ('Fahitas', 405, 'Fahita de Carne com Extra Queijo', 3000, 'Fahita de carne com queijo a dobrar.', '/media/like/fahita-carne-extra-queijo.webp', false, false, 'grill', 'burger'),
  ('Fahitas', 406, 'Fahita Mista', 3000, 'Fahita mista, servida cortada ao meio.', '/media/like/fahita-mista.webp', false, false, 'grill', 'burger'),
  ('Cachorro quente', 501, 'Cachorro Normal', 1000, 'Cachorro quente com molhos.', '/media/like/cachorro-normal.webp', false, false, 'grill', 'burger'),
  ('Cachorro quente', 502, 'Cachorro Especial', 2000, 'Cachorro quente especial, com batatas fritas.', '/media/like/cachorro-especial.webp', false, true, 'grill', 'burger'),
  ('Cachorro quente', 503, 'Dose de Batata', 1500, 'Dose de batatas fritas.', '/media/like/dose-de-batata.webp', false, false, 'bakery', 'fries'),
  ('Matabicho', 601, 'Sopa de Feijão com Carne de Vaca', 1000, 'Sopa de feijão com carne de vaca.', '/media/like/sopa-de-feijao.webp', false, false, 'stew', 'bowl'),
  ('Matabicho', 602, 'Omelete com Chapati, Mel e Queijo', 3000, 'Omelete com chapati, mel e queijo.', null, false, false, 'bakery', 'bread'),
  ('Matabicho', 603, 'Torta', 500, 'Torta.', '/media/like/torta.webp', false, false, 'bakery', 'bread'),
  ('Matabicho', 604, 'Omelete Simples', 2000, 'Omelete simples.', null, false, false, 'bakery', 'bread'),
  ('Matabicho', 605, 'Omelete Especial', 2500, 'Omelete especial.', null, false, false, 'bakery', 'bread'),
  ('Matabicho', 606, 'Tosta Especial com Mel e Queijo', 2500, 'Tosta especial com mel e queijo.', '/media/like/tosta-especial.webp', false, false, 'bakery', 'bread'),
  ('Matabicho', 607, 'Omelete com Chapati', 2000, 'Omelete com chapati.', '/media/like/omelete-chapati.webp', false, false, 'bakery', 'bread'),
  ('Matabicho', 608, 'Panquecas de Frango', 2000, 'Panquecas recheadas com frango.', null, false, false, 'bakery', 'bread'),
  ('Matabicho', 609, 'Tortilha', 2000, 'Tortilha.', null, false, false, 'bakery', 'bread'),
  ('Chá e café', 701, 'Galão', 1000, 'Galão quente.', '/media/like/galao.webp', false, false, 'bakery', 'cup'),
  ('Chá e café', 702, 'Galão Takeaway', 1000, 'Galão para levar.', '/media/like/galao-takeaway.webp', false, false, 'bakery', 'cup'),
  ('Chá e café', 703, 'Chá com Leite', 1000, 'Chá com leite.', '/media/like/cha-com-leite.webp', false, false, 'bakery', 'cup'),
  ('Chá e café', 704, 'Chá Simples', 400, 'Chá simples.', '/media/like/cha-simples.webp', false, false, 'bakery', 'cup'),
  ('Chá e café', 705, 'Chá Takeaway', 1000, 'Chá para levar.', '/media/like/cha-takeaway.webp', false, false, 'bakery', 'cup'),
  ('Chá e café', 706, 'Chamussa', 400, 'Chamussa crocante.', '/media/like/chamussa.webp', false, false, 'bakery', 'bread'),
  ('Bebidas', 801, 'Coca-Cola (garrafa)', 400, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 802, 'Coca-Cola (lata)', 700, null, null, false, false, 'drink', 'cup'),
  ('Bebidas', 803, 'Pepsi', 600, null, null, false, false, 'drink', 'cup'),
  ('Bebidas', 804, '7 Up', 600, null, null, false, false, 'drink', 'cup'),
  ('Bebidas', 805, 'Fanta', 700, null, null, false, false, 'drink', 'cup'),
  ('Bebidas', 806, 'Sprite', 700, null, null, false, false, 'drink', 'cup'),
  ('Bebidas', 807, 'Mirinda', 500, null, null, false, false, 'drink', 'cup'),
  ('Bebidas', 808, 'Compal', 700, null, null, false, false, 'drink', 'cup'),
  ('Bebidas', 809, 'Sumo Lulu', 1500, null, null, false, false, 'drink', 'cup'),
  ('Bebidas', 810, 'Top', 300, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 811, 'Speed', 700, null, null, false, false, 'drink', 'cup'),
  ('Bebidas', 812, 'Água', 200, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 813, 'Iogurte', 500, null, null, false, false, 'drink', 'cup'),
  ('Bebidas', 814, 'Sumo de Mucua', 300, null, null, false, false, 'drink', 'cup')
),
ins as (
  insert into public.products (store_id, section_id, name, description, price, tone, glyph, image_path, is_popular, is_featured, sort_order)
  select s.id, ms.id, p.name, p.descr, ceil(p.base * 1.25 / 50) * 50, p.tone, p.glyph, p.img, p.pop, p.feat, p.ord
    from p
    join public.stores s on s.slug = 'restaurante-like'
    join public.menu_sections ms on ms.store_id = s.id and ms.name = p.sec
   where not exists (select 1 from public.products x where x.store_id = s.id)
  returning id, name
)
insert into public.product_costs (product_id, base_price)
select ins.id, p.base from ins join p on p.name = ins.name;

-- Faixa do Início que abre a loja
insert into public.promotions (title, text, cta_label, tone, glyph, image_path, sort_order, is_active, target_store_id)
select 'Restaurante Like', 'Sabor que dá like: bitoque, churrasco, hambúrgueres e fahitas com entrega rápida.', 'Pedir agora', 'grill', 'burger',
       '/media/like/banner-like.webp', 0, true, s.id
  from public.stores s
 where s.slug = 'restaurante-like' and not exists (select 1 from public.promotions where target_store_id = s.id);
