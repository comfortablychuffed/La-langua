// SPDX-License-Identifier: GPL-3.0-only
//
// QR codes: drawing one (uqr) and finding one in a photo (ZXing, compiled to WebAssembly and
// packed into the app: zxing_reader.wasm). Both work on the phone, with no internet.

import { encode } from 'uqr';
import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';

/** Long sides a photo is read at, one after the other: a big code in a small part of the picture needs more. */
const SIDES = [2400, 3800];

/** A QR code as an SVG picture: black on white, with the white edge readers need. */
export function qrSvg(text, { label = 'QR code' } = {}) {
  const { data, size } = encode(text, { ecc: 'L', boostEcc: true, border: 4 });
  let d = '';
  data.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      let n = 1;
      while (row[x + n]) n++;
      d += `M${x} ${y}h${n}v1h-${n}z`;
      x += n;
    }
  });
  return `<svg class="qr" viewBox="0 0 ${size} ${size}" role="img" aria-label="${label}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

let ready = null;

/** The reader, from the app's own files (the library would look for it on the web). */
function prepare(wasmUrl) {
  if (!ready) {
    ready = (async () => {
      const res = await fetch(wasmUrl);
      if (!res.ok) throw new Error(`The code reader is missing (${res.status})`);
      await prepareZXingModule({ overrides: { wasmBinary: await res.arrayBuffer() }, fireImmediately: true });
    })();
    ready.catch(() => (ready = null));
  }
  return ready;
}

/** The text of the QR codes in a picture (its address): [text], [] when there's none. */
export async function readQr(url, { wasmUrl = 'zxing_reader.wasm' } = {}) {
  await prepare(wasmUrl);
  const blob = await (await fetch(url)).blob();
  const full = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  try {
    for (const side of SIDES) {
      const scale = Math.min(1, side / Math.max(full.width, full.height));
      const w = Math.max(1, Math.round(full.width * scale));
      const h = Math.max(1, Math.round(full.height * scale));
      canvas.width = w;
      canvas.height = h;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingQuality = 'high';
      g.drawImage(full, 0, 0, w, h);
      const found = await readBarcodes(g.getImageData(0, 0, w, h), { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 4 });
      const texts = found.filter((r) => r.isValid && r.text).map((r) => r.text);
      if (texts.length || scale === 1) return texts;
    }
    return [];
  } finally {
    full.close();
    canvas.width = canvas.height = 0;
  }
}
