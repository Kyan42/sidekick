// A static server for the integration preview. It serves only app/ and the
// bench's extension/ folder (never capture-test/private/), on 127.0.0.1.
//   node app/dev/serve.mjs [port]     then open http://localhost:5191/app/dev/integration.html
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const port = Number(process.argv[2] || process.env.PORT || 5191);
const ALLOWED = ['/app/', '/capture-test/extension/'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = decodeURIComponent(url.pathname);
  if (p === '/') {
    res.writeHead(302, { location: '/app/dev/integration.html' }).end();
    return;
  }
  const file = path.resolve(root, '.' + p);
  const ok = ALLOWED.some((a) => p.startsWith(a)) && file.startsWith(root + path.sep) && !p.includes('/node_modules/') && !p.includes('..');
  if (!ok) {
    res.writeHead(404).end('not found');
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`integration preview: http://localhost:${port}/app/dev/integration.html`));
