-- Restaurante Fahiteiro: loja, menus por abas e produtos. Preço na app = preço do restaurante + 25 % (15 % lucro + 10 % frete), arredondado para cima a 50 Kz.
-- O preço do restaurante fica em product_costs (só o administrador vê). Corre uma vez; as imagens estão em site/media/.
insert into public.stores (slug, name, category_id, category2_id, kind, description, tone, glyph, logo_path, cover_path, phone, address, delivery_fee,
                           min_order, is_popular, is_recommended, is_active, fee_by_distance)
select 'restaurante-fahiteiro', 'Restaurante Fahiteiro',
       (select id from public.categories where slug = 'restaurantes'), (select id from public.categories where slug = 'fast-food'),
       'Restaurante · Fast food · Pizzaria', 'Hambúrgueres, churrasco, sandes, fahitas e chawarmas, pratos, pizzas, saladas e sobremesas. Faça o seu pedido e seja feliz!', 'pizza', 'utensils', '/media/fahiteiro/logo.webp', '/media/fahiteiro/capa.webp', '944 272 828 / 946 877 777', 'Av. Norton de Matos, Huambo', 900,
       1000, true, true, true, false
where not exists (select 1 from public.stores where slug = 'restaurante-fahiteiro');

insert into public.menu_sections (store_id, name, sort_order)
select s.id, v.n, v.o from public.stores s, (values ('Hambúrgueres', 1), ('Churrasco', 2), ('Sandes', 3), ('Pratos', 4), ('Pizzas', 5), ('Saladas', 6), ('Sobremesas', 7), ('Bebidas', 8)) v(n, o)
where s.slug = 'restaurante-fahiteiro' and not exists (select 1 from public.menu_sections m where m.store_id = s.id);

