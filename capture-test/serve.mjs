// Serves this folder on localhost so the practice page can load the listener
// as a plain script, without the extension. Read-only, except one route used
// by the dev runner (dev/run.html): PUT /private/runs/<name>.json, see
// dev/save-route.mjs.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { handleSave } from './dev/save-route.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 5179;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

http
  .createServer(async (req, res) => {
    try {
      if (await handleSave(req, res, dir, port)) return;
    } catch (error) {
      console.warn('save failed', error);
      if (!res.headersSent) res.writeHead(500).end('Save failed');
      return;
    }
    let name = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'practice/index.html';
    if (name.endsWith('/')) name += 'index.html';
    const file = path.join(dir, name);
    if (!file.startsWith(dir + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(404).end('Not found');
    }
  })
  .listen(port, '127.0.0.1', () => console.log(`Capture practice page: http://localhost:${port}/practice/`));
