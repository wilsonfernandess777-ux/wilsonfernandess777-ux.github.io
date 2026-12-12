-- Restaurante Boa Vibe: loja, menus por abas e produtos. Preço na app = preço do restaurante + 25 % (15 % lucro + 10 % frete), arredondado para cima a 50 Kz.
-- O preço do restaurante fica em product_costs (só o administrador vê). Corre uma vez; as imagens estão em site/media/.
insert into public.stores (slug, name, category_id, category2_id, kind, description, tone, glyph, logo_path, cover_path, phone, address, delivery_fee,
                           min_order, is_popular, is_recommended, is_active, fee_by_distance)
select 'restaurante-boa-vibe', 'Restaurante Boa Vibe',
       (select id from public.categories where slug = 'restaurantes'), (select id from public.categories where slug = 'fast-food'),
       'Restaurante e geladaria', 'O melhor da cidade. Comida de qualidade, bom atendimento e sabor incomparável: aperitivos, pequeno-almoço, fast food, almoço, gelados e bebidas.', 'tech', 'utensils', '/media/boa-vibe/logo.webp', '/media/boa-vibe/capa.webp', '933 962 286', 'Cidade Alta, Rua da Administração Municipal', 900,
       1000, true, true, true, false
where not exists (select 1 from public.stores where slug = 'restaurante-boa-vibe');

insert into public.menu_sections (store_id, name, sort_order)
select s.id, v.n, v.o from public.stores s, (values ('Aperitivos', 1), ('Pequeno-almoço', 2), ('Fast food', 3), ('Almoço', 4), ('Gelados', 5), ('Bebidas', 6)) v(n, o)
where s.slug = 'restaurante-boa-vibe' and not exists (select 1 from public.menu_sections m where m.store_id = s.id);

