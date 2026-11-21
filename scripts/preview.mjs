// MOVA · servidor local para ver o site já construído (dist/). Só Node 18+.
// Uso: npm run build && npm run preview   →   http://localhost:8080
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const port = Number(process.env.PORT) || 8080;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp'
};

if (!existsSync(dist)) {
  console.error('A pasta dist/ não existe. Corre primeiro: npm run build');
  process.exit(1);
}

createServer((req, res) => {
  let path;
  try {
    path = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Endereço inválido');
  }
  if (path.includes('\0')) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Endereço inválido');
  }
  if (path === '/') path = '/Main.dc.html'; // igual ao redirecionamento do netlify.toml
  if (path === '/admin') { res.writeHead(301, { Location: '/admin/' }); return res.end(); }
  if (path.endsWith('/')) path += 'index.html';
  const file = join(dist, path);
  const withinDist = relative(dist, file);
  if (withinDist === '..' || withinDist.startsWith('..' + sep) || isAbsolute(withinDist)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Não encontrado');
  }
  let content;
  try {
    if (!statSync(file).isFile()) throw new Error('Não é um ficheiro');
    content = readFileSync(file);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Não encontrado');
  }
  res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' });
  res.end(content);
}).listen(port, () => console.log('MOVA em http://localhost:' + port));
