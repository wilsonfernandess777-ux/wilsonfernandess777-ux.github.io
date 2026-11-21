/* MOVA — conteúdo de exemplo (Huambo).
   Tudo o que o cliente vê — categorias, banners, lojas, produtos, promoções, carrinho e pedidos —
   vem deste único objeto. Nenhum ecrã tem conteúdo fixo: na etapa do painel administrativo,
   este ficheiro é substituído por dados vindos da base de dados, sem mexer nos ecrãs. */
window.MOVA = (function () {
  function kz(n) { return 'Kz ' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function num(n) { return String(n).replace('.', ','); }

  var tones = {
    grill:   'linear-gradient(140deg,#4A210C 0%,#A8531A 55%,#F0A04B 100%)',
    pizza:   'linear-gradient(140deg,#5C130C 0%,#C23B22 55%,#F4A261 100%)',
    stew:    'linear-gradient(140deg,#4D2410 0%,#9A4A1C 55%,#DDA15E 100%)',
    fresh:   'linear-gradient(140deg,#143D2A 0%,#2F7D52 55%,#9ACD8E 100%)',
    pharma:  'linear-gradient(140deg,#10425A 0%,#2380A0 55%,#8ACDDE 100%)',
    tech:    'linear-gradient(140deg,#180D32 0%,#3C1C96 55%,#7C55EE 100%)',
    fashion: 'linear-gradient(140deg,#561A41 0%,#A93F77 55%,#F0A6C6 100%)',
    beauty:  'linear-gradient(140deg,#4B2160 0%,#8E4DB8 55%,#DDB3F0 100%)',
    home:    'linear-gradient(140deg,#2E2748 0%,#5F5784 55%,#B8B0D8 100%)',
    drink:   'linear-gradient(140deg,#6E1522 0%,#BF3547 55%,#F5A0A6 100%)',
    bakery:  'linear-gradient(140deg,#6B4318 0%,#C98F3F 55%,#F5D79A 100%)',
    night:   'linear-gradient(140deg,#180D32 0%,#2E1A63 55%,#5A3FA8 100%)'
  };

  var categories = [
    { id: 'restaurantes',  label: 'Restaurantes',  glyph: 'utensils', tone: 'grill' },
    { id: 'supermercados', label: 'Supermercados', glyph: 'basket',   tone: 'fresh' },
    { id: 'farmacias',     label: 'Farmácias',     glyph: 'cross',    tone: 'pharma' },
    { id: 'eletronicos',   label: 'Eletrónicos',   glyph: 'phone',    tone: 'tech' },
    { id: 'moda',          label: 'Moda',          glyph: 'shirt',    tone: 'fashion' },
    { id: 'beleza',        label: 'Beleza',        glyph: 'sparkle',  tone: 'beauty' },
    { id: 'casa',          label: 'Casa',          glyph: 'sofa',     tone: 'home' },
    { id: 'bebidas',       label: 'Bebidas',       glyph: 'cup',      tone: 'drink' },
    { id: 'padarias',      label: 'Padarias',      glyph: 'bread',    tone: 'bakery' },
    { id: 'outros',        label: 'Outros',        glyph: 'dots',     tone: 'night' }
  ];

  var banners = [
    { id: 'bn1', title: 'Os teus favoritos estão mais perto.', text: 'Encontra tudo o que precisas num só lugar.', cta: 'Explorar', tone: 'grill', glyph: 'burger', img: '' },
    { id: 'bn2', title: 'Do mercado à tua porta.', text: 'As compras do dia, entregues no Huambo.', cta: 'Ver supermercados', tone: 'fresh', glyph: 'basket', img: '' },
    { id: 'bn3', title: 'Farmácia sem sair de casa.', text: 'Medicamentos e cuidados, ao teu ritmo.', cta: 'Ver farmácias', tone: 'pharma', glyph: 'cross', img: '' }
  ];

  var stores = [
    { id: 'burger-house',   name: 'Burger House',       initials: 'BH', cat: 'restaurantes',  kind: 'Hambúrgueres',     tone: 'grill',  glyph: 'burger',  rating: 4.8, reviews: '1,2 mil', eta: '25–35 min', fee: 0,    distance: '1,2 km', hours: 'Aberto até às 23:00', verified: true,  popular: true,  recommended: true,  desc: 'Os melhores hambúrgueres da cidade, grelhados na hora.' },
    { id: 'pizza-lovers',   name: 'Pizza Lovers',       initials: 'PL', cat: 'restaurantes',  kind: 'Pizzaria',         tone: 'pizza',  glyph: 'pizza',   rating: 4.7, reviews: '860',     eta: '30–40 min', fee: 500,  distance: '2,1 km', hours: 'Aberto até às 22:30', verified: true,  popular: true,  recommended: false, desc: 'Massa fina, forno a lenha e ingredientes frescos.' },
    { id: 'sabor-de-casa',  name: 'Sabor de Casa',      initials: 'SC', cat: 'restaurantes',  kind: 'Cozinha angolana', tone: 'stew',   glyph: 'bowl',    rating: 4.9, reviews: '640',     eta: '35–45 min', fee: 700,  distance: '2,8 km', hours: 'Aberto até às 21:00', verified: true,  popular: true,  recommended: true,  desc: 'Pratos tradicionais feitos como em casa.' },
    { id: 'mercado-ideal',  name: 'Supermercado Ideal', initials: 'SI', cat: 'supermercados', kind: 'Supermercado',     tone: 'fresh',  glyph: 'basket',  rating: 4.6, reviews: '1,5 mil', eta: '40–55 min', fee: 1000, distance: '3,0 km', hours: 'Aberto até às 20:00', verified: true,  popular: false, recommended: true,  desc: 'Compras do dia a dia, frescos e mercearia.' },
    { id: 'farmacia-saude', name: 'Farmácia Saúde+',    initials: 'F+', cat: 'farmacias',     kind: 'Farmácia',         tone: 'pharma', glyph: 'cross',   rating: 4.8, reviews: '420',     eta: '20–30 min', fee: 800,  distance: '1,6 km', hours: 'Aberto 24 horas',     verified: true,  popular: false, recommended: true,  desc: 'Medicamentos, higiene e cuidados de saúde.' },
    { id: 'padaria-central',name: 'Padaria Central',    initials: 'PC', cat: 'padarias',      kind: 'Padaria',          tone: 'bakery', glyph: 'bread',   rating: 4.7, reviews: '510',     eta: '15–25 min', fee: 0,    distance: '0,9 km', hours: 'Aberto até às 19:00', verified: false, popular: false, recommended: false, desc: 'Pão fresco e bolos feitos todas as manhãs.' },
    { id: 'tech-huambo',    name: 'Tech Huambo',        initials: 'TH', cat: 'eletronicos',   kind: 'Eletrónicos',      tone: 'tech',   glyph: 'phone',   rating: 4.5, reviews: '230',     eta: '45–60 min', fee: 1500, distance: '3,4 km', hours: 'Aberto até às 18:00', verified: true,  popular: false, recommended: false, desc: 'Telemóveis, acessórios e pequenos eletrodomésticos.' },
    { id: 'bebidas-express',name: 'Bebidas Express',    initials: 'BE', cat: 'bebidas',       kind: 'Bebidas',          tone: 'drink',  glyph: 'cup',     rating: 4.6, reviews: '310',     eta: '20–30 min', fee: 600,  distance: '1,8 km', hours: 'Aberto até às 22:00', verified: false, popular: false, recommended: false, desc: 'Sumos, refrigerantes e águas, sempre geladas.' }
  ];

  var products = [
    { id: 'b1', store: 'burger-house', sec: 'Hambúrgueres',    name: 'Hambúrguer Clássico',  desc: 'Carne grelhada, queijo, alface, tomate e molho da casa.', price: 5000,  old: 0,     tone: 'grill',  glyph: 'burger',     popular: true,  featured: false, house: true },
    { id: 'b2', store: 'burger-house', sec: 'Hambúrgueres',    name: 'Hambúrguer Especial',  desc: 'Duas carnes, bacon crocante, cebola caramelizada e cheddar.', price: 6500, old: 0,   tone: 'grill',  glyph: 'burger',     popular: true,  featured: false, house: true },
    { id: 'b3', store: 'burger-house', sec: 'Hambúrgueres',    name: 'Frango Crocante',      desc: 'Peito de frango panado, maionese de ervas e picles.',     price: 5500,  old: 0,     tone: 'grill',  glyph: 'burger',     popular: false, featured: false, house: false },
    { id: 'b4', store: 'burger-house', sec: 'Combos',          name: 'Combo Clássico',       desc: 'Hambúrguer Clássico, batatas fritas e refrigerante.',     price: 7500,  old: 9000,  tone: 'grill',  glyph: 'burger',     popular: true,  featured: false, house: true },
    { id: 'b5', store: 'burger-house', sec: 'Combos',          name: 'Combo Especial',       desc: 'Hambúrguer Especial, batatas fritas e refrigerante.',     price: 9000,  old: 10500, tone: 'grill',  glyph: 'burger',     popular: false, featured: true,  house: false },
    { id: 'b6', store: 'burger-house', sec: 'Acompanhamentos', name: 'Batatas Fritas',       desc: 'Porção generosa, crocantes e bem temperadas.',            price: 2000,  old: 0,     tone: 'bakery', glyph: 'fries',      popular: true,  featured: false, house: false },
    { id: 'b7', store: 'burger-house', sec: 'Acompanhamentos', name: 'Anéis de Cebola',      desc: 'Panados e dourados, com molho agridoce.',                 price: 2200,  old: 0,     tone: 'bakery', glyph: 'bowl',       popular: false, featured: false, house: false },
    { id: 'b8', store: 'burger-house', sec: 'Bebidas',         name: 'Refrigerante',         desc: 'Lata de 33 cl, bem gelada.',                              price: 1500,  old: 0,     tone: 'drink',  glyph: 'cup',        popular: false, featured: false, house: false },
    { id: 'b9', store: 'burger-house', sec: 'Bebidas',         name: 'Sumo Natural',         desc: 'Laranja espremida na hora, 40 cl.',                       price: 1800,  old: 0,     tone: 'drink',  glyph: 'cup',        popular: false, featured: false, house: false },
    { id: 'p1', store: 'pizza-lovers', sec: 'Pizzas',          name: 'Pizza Margherita',     desc: 'Molho de tomate, mozzarella e manjericão fresco.',        price: 7000,  old: 0,     tone: 'pizza',  glyph: 'pizza',      popular: false, featured: true,  house: false },
    { id: 'p2', store: 'pizza-lovers', sec: 'Pizzas',          name: 'Pizza Calabresa',      desc: 'Chouriço calabresa, cebola e azeitonas.',                 price: 8500,  old: 0,     tone: 'pizza',  glyph: 'pizza',      popular: false, featured: false, house: false },
    { id: 's1', store: 'sabor-de-casa',sec: 'Pratos do dia',   name: 'Muamba de Galinha',    desc: 'Galinha estufada em molho de dendém, com funge e quiabos.', price: 6500, old: 0,    tone: 'stew',   glyph: 'bowl',       popular: true,  featured: false, house: false },
    { id: 's2', store: 'sabor-de-casa',sec: 'Pratos do dia',   name: 'Calulu de Peixe',      desc: 'Peixe seco e fresco com legumes e óleo de palma.',        price: 7500,  old: 0,     tone: 'stew',   glyph: 'bowl',       popular: false, featured: true,  house: false },
    { id: 'm1', store: 'mercado-ideal',sec: 'Bebidas',         name: 'Água Mineral 1,5 L',   desc: 'Água mineral natural.',                                   price: 1000,  old: 0,     tone: 'pharma', glyph: 'bottle',     popular: true,  featured: false, house: false },
    { id: 'm2', store: 'mercado-ideal',sec: 'Mercearia',       name: 'Arroz 5 kg',           desc: 'Arroz agulha de grão longo.',                             price: 6500,  old: 7200,  tone: 'fresh',  glyph: 'basket',     popular: false, featured: false, house: false },
    { id: 'f1', store: 'farmacia-saude',sec: 'Medicamentos',   name: 'Paracetamol 500 mg',   desc: 'Caixa com 20 comprimidos.',                               price: 2000,  old: 0,     tone: 'pharma', glyph: 'pill',       popular: true,  featured: false, house: false },
    { id: 'pd1',store: 'padaria-central',sec: 'Pão',           name: 'Pão Fresco (6 un.)',   desc: 'Pão do dia, acabado de cozer.',                           price: 800,   old: 0,     tone: 'bakery', glyph: 'bread',      popular: true,  featured: false, house: false },
    { id: 'pd2',store: 'padaria-central',sec: 'Bolos',         name: 'Bolo de Chocolate',    desc: 'Fatia generosa com cobertura de chocolate.',              price: 1500,  old: 0,     tone: 'bakery', glyph: 'bread',      popular: false, featured: true,  house: false },
    { id: 't1', store: 'tech-huambo',  sec: 'Áudio',           name: 'Auscultadores Bluetooth', desc: 'Sem fios, com microfone e 20 horas de bateria.',       price: 18500, old: 22000, tone: 'tech',   glyph: 'headphones', popular: false, featured: false, house: false },
    { id: 'bd1',store: 'bebidas-express',sec: 'Sumos',         name: 'Sumo de Maracujá 1 L', desc: 'Sumo natural, sem açúcar adicionado.',                    price: 1800,  old: 0,     tone: 'drink',  glyph: 'cup',        popular: false, featured: false, house: false }
  ];

  /* Opções adicionais do produto (quando existem) */
  var options = {
    b1: [
      { id: 'ponto',  title: 'Ponto da carne', note: 'Escolhe 1', required: true,  multi: false, items: [
        { id: 'mp', label: 'Mal passada', price: 0 }, { id: 'ap', label: 'Ao ponto', price: 0 }, { id: 'bp', label: 'Bem passada', price: 0 } ] },
      { id: 'extras', title: 'Extras',         note: 'Opcional',  required: false, multi: true,  items: [
        { id: 'qe', label: 'Queijo extra', price: 500 }, { id: 'bc', label: 'Bacon crocante', price: 800 }, { id: 'ov', label: 'Ovo estrelado', price: 400 } ] }
    ]
  };

  /* Carrinho multiloja: linhas ligadas a produtos de lojas diferentes */
  var cart = [
    { id: 'l1', pid: 'b1', qty: 1, unit: 5500, note: 'Sem cebola', summary: 'Ao ponto · Queijo extra' },
    { id: 'l2', pid: 'b6', qty: 2, unit: 2000, note: '',           summary: '' },
    { id: 'l3', pid: 'f1', qty: 1, unit: 2000, note: '',           summary: '' }
  ];

  var orders = {
    active: { id: 'MV-2048', store: 'burger-house', eta: '20–30 min', items: '1× Hambúrguer Clássico, 2× Batatas Fritas', total: 9500, step: 1,
      steps: [ { label: 'Pedido recebido', time: 'Hoje, 14:30' }, { label: 'Em preparação', time: 'Agora' }, { label: 'A caminho', time: '' }, { label: 'Entregue', time: '' } ] },
    past: [
      { id: 'MV-2031', store: 'pizza-lovers',   date: '12 nov', items: '1× Pizza Margherita, 1× Refrigerante', total: 8500, status: 'Entregue' },
      { id: 'MV-2007', store: 'mercado-ideal',  date: '03 nov', items: '3 artigos',                            total: 9200, status: 'Entregue' },
      { id: 'MV-1984', store: 'farmacia-saude', date: '28 out', items: '1× Paracetamol 500 mg',                total: 2800, status: 'Entregue' }
    ]
  };

  function byId(list, id) { for (var i = 0; i < list.length; i++) { if (list[i].id === id) { return list[i]; } } return null; }

  return {
    kz: kz,
    num: num,
    tones: tones,
    brand: { name: 'Mova', slogan: 'Tudo perto. Tudo chega.' },
    city: 'Huambo',
    user: { name: 'Ana Paula', phone: '+244 9XX XXX XXX', address: 'Cidade Alta, Huambo' },
    categories: categories,
    banners: banners,
    stores: stores,
    products: products,
    options: options,
    cart: cart,
    orders: orders,
    store: function (id) { return byId(stores, id); },
    product: function (id) { return byId(products, id); },
    category: function (id) { return byId(categories, id); },
    discount: function (p) { return p.old ? Math.round((1 - p.price / p.old) * 100) : 0; },
    cartCount: function () { var n = 0; for (var i = 0; i < cart.length; i++) { n += cart[i].qty; } return n; }
  };
})();
