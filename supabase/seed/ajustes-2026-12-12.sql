-- 12 Dez 2026: frete de 900 Kz para toda a área (shop_settings já em modo «igual para todas») e imagens de bebidas no Like.
update public.stores set fee_by_distance = false, delivery_fee = 900 where slug = 'restaurante-like';
update public.products p set image_path = v.img, tone = 'drink', glyph = 'bottle'
  from (values ('Coca-Cola (lata)', '/media/base/coca-cola.webp'), ('Compal', '/media/base/compal.webp'), ('Fanta', '/media/base/fanta.webp'), ('Sprite', '/media/base/sprite.webp')) v(n, img)
 where p.name = v.n and p.store_id = (select id from public.stores where slug = 'restaurante-like');