with p (sec, ord, name, base, descr, img, feat, pop, tone, glyph) as (values
  ('Aperitivos', 101, 'Franguite', 1800, 'Peito de frango com batata.', '/media/base/franguite.webp', false, true, 'grill', 'bowl'),
  ('Aperitivos', 102, 'Salsicha Acebolada', 1500, 'Salsicha com cebola, ovo fervido e batata.', '/media/base/salsicha-acebolada.webp', false, false, 'grill', 'bowl'),
  ('Aperitivos', 103, 'Ovo Fervido', 250, 'Ovo fervido.', '/media/base/ovo-fervido.webp', false, false, 'bakery', 'bowl'),
  ('Pequeno-almoço', 201, 'Sopa de Feijão', 1000, 'Sopa de feijão.', '/media/like/sopa-de-feijao.webp', false, false, 'stew', 'bowl'),
  ('Pequeno-almoço', 202, 'Salsicha Acebolada (pequeno-almoço)', 1500, 'Salsicha com cebola, ovo fervido e batata.', '/media/base/salsicha-acebolada.webp', false, false, 'grill', 'bowl'),
  ('Pequeno-almoço', 203, 'Bifana', 2800, 'Bife ao molho no pão, com ovo.', '/media/base/bifana.webp', false, true, 'grill', 'burger'),
  ('Pequeno-almoço', 204, 'Omelete Simples', 1200, 'Omelete com ovo, fiambre e queijo.', '/media/base/omelete-simples.webp', false, false, 'bakery', 'bread'),
  ('Pequeno-almoço', 205, 'Sandes de Ovo', 600, 'Sandes de ovo.', '/media/base/sandes-de-ovo.webp', false, false, 'bakery', 'bread'),
  ('Pequeno-almoço', 206, 'Omelete Boa Vibe', 2000, 'Omelete com ovo, fiambre, queijo e carne, com batata frita.', '/media/base/omelete-batata.webp', false, false, 'bakery', 'bread'),
  ('Pequeno-almoço', 207, 'Magoga', 1000, null, null, false, false, 'bakery', 'bread'),
  ('Fast food', 301, 'Fahita de Frango (pequena)', 1500, 'Fahita de frango.', '/media/base/fahita-frango.webp', false, false, 'grill', 'burger'),
  ('Fast food', 302, 'Fahita de Frango (grande)', 2000, 'Fahita de frango, tamanho grande.', '/media/base/fahita-frango.webp', false, false, 'grill', 'burger'),
  ('Fast food', 303, 'Fahita de Carne Simples (pequena)', 1500, 'Fahita de carne.', '/media/base/fahita-carne.webp', false, false, 'grill', 'burger'),
  ('Fast food', 304, 'Fahita de Carne Simples (grande)', 2000, 'Fahita de carne, tamanho grande.', '/media/base/fahita-carne.webp', false, false, 'grill', 'burger'),
  ('Fast food', 305, 'Fahita Mista', 2200, 'Fahita com frango, carne e legumes.', '/media/base/fahita-mista.webp', true, false, 'grill', 'burger'),
  ('Fast food', 306, 'Hambúrguer com Batata', 2000, 'Hambúrguer servido com batata frita.', '/media/base/hamburguer-batata.webp', true, true, 'grill', 'burger'),
  ('Fast food', 307, 'Hambúrguer Simples', 1500, 'Hambúrguer simples.', '/media/base/hamburguer.webp', false, false, 'grill', 'burger'),
  ('Fast food', 308, 'Cachorro com Batata', 1500, 'Cachorro quente com batata frita.', '/media/base/cachorro-mostarda.webp', false, true, 'grill', 'burger'),
  ('Fast food', 309, 'Cachorro Simples', 800, 'Cachorro quente simples.', '/media/base/cachorro-ketchup.webp', false, false, 'grill', 'burger'),
  ('Fast food', 310, 'Omelete', 1800, 'Omelete com salada.', '/media/base/omelete-salada.webp', false, false, 'bakery', 'bread'),
  ('Almoço', 401, 'Arroz de Cenoura', 2500, 'Arroz de cenoura com frango, peixe ou peito alto.', '/media/base/arroz-cenoura-frango.webp', false, true, 'stew', 'bowl'),
  ('Almoço', 402, 'Arroz de Feijão Preto', 2500, 'Arroz de feijão preto com frango, peixe ou peito alto.', '/media/base/arroz-feijao-preto.webp', false, false, 'stew', 'bowl'),
  ('Almoço', 403, 'Funge', 2500, 'Funge com frango, peixe ou peito alto e verdura.', '/media/base/funge.webp', false, false, 'stew', 'bowl'),
  ('Almoço', 404, 'Mufete', 5000, 'Banana-pão, batata-doce, mandioca, peixe, feijão e vinagrete, com farinha musseque.', '/media/base/mufete.webp', true, false, 'stew', 'bowl'),
  ('Almoço', 405, 'Coxa de Frango, Salada e Batata Frita', 2500, 'Coxa de frango com salada e batata frita.', '/media/base/coxa-batata.webp', false, false, 'grill', 'bowl'),
  ('Gelados', 501, 'Cone Grande (cobertura e ginguba)', 1500, 'Gelado em cone grande, com cobertura e ginguba.', '/media/base/cone-chocolate.webp', true, false, 'fashion', 'cup'),
  ('Gelados', 502, 'Cone Médio', 1000, 'Gelado em cone médio.', '/media/base/cone-baunilha.webp', false, true, 'fashion', 'cup'),
  ('Gelados', 503, 'Cone Pequeno', 800, 'Gelado em cone pequeno.', '/media/base/cone-rosa.webp', false, false, 'fashion', 'cup'),
  ('Gelados', 504, 'Copo Grande', 1000, 'Gelado em copo grande.', '/media/base/copo.webp', false, false, 'fashion', 'cup'),
  ('Gelados', 505, 'Copo Pequeno', 600, 'Gelado em copo pequeno.', '/media/base/copo.webp', false, false, 'fashion', 'cup'),
  ('Gelados', 506, 'Tijela (grande)', 2000, 'Tijela de gelado, tamanho grande.', '/media/base/tijela-1.webp', false, false, 'fashion', 'cup'),
  ('Gelados', 507, 'Tijela (média)', 1500, 'Tijela de gelado, tamanho médio.', '/media/base/tijela-2.webp', false, false, 'fashion', 'cup'),
  ('Bebidas', 601, 'Sumo Natural', 500, 'Sumo natural.', '/media/base/sumo-laranja.webp', false, true, 'fresh', 'cup'),
  ('Bebidas', 602, 'Sumol Lata', 600, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 603, 'Sumo Lulu Palinha', 200, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 604, 'Sumo Compal Lata', 700, null, '/media/base/compal.webp', false, false, 'drink', 'bottle'),
  ('Bebidas', 605, 'Gasosa Nacional', 400, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 606, 'Gasosa Top', 300, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 607, 'Gasosa 7up', 600, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 608, 'Sumo Alimo Lata', 800, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 609, 'Speed', 700, null, null, false, false, 'drink', 'bottle'),
  ('Bebidas', 610, 'Kombucha', 600, null, '/media/base/kombucha.webp', false, false, 'fresh', 'bottle')
),
ins as (
  insert into public.products (store_id, section_id, name, description, price, tone, glyph, image_path, is_popular, is_featured, sort_order)
  select s.id, ms.id, p.name, p.descr, ceil(p.base * 1.25 / 50) * 50, p.tone, p.glyph, p.img, p.pop, p.feat, p.ord
    from p
    join public.stores s on s.slug = 'restaurante-boa-vibe'
    join public.menu_sections ms on ms.store_id = s.id and ms.name = p.sec
   where not exists (select 1 from public.products x where x.store_id = s.id)
  returning id, sort_order
)
insert into public.product_costs (product_id, base_price)
select ins.id, p.base from ins join p on p.ord = ins.sort_order;

insert into public.promotions (title, text, cta_label, tone, glyph, image_path, sort_order, is_active, target_store_id)
select 'Restaurante Boa Vibe', 'O melhor da cidade: almoço, fast food e gelados com entrega.', 'Pedir agora', 'stew', 'utensils', '/media/boa-vibe/destaque.webp', 1, true, s.id
  from public.stores s
 where s.slug = 'restaurante-boa-vibe' and not exists (select 1 from public.promotions where target_store_id = s.id);
