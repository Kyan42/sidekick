// Builds the loadable extension into extension/. Extensions cannot load remote
// code, so the Firebase SDK is bundled in.
//   src/sw.js            -> extension/sw.js        (service worker)
//   src/core.js          -> extension/core.js      (the hidden core page's script)
//   src/panel/panel.js   -> extension/panel.js     (the side panel, built by the panel side; skipped if absent)
//   static/*             -> extension/             (manifest.json, offscreen.html, panel.html, panel.css)
//   ../capture-test/extension/content.js -> extension/content.js (the page listener, unchanged)
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, readdirSync, copyFileSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(root, 'extension');
const src = (f) => path.join(root, 'src', f);
mkdirSync(out, { recursive: true });

const entryPoints = { sw: src('sw.js'), core: src('core.js') };
if (existsSync(src('panel/panel.js'))) entryPoints.panel = src('panel/panel.js');
else console.warn('build: src/panel/panel.js does not exist yet; the panel script was skipped.');

await build({
  entryPoints,
  outdir: out,
  bundle: true,
  format: 'iife',
  target: 'chrome139',
  legalComments: 'none',
  logLevel: 'info',
});

const staticDir = path.join(root, 'static');
for (const f of readdirSync(staticDir)) {
  const from = path.join(staticDir, f);
  if (statSync(from).isFile()) copyFileSync(from, path.join(out, f));
}
copyFileSync(path.join(root, '..', 'capture-test', 'extension', 'content.js'), path.join(out, 'content.js'));

for (const need of ['panel.html', 'panel.css']) {
  if (!existsSync(path.join(out, need))) console.warn(`build: ${need} is not in static/ yet; the side panel will not load until it is.`);
}
console.log(`build: wrote ${readdirSync(out).sort().join(', ')}`);
