-- MOVA · Etapa 7 · Categorias iniciais com imagem
-- Só adiciona. Não altera nem apaga as categorias que já existem; se o slug já existir, não faz nada.
-- As imagens são ficheiros do próprio site (/media/…, a biblioteca de imagens da MOVA).
-- Não são lojas nem produtos: são apenas as categorias do mercado. O administrador pode editar a imagem,
-- o nome e a ordem, ou desativar qualquer uma, em Categorias.
insert into public.categories (slug, name, glyph, tone, image_path, sort_order, is_active)
values
  ('fast-food',         'Fast food',          'burger', 'grill',   '/media/comida-hamburguer.webp',        2,  true),
  ('supermercado',      'Supermercado',       'basket', 'fresh',   '/media/mercado-frescos.webp',          3,  true),
  ('farmacia',          'Farmácia',           'cross',  'pharma',  '/media/farmacia-medicamentos.webp',    4,  true),
  ('tecnologia',        'Tecnologia',         'phone',  'tech',    '/media/tecnologia-iphone.webp',        5,  true),
  ('moda-e-calcado',    'Moda e calçado',     'shirt',  'fashion', '/media/moda-sapatilhas.webp',          6,  true),
  ('beleza-e-perfumes', 'Beleza e perfumes',  'sparkle','beauty',  '/media/beleza-perfume.webp',           7,  true),
  ('casa-e-decoracao',  'Casa e decoração',   'sofa',   'home',    '/media/casa-decoracao.webp',           8,  true),
  ('eletrodomesticos',  'Eletrodomésticos',   'bag',    'night',   '/media/casa-eletrodomesticos.webp',    9,  true),
  ('desporto',          'Desporto',           'tag',    'stew',    '/media/desporto-futebol.webp',         10, true),
  ('brinquedos',        'Brinquedos',         'heart',  'bakery',  '/media/brinquedos-urso.webp',          11, true)
on conflict (slug) do nothing;
