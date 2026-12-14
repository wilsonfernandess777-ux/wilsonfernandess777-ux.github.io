// MOVA · build do site para o GitHub Pages (e para o Netlify e uso local).
// Sem dependências: só Node 18+.
//
// O que faz:
//   1. Lê SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY do ambiente (chaves PÚBLICAS, protegidas por RLS).
//   2. Recusa chaves secretas (sb_secret_… ou JWT com role "service_role").
//   3. Copia site/ para dist/ e gera dist/config.js com o URL e a chave pública.
//   4. Verifica a integridade do site (ficheiros e ligações). Se algo falhar, o build falha
//      e nada é publicado, ficando no ar a última versão boa.
//   5. Velocidade: dá a cada script, estilo e componente um nome com "impressão digital" (hash do conteúdo,
//      em /a/ e /c/), para o navegador os guardar por muito tempo; escreve nas páginas as ligações a esses
//      nomes; e pré-carrega o motor e os componentes em paralelo com os dados (ver README, "Velocidade").
//   6. GitHub Pages: não lê o netlify.toml (sem redirecionamentos nem cabeçalhos). Por isso o build gera
//      index.html (o ecrã Início) e põe no /admin, dentro da própria página, a política de conteúdo.

import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'site');
const out = join(root, 'dist');

const fail = (msg) => {
  console.error('\n✖ Build cancelado: ' + msg + '\n');
  process.exit(1);
};

// ---------------------------------------------------------------- 1. configuração pública
// Ordem: variáveis de ambiente (têm prioridade) e, se faltarem, o ficheiro supabase.public.json.
// Esse ficheiro só tem valores PÚBLICOS (URL do projeto e chave publicável), feitos para viajar no
// código do site; a segurança dos dados está nas políticas RLS, não no segredo destes valores.
let filePublic = {};
const publicFile = join(root, 'supabase.public.json');
if (existsSync(publicFile)) {
  try {
    filePublic = JSON.parse(readFileSync(publicFile, 'utf8'));
  } catch {
    fail('supabase.public.json não é um JSON válido.');
  }
}
const url = (process.env.SUPABASE_URL || filePublic.supabaseUrl || '').trim().replace(/\/+$/, '');
const key = (process.env.SUPABASE_PUBLISHABLE_KEY || filePublic.supabasePublishableKey || '').trim();

if (!url || !key) {
  fail('faltam o URL e a chave pública do Supabase (variáveis SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY, ou o ficheiro supabase.public.json; ver README.md).');
}
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) {
  fail('SUPABASE_URL tem de ter o formato https://<projeto>.supabase.co');
}

// ---------------------------------------------------------------- 2. nunca chaves secretas
function jwtRole(token) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')).role || null;
  } catch {
    return null;
  }
}
if (key.startsWith('sb_secret_') || jwtRole(key) === 'service_role') {
  fail('SUPABASE_PUBLISHABLE_KEY parece uma chave SECRETA. Só a chave pública (sb_publishable_… ou anon) pode ir para o site.');
}
if (!key.startsWith('sb_publishable_') && jwtRole(key) !== 'anon') {
  fail('SUPABASE_PUBLISHABLE_KEY não parece uma chave pública do Supabase (sb_publishable_… ou JWT com role "anon").');
}

// ---------------------------------------------------------------- 3. copiar e gerar config.js
if (!existsSync(src)) fail('a pasta site/ não existe.');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(src, out, { recursive: true });

writeFileSync(
  join(out, 'config.js'),
  '/* Gerado por scripts/build.mjs. Só contém valores públicos. */\n' +
    'window.MOVA_CONFIG = Object.freeze(' + JSON.stringify({ supabaseUrl: url, supabaseKey: key }) + ');\n'
);

// ---------------------------------------------------------------- 4. verificações
const walk = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const files = walk(out);
const rel = (p) => relative(out, p).split('\\').join('/');
const problems = [];

