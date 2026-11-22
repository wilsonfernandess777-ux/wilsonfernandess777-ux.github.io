// MOVA · servidor local para ver o site já construído (dist/). Só Node 18+.
// Uso: npm run build && npm run preview   →   http://localhost:8080
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const port = Number(process.env.PORT) || 8080;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon'
};

// A mesma política de conteúdo do /admin/* que o Netlify aplica (lida do netlify.toml), para o teste local apanhar violações.
const toml = existsSync(join(dist, '..', 'netlify.toml')) ? readFileSync(join(dist, '..', 'netlify.toml'), 'utf8') : '';
const adminCsp = (/for = "\/admin\/\*"[\s\S]*?Content-Security-Policy = "([^"]+)"/.exec(toml) || [])[1] || '';

if (!existsSync(dist)) {
  console.error('A pasta dist/ não existe. Corre primeiro: npm run build');
  process.exit(1);
}

createServer((req, res) => {
  let path = decodeURIComponent((req.url || '/').split('?')[0]);
  if (path === '/') path = '/Main.dc.html'; // igual ao redirecionamento do netlify.toml
  if (path === '/admin') { res.writeHead(301, { Location: '/admin/' }); return res.end(); }
  if (path.endsWith('/')) path += 'index.html';
  // Igual aos "pretty URLs" do Netlify: /entrar serve entrar.html
  if (!extname(path) && existsSync(join(dist, path + '.html'))) path += '.html';
  const file = normalize(join(dist, path));
  if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Não encontrado');
  }
  const headers = { 'Content-Type': types[extname(file)] || 'application/octet-stream' };
  if (adminCsp && path.startsWith('/admin/')) headers['Content-Security-Policy'] = adminCsp;
  res.writeHead(200, headers);
  res.end(readFileSync(file));
}).listen(port, () => console.log('MOVA em http://localhost:' + port));
