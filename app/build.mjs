// Builds the loadable extension into extension/. Extensions cannot load remote
// code, so the Firebase SDK is bundled in.
//   src/sw.js            -> extension/sw.js        (service worker)
//   src/core.js          -> extension/core.js      (the hidden core page's script)
//   src/panel/panel.js   -> extension/panel.js     (the side panel, built by the panel side; skipped if absent)
//   static/*             -> extension/             (manifest.json, offscreen.html, panel.html, panel.css)
//   ../capture-test/extension/content.js -> extension/content.js (the page listener, unchanged)
//   firebase-config.json -> extension/firebase-config.json (optional; the cloud config for background research)
// SIDEKICK_OUT=<dir> builds into that folder instead, and SIDEKICK_NO_CLOUD=1
// leaves the cloud config out (the scripted test loop, dev/loop/, uses both).
// SIDEKICK_FULL_TEXT=1 turns on content.js's full-text experiment (off otherwise).
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, readdirSync, copyFileSync, statSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const out = process.env.SIDEKICK_OUT ? path.resolve(process.env.SIDEKICK_OUT) : path.join(root, 'extension');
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
const contentSrc = readFileSync(path.join(root, '..', 'capture-test', 'extension', 'content.js'), 'utf8');
if (process.env.SIDEKICK_FULL_TEXT && !contentSrc.includes('const FULL_TEXT = false;')) throw new Error('build: SIDEKICK_FULL_TEXT is set but content.js has no FULL_TEXT switch');
writeFileSync(path.join(out, 'content.js'), process.env.SIDEKICK_FULL_TEXT ? contentSrc.replace('const FULL_TEXT = false;', 'const FULL_TEXT = true;') : contentSrc);

// The Firebase config for background research (cloud-gen.js reads it from the
// extension's own files). Optional: without it the build still succeeds and the
// extension reports cloud.configured false. Its contents are never printed.
const firebaseConfig = path.join(root, 'firebase-config.json');
const builtConfig = path.join(out, 'firebase-config.json');
if (existsSync(firebaseConfig) && !process.env.SIDEKICK_NO_CLOUD) copyFileSync(firebaseConfig, builtConfig);
else {
  if (existsSync(builtConfig)) rmSync(builtConfig); // a config left from an earlier build would still be used
  console.warn('build: no firebase-config.json; background research cannot send anything (cloud.configured: false).');
}

for (const need of ['panel.html', 'panel.css']) {
  if (!existsSync(path.join(out, need))) console.warn(`build: ${need} is not in static/ yet; the side panel will not load until it is.`);
}
console.log(`build: wrote ${readdirSync(out).sort().join(', ')}`);
