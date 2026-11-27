// MOVA · servidor local para ver o site já construído (dist/). Só Node 18+.
// Uso: npm run build && npm run preview   →   http://localhost:8080
import { createHash } from 'node:crypto';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { createServer } from 'node:http';
import { createSecureServer } from 'node:http2';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = process.env.DIST ? resolve(process.env.DIST) : resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const delay = Number(process.env.LATENCY_MS) || 0; // atraso por pedido, só para medir o carregamento
const port = Number(process.env.PORT) || 8080;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json'
};

// Os mesmos cabeçalhos que o Netlify aplica (lidos do netlify.toml): política de conteúdo do /admin/*, cache de /a/ e /c/, etc.
const toml = existsSync(join(dist, '..', 'netlify.toml')) ? readFileSync(join(dist, '..', 'netlify.toml'), 'utf8') : '';
const rules = [];
for (const m of toml.matchAll(/\[\[headers\]\]\s*for = "([^"]+)"\s*\[headers\.values\]([\s\S]*?)(?=\n\[\[|\s*$)/g)) {
  const values = {};
  for (const l of m[2].matchAll(/^\s*([A-Za-z-]+)\s*=\s*"([^"]*)"/gm)) values[l[1]] = l[2];
  rules.push({ re: new RegExp('^' + m[1].replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'), values });
}

if (!existsSync(dist)) {
  console.error('A pasta dist/ não existe. Corre primeiro: npm run build');
  process.exit(1);
}

const handler = (req, res) => {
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
  let body = readFileSync(file);
  const headers = { 'Content-Type': types[extname(file)] || 'application/octet-stream' };
  for (const r of rules) if (r.re.test(path)) Object.assign(headers, r.values);
  headers.ETag = '"' + createHash('sha1').update(body).digest('hex').slice(0, 16) + '"';
  // Compressão como no Netlify (texto: brotli ou gzip)
  if (/^(text\/|application\/json)/.test(headers['Content-Type']) && body.length > 800) {
    const ae = String(req.headers['accept-encoding'] || '');
    if (/\bbr\b/.test(ae)) { body = brotliCompressSync(body); headers['Content-Encoding'] = 'br'; }
    else if (/\bgzip\b/.test(ae)) { body = gzipSync(body); headers['Content-Encoding'] = 'gzip'; }
    headers.Vary = 'Accept-Encoding';
  }
  if (!headers['Cache-Control']) headers['Cache-Control'] = 'public, max-age=0, must-revalidate'; // predefinição do Netlify
  const send = () => {
    if (req.headers['if-none-match'] === headers.ETag) { res.writeHead(304, headers); return res.end(); }
    res.writeHead(200, headers);
    res.end(body);
  };
  if (delay) setTimeout(send, delay); else send();
};
// Com TLS_KEY e TLS_CERT serve em HTTPS/HTTP2 (como o Netlify), útil para medir o carregamento. Por defeito, HTTP simples.
const tls = process.env.TLS_KEY && process.env.TLS_CERT;
const server = tls
  ? createSecureServer({ key: readFileSync(process.env.TLS_KEY), cert: readFileSync(process.env.TLS_CERT), allowHTTP1: true }, handler)
  : createServer(handler);
server.listen(port, () => console.log('MOVA em ' + (tls ? 'https' : 'http') + '://localhost:' + port));