with p (sec, ord, name, base, descr, img, feat, pop, tone, glyph) as (values
  ('Hambúrgueres', 101, 'Hambúrguer', 3000, 'Carne, alface, tomate e batata.', '/media/base/hamburguer-batata.webp', false, true, 'grill', 'burger'),
  ('Hambúrgueres', 102, 'Hambúrguer Libanesa', 3000, 'Carne, alface, batata e salada de repolho.', '/media/base/hamburguer.webp', false, false, 'grill', 'burger'),
  ('Hambúrgueres', 103, 'Hambúrguer Americano', 3000, 'Carne, alface, cebola e molho de tomate.', '/media/base/hamburguer.webp', false, false, 'grill', 'burger'),
  ('Hambúrgueres', 104, 'Hambúrguer com Ovos', 3000, 'Carne, ovo, alface, batata e salada de repolho.', '/media/base/hamburguer.webp', false, false, 'grill', 'burger'),
  ('Hambúrgueres', 105, 'Hambúrguer Completo', 3500, 'Carne, alface, cebola, queijo e ovo.', '/media/base/hamburguer.webp', true, false, 'grill', 'burger'),
  ('Hambúrgueres', 106, 'Hambúrguer de Frango', 3000, 'Frango, alface, batata, salada de repolho e molho.', null, false, false, 'grill', 'burger'),
  ('Hambúrgueres', 107, 'Hambúrguer no Prato', 4500, 'Carne, alface, batata, queijo, tomate e molho.', '/media/base/hamburguer-batata.webp', false, false, 'grill', 'burger'),
  ('Hambúrgueres', 108, 'Zinguer', 4000, 'Frango panado, alface, batata, queijo, tomate e molho.', null, false, false, 'grill', 'burger'),
  ('Hambúrgueres', 109, 'Tosta de Queijo', 1200, null, '/media/like/tosta-especial.webp', false, false, 'bakery', 'bread'),
  ('Hambúrgueres', 110, 'Tosta Mista', 1500, null, '/media/like/tosta-especial.webp', false, false, 'bakery', 'bread'),
  ('Churrasco', 201, 'Bife Assado', 4900, null, '/media/base/banana-bife.webp', false, false, 'grill', 'bowl'),
  ('Churrasco', 202, 'Coxas Assadas (2)', 3500, null, '/media/like/coxa-batatas-salada.webp', false, false, 'grill', 'bowl'),
  ('Churrasco', 203, 'Frango Assado Completo', 6500, null, '/media/like/churrasco-completo.webp', true, false, 'grill', 'bowl'),
  ('Churrasco', 204, 'Frango Assado Meio', 3500, null, '/media/like/meio-churrasco.webp', false, false, 'grill', 'bowl'),
  ('Churrasco', 205, 'Galinha Natural', 7000, null, '/media/like/churrasco-completo.webp', false, false, 'grill', 'bowl'),
  ('Churrasco', 206, 'Arroz com Feijão', 2000, null, null, false, false, 'grill', 'bowl'),
  ('Churrasco', 207, 'Arroz de Legumes', 1500, null, null, false, false, 'grill', 'bowl'),
  ('Churrasco', 208, 'Batata Frita', 1500, null, '/media/like/dose-de-batata.webp', false, false, 'bakery', 'fries'),
  ('Churrasco', 209, 'Salada', 1500, null, null, false, false, 'grill', 'bowl'),
  ('Sandes', 301, 'Fahita de Frango', 4000, 'Frango, queijo, batata, cebola, molho e pimento.', '/media/fahiteiro/wraps-b.webp', false, true, 'grill', 'burger'),
  ('Sandes', 302, 'Fahita Mista', 4000, 'Frango, carne, queijo, batata, cebola e pimento.', '/media/fahiteiro/wraps-b.webp', true, false, 'grill', 'burger'),
  ('Sandes', 303, 'Fahita de Carne', 4000, 'Carne, queijo, batata, cebola, molho e pimento.', '/media/fahiteiro/wraps-b.webp', false, false, 'grill', 'burger'),
  ('Sandes', 304, 'Fahita Vegetariana', 3500, 'Queijo, batata, cebola, molho e pimento.', null, false, false, 'grill', 'burger'),
  ('Sandes', 305, 'Frango Panado Escalope', 4500, 'Frango, queijo, batata, salada de repolho e molho.', null, false, false, 'grill', 'burger'),
  ('Sandes', 306, 'Tawook', 4500, 'Frango, batata, molho de alho e pichles.', null, false, false, 'grill', 'burger'),
  ('Sandes', 307, 'Cachorro Quente', 2500, 'Salsicha, batata, alface, tomate e molho.', '/media/base/cachorro-mostarda.webp', false, true, 'grill', 'burger'),
  ('Sandes', 308, 'Chawarma de Carne', 4000, 'Carne, batata, cebola e molho de chawarma.', '/media/fahiteiro/wraps-a.webp', false, true, 'grill', 'burger'),
  ('Sandes', 309, 'Chawarma Mista', 4000, 'Frango, carne, batata, cebola e molho de chawarma.', '/media/fahiteiro/wraps-a.webp', false, false, 'grill', 'burger'),
  ('Sandes', 310, 'Chawarma de Frango', 4000, 'Frango, batata, cebola, molho de chawarma e molho de alho.', '/media/fahiteiro/wraps-a.webp', false, false, 'grill', 'burger'),
  ('Sandes', 311, 'Prego no Pão', 3800, 'Bife, batata, ovo, alface e tomate.', '/media/like/prego-no-pao.webp', false, true, 'grill', 'burger'),
  ('Sandes', 312, 'Frango Kamikaze', 4000, 'Frango grelhado, batata, picles e molho de alho.', null, false, false, 'grill', 'burger'),
  ('Bebidas', 801, 'Café de Gengibre', 1500, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 802, 'Chá', 700, null, '/media/like/cha-simples.webp', false, false, 'bakery', 'cup'),
  ('Bebidas', 803, 'Chá Natural por Chávenas', 1500, null, '/media/like/cha-simples.webp', false, false, 'bakery', 'cup'),
  ('Bebidas', 804, 'Leite', 1000, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 805, 'Galão', 1500, null, '/media/like/galao.webp', false, false, 'bakery', 'cup'),
  ('Bebidas', 806, 'Água Pequena', 200, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 807, 'Água Grande', 500, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 808, 'Red Bull', 2000, null, '/media/base/redbull.webp', false, false, 'drink', 'bottle'),
  ('Bebidas', 809, 'Speed', 1000, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 810, 'Refrigerante', 1000, null, '/media/base/refrigerantes.webp', false, false, 'drink', 'bottle'),
  ('Bebidas', 811, 'Sumo Grande Diversos', 2000, null, '/media/base/sumo-laranja.webp', false, false, 'fresh', 'cup'),
  ('Bebidas', 812, 'Sumo Grande Compal', 2500, null, '/media/base/compal.webp', false, false, 'drink', 'bottle'),
  ('Bebidas', 813, 'Sumo Natural', 1500, null, '/media/base/sumo-laranja.webp', false, false, 'fresh', 'cup'),
  ('Bebidas', 814, 'Batidos', 2000, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 815, 'Batido Energético', 2500, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 816, 'Batido Whey', 3000, null, null, false, false, 'drink', 'bottle'),
  ('Pratos', 401, 'Churrasco de 2 Coxas', 4900, 'Com arroz, salada ou batata.', '/media/base/coxa-batata.webp', false, false, 'grill', 'bowl'),
  ('Pratos', 402, 'Churrasco de Meio Frango', 5500, 'Com arroz, salada ou batata.', '/media/like/meio-churrasco.webp', false, false, 'grill', 'bowl'),
  ('Pratos', 403, 'Filete de Peixe Panado', 4900, 'Salada, filete de peixe e arroz.', null, false, false, 'grill', 'bowl'),
  ('Pratos', 404, 'Bitoque', 5800, 'Carne, ovo, batata, alface, tomate e arroz.', '/media/like/bitoque.webp', true, false, 'grill', 'bowl'),
  ('Pratos', 405, 'Bife Creme', 6800, 'Bife, queijo, cogumelo, arroz, legumes e molho creme.', null, false, false, 'grill', 'bowl'),
  ('Pratos', 406, 'Prego no Prato', 4800, 'Carne, ovo, batata, alface, tomate.', '/media/fahiteiro/bife-ovo.webp', false, false, 'grill', 'bowl'),
  ('Pratos', 407, 'Frango Panado KFC', 5200, 'Peças de frango panado, batata, salada, molho de repolho e molhos.', '/media/fahiteiro/frango-panado.webp', false, false, 'grill', 'bowl'),
  ('Pratos', 408, 'Crispe de Frango', 4900, 'Crispe, batata, salada de repolho e molho.', '/media/fahiteiro/frango-panado.webp', false, false, 'grill', 'bowl'),
  ('Pratos', 409, 'Frango Cremé', 5500, 'Frango, cogumelo, arroz, salada e molho especial.', null, false, false, 'grill', 'bowl'),
  ('Pratos', 410, 'Tawook no Prato', 5500, 'Frango grelhado, batata, salada e molho de alho.', null, false, false, 'grill', 'bowl'),
  ('Pratos', 411, 'Escalope', 5500, 'Frango panado, batata, salada e molho de alho.', '/media/fahiteiro/frango-panado.webp', false, false, 'grill', 'bowl'),
  ('Pratos', 412, 'Massa Bolonhesa com Carne Moída', 4500, 'Esparguete com carne moída.', null, false, false, 'grill', 'bowl'),
  ('Pratos', 413, 'Fahita no Prato', 5000, null, '/media/fahiteiro/wraps-a.webp', false, false, 'grill', 'bowl'),
  ('Pratos', 414, 'Chawarma no Prato', 5000, null, '/media/fahiteiro/wraps-a.webp', false, false, 'grill', 'bowl'),
  ('Pratos', 415, 'Sopa do Dia', 1500, null, null, false, false, 'grill', 'bowl'),
  ('Pratos', 416, 'Omelete com Batata e Salada', 3500, null, '/media/base/omelete-batata.webp', false, false, 'bakery', 'bread'),
  ('Sobremesas', 701, 'Gelado de Canudo', 1500, null, '/media/base/cone-baunilha.webp', false, false, 'fashion', 'cup'),
  ('Sobremesas', 702, 'Gelado no Copo Grande', 2000, null, '/media/base/copo.webp', false, false, 'fashion', 'cup'),
  ('Sobremesas', 703, 'Salada de Frutas', 2500, null, null, false, false, 'fashion', 'cup'),
  ('Pizzas', 501, 'Pizza Margarita (média)', 10000, 'Queijo e molho de margarita (especial).', null, false, false, 'pizza', 'pizza'),
  ('Pizzas', 502, 'Pizza Margarita (grande)', 11200, 'Queijo e molho de margarita (especial).', null, false, false, 'pizza', 'pizza'),
  ('Pizzas', 503, 'Pizza de Salsicha (média)', 10500, 'Salsicha, queijo, cebola, pimento e molho.', '/media/fahiteiro/pizza.webp', false, false, 'pizza', 'pizza'),
  ('Pizzas', 504, 'Pizza de Salsicha (grande)', 11500, 'Salsicha, queijo, cebola, pimento e molho.', '/media/fahiteiro/pizza.webp', false, false, 'pizza', 'pizza'),
  ('Pizzas', 505, 'Pizza de Legumes (média)', 10500, 'Queijo, azeitona, cebola, cogumelo, milho e molho.', null, false, false, 'pizza', 'pizza'),
  ('Pizzas', 506, 'Pizza de Legumes (grande)', 11500, 'Queijo, azeitona, cebola, cogumelo, milho e molho.', null, false, false, 'pizza', 'pizza'),
  ('Pizzas', 507, 'Pizza de Mortadela (média)', 10500, 'Mortadela, queijo, cebola, pimento e molho.', null, false, false, 'pizza', 'pizza'),
  ('Pizzas', 508, 'Pizza de Mortadela (grande)', 11500, 'Mortadela, queijo, cebola, pimento e molho.', null, false, false, 'pizza', 'pizza'),
  ('Pizzas', 509, 'Pizza de Frango BBQ (média)', 10500, 'Frango, queijo, cogumelo e molho.', null, false, false, 'pizza', 'pizza'),
  ('Pizzas', 510, 'Pizza de Frango BBQ (grande)', 11500, 'Frango, queijo, cogumelo e molho.', null, false, false, 'pizza', 'pizza'),
  ('Pizzas', 511, 'Pizza de Atum (média)', 10900, 'Atum, queijo, cogumelo, milho e molho.', null, false, false, 'pizza', 'pizza'),
  ('Pizzas', 512, 'Pizza de Atum (grande)', 11900, 'Atum, queijo, cogumelo, milho e molho.', null, false, false, 'pizza', 'pizza'),
  ('Pizzas', 513, 'Pizza Mista (média)', 10900, 'Carne, frango, queijo, cogumelo, pimento e molho.', '/media/fahiteiro/pizza.webp', false, true, 'pizza', 'pizza'),
  ('Pizzas', 514, 'Pizza Mista (grande)', 11900, 'Carne, frango, queijo, cogumelo, pimento e molho.', '/media/fahiteiro/pizza.webp', false, false, 'pizza', 'pizza'),
  ('Pizzas', 515, 'Pizza de Carne (média)', 10900, 'Carne, queijo, cebola, pimento e molho.', null, false, false, 'pizza', 'pizza'),
  ('Pizzas', 516, 'Pizza de Carne (grande)', 11900, 'Carne, queijo, cebola, pimento e molho.', null, false, false, 'pizza', 'pizza'),
  ('Pizzas', 517, 'Pizza 4 Estações (média)', 10900, 'Ingredientes à sua escolha.', null, false, false, 'pizza', 'pizza'),
  ('Pizzas', 518, 'Pizza 4 Estações (grande)', 11900, 'Ingredientes à sua escolha.', null, false, false, 'pizza', 'pizza'),
  ('Pizzas', 519, 'Pizza de Chouriço (média)', 10900, 'Chouriço, queijo, cebola, pimento e molho.', '/media/fahiteiro/pizza.webp', false, false, 'pizza', 'pizza'),
  ('Pizzas', 520, 'Pizza de Chouriço (grande)', 11900, 'Chouriço, queijo, cebola, pimento e molho.', '/media/fahiteiro/pizza.webp', false, false, 'pizza', 'pizza'),
  ('Pizzas', 521, 'Pizza Fahiteiro (média)', 10900, 'Queijo, frango, ananás e molho.', null, true, false, 'pizza', 'pizza'),
  ('Pizzas', 522, 'Pizza Fahiteiro (grande)', 11900, 'Queijo, frango, ananás e molho.', null, false, false, 'pizza', 'pizza'),
  ('Saladas', 601, 'Salada de Frango César', 3500, 'Frango, pão, tomate, alface, milho e molho César.', null, false, false, 'fresh', 'bowl'),
  ('Saladas', 602, 'Salada de Atum', 3500, 'Atum, tomate, alface, cebola, pepino, milho e molho.', null, false, false, 'fresh', 'bowl')
),
ins as (
  insert into public.products (store_id, section_id, name, description, price, tone, glyph, image_path, is_popular, is_featured, sort_order)
  select s.id, ms.id, p.name, p.descr, ceil(p.base * 1.25 / 50) * 50, p.tone, p.glyph, p.img, p.pop, p.feat, p.ord
    from p
    join public.stores s on s.slug = 'restaurante-fahiteiro'
    join public.menu_sections ms on ms.store_id = s.id and ms.name = p.sec
   where not exists (select 1 from public.products x where x.store_id = s.id)
  returning id, sort_order
)
insert into public.product_costs (product_id, base_price)
select ins.id, p.base from ins join p on p.ord = ins.sort_order;

insert into public.promotions (title, text, cta_label, tone, glyph, image_path, sort_order, is_active, target_store_id)
select 'Restaurante Fahiteiro', 'Faça o seu pedido e seja feliz: fahitas, pizzas, churrasco e muito mais.', 'Pedir agora', 'pizza', 'utensils', '/media/fahiteiro/wraps-c.webp', 2, true, s.id
  from public.stores s
 where s.slug = 'restaurante-fahiteiro' and not exists (select 1 from public.promotions where target_store_id = s.id);
