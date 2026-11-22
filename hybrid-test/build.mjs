// Bundles the three scripts into extension/. Extensions cannot load remote
// code, so the Firebase SDK has to be bundled in.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const src = (f) => path.join(root, 'src', f);

await build({
  entryPoints: { panel: src('panel.js'), offscreen: src('offscreen.js'), sw: src('sw.js') },
  outdir: path.join(root, 'extension'),
  bundle: true,
  format: 'iife',
  target: 'chrome139',
  legalComments: 'none',
  logLevel: 'info',
});
