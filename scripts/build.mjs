// MOVA · build do site para o Netlify (e para uso local).
// Sem dependências: só Node 18+.
//
// O que faz:
//   1. Lê a configuração pública do ambiente; se estiver incompleta, publica sem ligação ao banco.
//   2. Recusa chaves secretas (sb_secret_… ou JWT com role "service_role").
//   3. Copia site/ para dist/ e gera dist/config.js com o URL e a chave pública.
//   4. Verifica a integridade do site (ficheiros e ligações). Se algo falhar, o build falha
//      e o Netlify não publica, ficando no ar a última versão boa.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { jwtRole, readPublicConfig } from './public-config.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'site');
const out = join(root, 'dist');

const fail = (msg) => {
  console.error('\n✖ Build cancelado: ' + msg + '\n');
  process.exit(1);
};

// ---------------------------------------------------------------- 1. configuração pública
let setup;
try {
  setup = readPublicConfig(process.env);
} catch (error) {
  fail(error.message);
}
if (setup.missing.length) {
  console.warn('⚠ Faltam as variáveis ' + setup.missing.join(' e ') + '. O site estático será publicado sem ligação ao Supabase; o painel administrativo permanece indisponível.');
}

// ---------------------------------------------------------------- 3. copiar e gerar config.js
if (!existsSync(src)) fail('a pasta site/ não existe.');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(src, out, { recursive: true });

writeFileSync(
  join(out, 'config.js'),
  '/* Gerado por scripts/build.mjs. Só contém valores públicos. */\n' +
    'window.MOVA_CONFIG = Object.freeze(' + JSON.stringify(setup.config) + ');\n'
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

for (const f of ['Main.dc.html', 'support.js', 'mova-data.js', 'config.js', 'admin/index.html', 'admin/admin.js', 'admin/admin.css']) {
  if (!existsSync(join(out, f))) problems.push('ficheiro em falta: ' + f);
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