for (const f of ['Main.dc.html', 'support.js', 'mova-data.js', 'config.js', 'admin/index.html', 'admin/admin.js', 'admin/modules.js', 'admin/admin.css',
  'brand/mova-logo.webp', 'brand/mova-mark.webp', 'brand/mova-logo-360.webp', 'brand/mova-mark-200.webp', 'brand/favicon-64.png', 'favicon.ico', 'apple-touch-icon.png',
  'entrar.html', 'entrar.js', 'customer-guard.js', 'finalizar.html', 'finalizar.js', 'mova-sound.js', 'favoritos.html', 'favoritos.js', 'ajuda.html', 'ajuda.js', 'notificacoes.html', 'notificacoes.js', 'entrega.html', 'entrega.js', 'email.html', 'email.js', 'avaliar.html', 'avaliar.js', 'mova-ask.js', 'admin/clientes.js', 'admin/notificacoes.js', 'admin/automaticos.js', 'admin/avisos.js', 'admin/gateway.js', 'admin/legal.js', 'legal.html', 'legal.js', 'admin/aparencia.js', 'admin/avaliacoes.js', 'admin/frete.js', 'admin/ia.js', 'admin/relatorios.js',
  'mova-push.js', 'mova-festas.js', 'mova-theme.js', 'sw.js', 'OneSignalSDKWorker.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', '404.html']) {
  if (!existsSync(join(out, f))) problems.push('ficheiro em falta: ' + f);
}

// Todos os ecrãs do cliente têm de ter a guarda de sessão (levam ao /entrar quem não tem conta iniciada).
for (const s of ['Main', 'Restaurante', 'Produto', 'Carrinho', 'Categorias', 'Pedidos', 'Perfil']) {
  const p = join(out, s + '.dc.html');
  if (existsSync(p) && !readFileSync(p, 'utf8').includes('/customer-guard.js')) problems.push(s + '.dc.html não tem a guarda de sessão (/customer-guard.js)');
}

// A página de finalização de compra também exige sessão e carrega os dados reais.
{
  const p = join(out, 'finalizar.html');
  if (existsSync(p)) {
    const t = readFileSync(p, 'utf8');
    if (!t.includes('/customer-guard.js')) problems.push('finalizar.html não tem a guarda de sessão (/customer-guard.js)');
    if (!t.includes('/mova-data.js')) problems.push('finalizar.html não carrega /mova-data.js');
  }
}

// Imagens do logótipo e ícones referenciados nas páginas têm de existir.
for (const p of files.filter((x) => /\.html$/.test(x))) {
  const text = readFileSync(p, 'utf8');
  for (const m of text.matchAll(/(?:src|href)="(\/(?:brand\/[A-Za-z0-9._-]+|favicon\.ico|apple-touch-icon\.png))"/g)) {
    if (!existsSync(join(out, m[1].slice(1)))) problems.push(rel(p) + ' referencia ' + m[1] + ', que não existe');
  }
}

// Componentes e ecrãs referenciados têm de existir.
for (const p of files.filter((x) => x.endsWith('.dc.html'))) {
  const text = readFileSync(p, 'utf8');
  for (const m of text.matchAll(/<dc-import\s+name="([A-Za-z0-9_-]+)"/g)) {
    if (!existsSync(join(out, m[1] + '.dc.html'))) problems.push(rel(p) + ' importa ' + m[1] + '.dc.html, que não existe');
  }
  for (const m of text.matchAll(/href="([A-Za-z0-9_-]+\.dc\.html)"/g)) {
    if (!existsSync(join(out, m[1]))) problems.push(rel(p) + ' liga a ' + m[1] + ', que não existe');
  }
}

// Nenhum segredo no que vai para a internet (a única chave permitida é a pública).
const secretPatterns = [/sb_secret_[A-Za-z0-9_-]{10,}/, /service_role/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/];
for (const p of files.filter((x) => /\.(html|js|css|json|txt|md)$/.test(x))) {
  if (rel(p) === 'support.js') continue; // runtime de terceiros
  const text = readFileSync(p, 'utf8');
  for (const re of secretPatterns) {
    if (re.test(text)) problems.push('possível segredo (' + re + ') em ' + rel(p));
  }
  for (const m of text.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g)) {
    if (jwtRole(m[0]) === 'service_role') problems.push('JWT service_role em ' + rel(p));
  }
}

if (problems.length) fail('\n  - ' + problems.join('\n  - '));

