// MOVA · build do site para o Netlify (e para uso local).
// Sem dependências: só Node 18+.
//
// O que faz:
//   1. Lê SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY do ambiente (chaves PÚBLICAS, protegidas por RLS).
//   2. Recusa chaves secretas (sb_secret_… ou JWT com role "service_role").
//   3. Copia site/ para dist/ e gera dist/config.js com o URL e a chave pública.
//   4. Verifica a integridade do site (ficheiros e ligações). Se algo falhar, o build falha
//      e o Netlify não publica, ficando no ar a última versão boa.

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

const walk = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const files = walk(out);
const htmlFiles = files.filter((file) => file.endsWith('.html'));
for (const file of htmlFiles) {
  const html = readFileSync(file, 'utf8');
  writeFileSync(file, html.replace(/<head\b[^>]*>/i, '$&\n<link rel="stylesheet" href="/netlify-badge.css">'));
}

// ---------------------------------------------------------------- 4. verificações
const rel = (p) => relative(out, p).split('\\').join('/');
const problems = [];

for (const f of ['Main.dc.html', 'support.js', 'mova-data.js', 'config.js', 'admin/index.html', 'admin/admin.js', 'admin/modules.js', 'admin/admin.css',
  'brand/mova-logo.webp', 'brand/mova-mark.webp', 'brand/favicon-64.png', 'favicon.ico', 'apple-touch-icon.png',
  'entrar.html', 'entrar.js', 'customer-guard.js', 'finalizar.html', 'finalizar.js']) {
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
for (const p of htmlFiles) {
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

console.log('✔ Build concluído: ' + files.length + ' ficheiros em dist/ (' + relative(root, out) + ')');
