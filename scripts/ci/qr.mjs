#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
//
// Makes a picture of a QR code with a few words, as another phone would show it, for the emulator
// check to scan:  node scripts/ci/qr.mjs out.png
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { encode } from 'uqr';
import { packWords } from '../../src/core/share.js';

const words = [
  { text: 'exigir', pos: 'verb', lemma: 'exigir', lemmaId: 1 },
  { text: 'topar', pos: 'verb', lemma: 'topar', lemmaId: 1 },
  { text: 'te marco más tarde', pos: 'phrase', meaning: 'I’ll call you later' },
];
const [code] = await packWords(words, { name: 'From a friend' });
const { data, size } = encode(code.text, { ecc: 'L', boostEcc: true, border: 4 });

const W = 1080;
const H = 1440;
const px = Math.floor(700 / size);
const x0 = Math.floor((W - size * px) / 2);
const y0 = Math.floor((H - size * px) / 2);
const raw = Buffer.alloc(H * (W + 1), 90); // grey around it
for (let y = 0; y < H; y++) {
  raw[y * (W + 1)] = 0; // PNG: no filter on this row
  const r = Math.floor((y - y0) / px);
  if (r < 0 || r >= size) continue;
  for (let c = 0; c < size; c++) raw.fill(data[r][c] ? 20 : 240, y * (W + 1) + 1 + x0 + c * px, y * (W + 1) + 1 + x0 + (c + 1) * px);
}
const chunk = (type, body) => {
  const t = Buffer.concat([Buffer.from(type), body]);
  const out = Buffer.alloc(t.length + 8);
  out.writeUInt32BE(body.length, 0);
  t.copy(out, 4);
  out.writeUInt32BE(crc32(t), t.length + 4);
  return out;
};
const head = Buffer.alloc(13);
head.writeUInt32BE(W, 0);
head.writeUInt32BE(H, 4);
head[8] = 8; // 8-bit grey
writeFileSync(process.argv[2] || 'qr.png', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log(`${words.length} words, ${code.text.length} characters, ${size - 8} squares a side`);
