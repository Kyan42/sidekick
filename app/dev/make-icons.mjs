// Writes the extension's icons (the pixel owl from the panel and the corner mark) as PNGs into
// static/: icon16.png, icon32.png, icon48.png, icon128.png. No dependencies: the PNG is built by hand.
//   node app/dev/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROWS = ['..B......B..', '..BB....BB..', '.BBBBBBBBBB.', '.BEEBBBBEEB.', '.BEEBKKBEEB.', '.BBBBBBBBBB.', '.WBBBBBBBBW.', '.WBBLLLLBBW.', '..WBBLLBBW..', '...BBBBBB...', '...FF..FF...'];
const COLOURS = { B: '#f2b84b', W: '#c98b2a', L: '#f8d991', E: '#fff6dc', K: '#e07b39', F: '#c98b2a' };
const PUPILS = [[3, 4], [9, 4]];
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc(body));
  return Buffer.concat([head, body, tail]);
};

/**
 * The owl filling a transparent square of `size` pixels edge to edge (12 cells wide, 11 tall,
 * centred top to bottom). The cell size is rarely a whole number of pixels, so each pixel is the
 * average of a 4 x 4 grid of samples: edges stay clean without shrinking the owl to fit.
 */
function icon(size) {
  const cells = ROWS.map((row) => [...row].map((ch) => (COLOURS[ch] ? rgb(COLOURS[ch]) : null)));
  for (const [x, y] of PUPILS) cells[y][x] = rgb('#141414');
  const scale = size / 12;
  const top = (size - 11 * scale) / 2;
  const N = 4;
  const px = Buffer.alloc(size * size * 4); // RGBA, all transparent
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, hit = 0;
      for (let sy = 0; sy < N; sy++)
        for (let sx = 0; sx < N; sx++) {
          const c = cells[Math.floor((y + (sy + 0.5) / N - top) / scale)]?.[Math.floor((x + (sx + 0.5) / N) / scale)];
          if (!c) continue;
          r += c[0];
          g += c[1];
          b += c[2];
          hit++;
        }
      if (!hit) continue;
      const i = (y * size + x) * 4;
      px[i] = Math.round(r / hit);
      px[i + 1] = Math.round(g / hit);
      px[i + 2] = Math.round(b / hit);
      px[i + 3] = Math.round((255 * hit) / (N * N));
    }
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); // each row starts with filter byte 0
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8 bits, RGBA
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'static');
for (const size of [16, 32, 48, 128]) writeFileSync(path.join(out, `icon${size}.png`), icon(size));
console.log('wrote icon16.png, icon32.png, icon48.png, icon128.png to static/');