// ---------------------------------------------------------------- 5. velocidade
// Os ficheiros originais ficam onde estão (nada deixa de funcionar); as páginas passam a usar cópias com o
// hash no nome, que o Netlify serve com cache de 1 ano (netlify.toml). Quando o conteúdo muda, o nome muda.
// (MOVA_SPEED=off salta este passo: serve só para comparar a velocidade antes/depois.)
if (process.env.MOVA_SPEED !== 'off') {
  const sha = (data) => createHash('sha1').update(data).digest('hex').slice(0, 10);
  const publish = (folder, base, ext, data) => {
    mkdirSync(join(out, folder), { recursive: true });
    const name = folder + '/' + base + '.' + sha(data) + ext;
    writeFileSync(join(out, name), data);
    return '/' + name;
  };
  const speed = [];
  const fp = {}; // '/support.js' -> '/a/support.<hash>.js'

  // 5a. O motor (support.js, o maior) e o estilo ficam em ficheiros com hash. Os scripts pequenos do site
  // (configuração, guarda, dados, entrar, finalizar) vão DENTRO da página: poupam um pedido à rede antes de
  // os dados começarem a ser pedidos. O mova-data.js aponta para o motor já com o nome com hash.
  fp['/support.js'] = publish('a', 'support', '.js', readFileSync(join(out, 'support.js')));
  fp['/mova.css'] = publish('a', 'mova', '.css', readFileSync(join(out, 'mova.css')));
  const inl = {};
  for (const f of ['config.js', 'customer-guard.js', 'mova-data.js', 'mova-sound.js', 'entrar.js', 'finalizar.js', 'favoritos.js', 'ajuda.js', 'mova-push.js', 'mova-ask.js', 'notificacoes.js', 'entrega.js', 'email.js', 'avaliar.js', 'mova-festas.js', 'mova-theme.js']) {
    if (!existsSync(join(out, f))) { speed.push('ficheiro em falta: ' + f); continue; }
    let code = readFileSync(join(out, f), 'utf8');
    if (f === 'mova-data.js') {
      if (!code.includes("'/support.js'")) speed.push("mova-data.js já não tem a referência '/support.js' (o build precisa dela para a versão com hash)");
      code = code.replace("'/support.js'", "'" + fp['/support.js'] + "'");
    }
    if (/<\/script|<!--/i.test(code)) speed.push(f + ' contém "</script" ou "<!--", que não podem ir dentro de uma página');
    if (code.length > 60000) speed.push(f + ' é grande demais para ir dentro da página');
    inl['/' + f] = code;
  }

  // 5b. Componentes (os ficheiros importados com <dc-import>).
  const importsOf = (text) => [...text.matchAll(/<dc-import\b[^>]*?\bname="([A-Za-z0-9_-]+)"/g)].map((m) => m[1]);
  const dcRoot = files.filter((f) => f.endsWith('.dc.html') && dirname(f) === out);
  const textOf = (name) => readFileSync(join(out, name + '.dc.html'), 'utf8');
  const baseName = (f) => f.slice(dirname(f).length + 1).replace(/\.dc\.html$/, '');
  const comps = new Set();
  for (const f of dcRoot) for (const n of importsOf(readFileSync(f, 'utf8'))) comps.add(n);
  const compUrl = {};
  for (const n of comps) {
    if (!existsSync(join(out, n + '.dc.html'))) continue; // já denunciado no passo 4
    compUrl[n] = publish('c', n, '.dc.html', readFileSync(join(out, n + '.dc.html')));
  }
  const closure = (text) => {
    const seen = new Set();
    const todo = importsOf(text);
    while (todo.length) {
      const n = todo.pop();
      if (seen.has(n) || !compUrl[n]) continue;
      seen.add(n);
      todo.push(...importsOf(textOf(n)));
    }
    return [...seen].sort();
  };

  // O motor deixa de voltar a descarregar a própria página (o que só serve para corrigir atributos em
  // maiúsculas que o navegador põe em minúsculas). Por isso os <dc-import> não podem ter atributos com maiúsculas.
  for (const f of dcRoot) {
    for (const tag of readFileSync(f, 'utf8').matchAll(/<dc-import\b[^>]*>/g)) {
      const bad = [...tag[0].matchAll(/\s([A-Za-z][\w-]*)=/g)].map((m) => m[1]).filter((a) => /[A-Z]/.test(a));
      if (bad.length) speed.push(rel(f) + ': <dc-import> com atributo em maiúsculas (' + bad.join(', ') + '). Escreve-o em minúsculas e lê as duas formas no componente.');
    }
  }

  // 5c. Páginas: ligações com hash + pré-carregamento (só nas páginas do cliente; o /admin fica como está).
  const isComponent = (f) => f.endsWith('.dc.html') && dirname(f) === out && comps.has(baseName(f));
  const pages = files.filter((f) => f.endsWith('.html') && !rel(f).startsWith('admin/') && !isComponent(f));
  for (const f of pages) {
    let t = readFileSync(f, 'utf8');
    const isScreen = t.includes('<x-dc>');
    const usesDb = /<script src="\/(?:mova-data|entrar)\.js"/.test(t);
    t = t.replace(/<script src="(\/[A-Za-z0-9._-]+\.js)"([^>]*)><\/script>/g, (m, u, attrs) => (inl[u] !== undefined ? '<script' + attrs + '>' + inl[u] + '</script>' : m));
    t = t.replace(/\b(src|href)="(\/[A-Za-z0-9._-]+\.(?:js|css))"/g, (m, a, u) => (fp[u] ? a + '="' + fp[u] + '"' : m));
    // O estilo vai para o fim do <head>: os scripts da página correm primeiro e começam já a pedir os dados.
    const cssTag = '<link rel="stylesheet" href="' + fp['/mova.css'] + '">';
    if (t.includes('</head>') && t.includes(cssTag)) t = t.replace(cssTag + '\n', '').replace(cssTag, '').replace('</head>', cssTag + '\n</head>');
    // Modo leve: Android (ou «poupar dados»/rede lenta) ganha a classe «lite» antes do primeiro desenho (ver «modo leve» em mova.css).
    let tags = '<script>(function(){try{var d=document.documentElement,n=navigator,c=n.connection||{},o=null;try{o=localStorage.getItem("mova.lite")}catch(e){}var low=/Android/i.test(n.userAgent||"")||c.saveData===true||/(^|-)(2g|3g)$/.test(c.effectiveType||"");if(o==="1"||(o!=="0"&&low)){d.classList.add("lite")}}catch(e){}})()</script>\n';
    if (usesDb) tags += '<link rel="preconnect" href="' + url + '" crossorigin>\n';
    if (isScreen) {
      const need = closure(t);
      tags += '<link rel="preload" href="' + fp['/support.js'] + '" as="script">\n';
      tags += '<link rel="preload" href="/brand/mova-logo-360.webp" as="image">\n';
      for (const n of need) tags += '<link rel="preload" href="' + compUrl[n] + '" as="fetch" crossorigin>\n';
      const map = {};
      for (const n of need) map['./' + n + '.dc.html'] = compUrl[n];
      tags += '<script>window.__resources=' + JSON.stringify(map) + ';</script>\n';
    }
    if (tags) {
      if (!/<meta charset="utf-8">/i.test(t)) { speed.push(rel(f) + ' não tem <meta charset="utf-8"> (o build põe aí o pré-carregamento)'); continue; }
      t = t.replace(/(<meta charset="utf-8">\s*)/i, (m) => m + tags);
    }
    writeFileSync(f, t);
  }

  // 5d. Verificação: nada ficou a apontar para os nomes antigos e tudo o que foi referido existe.
  for (const f of pages) {
    const t = readFileSync(f, 'utf8');
    for (const m of t.matchAll(/\b(?:src|href)="(\/[A-Za-z0-9._-]+\.(?:js|css))"/g)) {
      if (fp[m[1]] || inl[m[1]] !== undefined) speed.push(rel(f) + ' ainda usa ' + m[1] + ' como ficheiro à parte');
    }
    for (const m of t.matchAll(/\b(?:src|href)="(\/[ac]\/[A-Za-z0-9._-]+)"/g)) {
      if (!existsSync(join(out, m[1].slice(1)))) speed.push(rel(f) + ' referencia ' + m[1] + ', que não existe');
    }
  }
  if (speed.length) fail('\n  - ' + speed.join('\n  - '));
  files.push(...walk(out).filter((x) => !files.includes(x)));
}

