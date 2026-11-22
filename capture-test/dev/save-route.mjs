// The one write route of serve.mjs: PUT /private/runs/<name>.json saves a dev
// runner result. Everything else the server does is read-only.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const MAX_BODY = 25 * 1024 * 1024; // a 2000-line run with every prompt fits easily

const ROUTE = /^\/private\/runs\/([a-z0-9-]{1,64})\.json$/;

/** The run name for a request path, or null if the path is not an allowed save target. */
export function runNameFor(pathname) {
  const m = ROUTE.exec(pathname);
  return m ? m[1] : null;
}

const isLoopback = (addr) => addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';

/** Host and Origin must name this server on localhost (guards against DNS rebinding and other sites). */
export function allowedRequest({ remoteAddress, host, origin }, port) {
  if (!isLoopback(remoteAddress)) return false;
  const local = [`localhost:${port}`, `127.0.0.1:${port}`];
  if (!local.includes(String(host || '').toLowerCase())) return false;
  if (origin && !local.map((h) => `http://${h}`).includes(String(origin).toLowerCase())) return false;
  return true;
}

/** Handles the request if it is a save; returns false if it is not one, so the caller serves it. */
export async function handleSave(req, res, rootDir, port) {
  if (req.method !== 'PUT') return false;
  const pathname = new URL(req.url, 'http://x').pathname;
  const name = runNameFor(pathname);
  const deny = (code, text) => res.writeHead(code, { 'content-type': 'text/plain' }).end(text);
  if (!name) return deny(404, 'Not a save target'), true;
  if (!allowedRequest({ remoteAddress: req.socket.remoteAddress, host: req.headers.host, origin: req.headers.origin }, port)) {
    return deny(403, 'Forbidden'), true;
  }
  if (Number(req.headers['content-length']) > MAX_BODY) return deny(413, 'Too large'), true;

  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) return deny(413, 'Too large'), true;
      chunks.push(chunk);
    }
  } catch {
    return deny(400, 'Bad body'), true;
  }
  const body = Buffer.concat(chunks).toString('utf8');
  try {
    JSON.parse(body);
  } catch {
    return deny(400, 'Body is not JSON'), true;
  }
  const runsDir = path.join(rootDir, 'private', 'runs');
  const file = path.join(runsDir, `${name}.json`);
  if (path.dirname(file) !== runsDir) return deny(403, 'Forbidden'), true;
  await mkdir(runsDir, { recursive: true });
  await writeFile(file, body);
  res.writeHead(201, { 'content-type': 'text/plain' }).end(`Saved private/runs/${name}.json`);
  return true;
}
