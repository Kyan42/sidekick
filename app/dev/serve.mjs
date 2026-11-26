// A static server for the integration preview. It serves only app/ and the
// bench's extension/ folder (never capture-test/private/), on 127.0.0.1.
//   node app/dev/serve.mjs [port]     then open http://localhost:5191/app/dev/integration.html
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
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
  // Two writes are allowed, both made-up data for the chat eval (see dev/chat-eval.js): the frozen memory and the saved results.
  if (req.method === 'PUT' && (p === '/app/dev/evals/fixtures/chat-memory.json' || p === '/app/dev/evals/fixtures/chat-eval-results.json')) {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > 2 * 1024 * 1024) {
        res.writeHead(413).end('too large');
        return;
      }
      chunks.push(c);
    }
    try {
      const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (p.endsWith('chat-memory.json') ? !Array.isArray(data.episodes) || !Array.isArray(data.bursts) : !data.runs || typeof data.runs !== 'object') throw new Error('not the expected file');
      await writeFile(path.resolve(root, '.' + p), JSON.stringify(data, null, 1) + '\n');
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
    } catch (e) {
      res.writeHead(400).end(String(e?.message || e));
    }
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
