// Server for the research experiments. Localhost only. It serves app/ and the
// bench's extension/ folder (never capture-test/private/), and accepts
//   PUT /results/<name>.json
// which it writes into the research notes folder so the write-up can read it.
//   node app/dev/experiments/serve.mjs [port]
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const port = Number(process.argv[2] || process.env.PORT || 5192);
const OUT = path.join(root, 'research_notes', 'Sidekick security proactivity and privacy', 'experiments');
const ALLOWED = ['/app/', '/capture-test/extension/'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = decodeURIComponent(url.pathname);
  const m = /^\/results\/([a-z0-9-]+)\.json$/.exec(p);
  if (m && req.method === 'PUT') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    await mkdir(OUT, { recursive: true });
    await writeFile(path.join(OUT, `${m[1]}.json`), Buffer.concat(chunks));
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
    return;
  }
  if (m && req.method === 'GET') {
    try {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(await readFile(path.join(OUT, `${m[1]}.json`)));
    } catch {
      res.writeHead(404).end('not found');
    }
    return;
  }
  const file = path.resolve(root, '.' + p);
  const ok = req.method === 'GET' && ALLOWED.some((a) => p.startsWith(a)) && file.startsWith(root + path.sep) && !p.includes('/node_modules/') && !p.includes('..');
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
}).listen(port, '127.0.0.1', () => console.log(`experiments: http://localhost:${port}/app/dev/experiments/`));