// ---------------------------------------------------------------- 5b. Endereço do site, partilha (WhatsApp) e motores de busca
// O endereço público vem, por ordem: da variável SITE_URL; do ficheiro site/CNAME (o domínio próprio, ex.: www.lojasmova.com);
// ou, enquanto não houver domínio, do GitHub Pages. Assim, quando o domínio estiver ligado, basta criar o ficheiro site/CNAME
// e tudo (canonical, cartão de partilha, sitemap, robots) passa para o domínio novo sozinho.
const cnameFile = join(src, 'CNAME');
const cname = existsSync(cnameFile) ? readFileSync(cnameFile, 'utf8').trim().toLowerCase() : '';
if (cname && !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(cname)) fail('site/CNAME tem de ter só o domínio (por exemplo www.lojasmova.com), sem https:// nem barras.');
const siteUrl = (process.env.SITE_URL || (cname ? 'https://' + cname : 'https://wilsonfernandess777-ux.github.io')).trim().replace(/\/+$/, '');
if (!/^https:\/\/[a-z0-9.-]+$/.test(siteUrl)) fail('SITE_URL tem de ter o formato https://dominio (sem barra final).');
if (cname) writeFileSync(join(out, 'CNAME'), cname + '\n');
{
  const T = 'MOVA — Tudo perto. Tudo chega.';
  const D = 'Compra restaurantes, supermercado, farmácia, tecnologia e muito mais no Huambo. Pagas com Multicaixa e recebes em casa.';
  const og = (url) => '<meta name="description" content="' + D + '">\n' + (url ? '<link rel="canonical" href="' + url + '">\n' : '') +
    '<meta property="og:type" content="website"><meta property="og:site_name" content="MOVA"><meta property="og:locale" content="pt_AO">\n' +
    '<meta property="og:title" content="' + T + '"><meta property="og:description" content="' + D + '">\n' + (url ? '<meta property="og:url" content="' + url + '">\n' : '') +
    '<meta property="og:image" content="' + siteUrl + '/brand/og-mova.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">\n' +
    '<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="' + T + '"><meta name="twitter:description" content="' + D + '"><meta name="twitter:image" content="' + siteUrl + '/brand/og-mova.jpg">\n';
  // Páginas públicas. As de loja, produto e categoria são dinâmicas (o conteúdo vem do endereço ?…), por isso levam o cartão geral e nenhum canonical.
  const pub = { 'Main.dc.html': siteUrl + '/', 'Restaurante.dc.html': '', 'Produto.dc.html': '', 'Categorias.dc.html': '' };
  for (const [name, url] of Object.entries(pub)) {
    const f = join(out, name);
    if (!existsSync(f)) continue;
    let t = readFileSync(f, 'utf8');
    if (t.includes('property="og:title"') || !/<meta name="theme-color"[^>]*>/.test(t)) continue;
    t = t.replace(/(<meta name="theme-color"[^>]*>\s*)/, (m) => m + og(url));
    writeFileSync(f, t);
  }
  writeFileSync(join(out, 'robots.txt'), 'User-agent: *\nAllow: /\n\nSitemap: ' + siteUrl + '/sitemap.xml\n');
  const urls = ['/', '/ajuda.html', '/legal.html'].filter((u) => u === '/' || existsSync(join(out, u.slice(1))));
  writeFileSync(join(out, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((u) => '  <url><loc>' + siteUrl + u + '</loc></url>').join('\n') + '\n</urlset>\n');
  files.push(...walk(out).filter((x) => !files.includes(x)));
  console.log('  endereço público: ' + siteUrl + (cname ? ' (domínio próprio, site/CNAME)' : ' (GitHub Pages; ainda sem domínio próprio)'));
}

// ---------------------------------------------------------------- 6. GitHub Pages
// 6a. A raiz "/" mostra o ecrã Início. No Netlify isto era um redirecionamento (netlify.toml); no GitHub Pages
// tem de existir o ficheiro index.html. É uma cópia exata de Main.dc.html já otimizada (os componentes e
// ficheiros com hash são referenciados por caminhos a partir da raiz, por isso funciona igual).
{
  const home = join(out, 'Main.dc.html');
  if (!existsSync(home)) fail('Main.dc.html não existe, por isso não é possível gerar index.html.');
  writeFileSync(join(out, 'index.html'), readFileSync(home));
}

// 6b. Painel /admin sem cabeçalhos: o GitHub Pages não deixa definir cabeçalhos, por isso a política de conteúdo
// (só scripts do próprio site e ligações ao Supabase) vai dentro da página. Fica igual à do netlify.toml, menos
// "frame-ancestors" (que só existe como cabeçalho; o admin.js esconde o painel se for aberto dentro de outro site).
{
  const adminPage = join(out, 'admin', 'index.html');
  const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; " +
    "img-src 'self' data: blob: https://*.supabase.co https://images.unsplash.com; connect-src 'self' https://*.supabase.co; base-uri 'self'; form-action 'self'";
  let t = readFileSync(adminPage, 'utf8');
  if (!/<meta charset="utf-8">/i.test(t)) fail('admin/index.html não tem <meta charset="utf-8">, onde o build põe a política de conteúdo.');
  if (!t.includes('http-equiv="Content-Security-Policy"')) {
    t = t.replace(/(<meta charset="utf-8">\s*)/i, (m) => m + '<meta http-equiv="Content-Security-Policy" content="' + csp + '">\n');
    writeFileSync(adminPage, t);
  }
  files.push(...walk(out).filter((x) => !files.includes(x)));
}

console.log('✔ Build concluído: ' + files.length + ' ficheiros em dist/ (' + relative(root, out) + ')');
