// Bundles the extension's real model call (src/firebase-gen.js, with the
// Firebase SDK) into dev/real-gen.bundle.js for the integration preview's
// ?model=real mode. The output is git-ignored.
//   node app/dev/bundle-real-gen.mjs
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
await build({
  entryPoints: [path.join(here, '..', 'src', 'firebase-gen.js')],
  outfile: path.join(here, 'real-gen.bundle.js'),
  bundle: true,
  format: 'esm',
  target: 'chrome139',
  legalComments: 'none',
  logLevel: 'info',
});
