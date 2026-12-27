#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
//
// The one build command:  npm run build
//   bundles and minifies the screens with esbuild and writes dist/: the app for a desktop
//   browser (with sql.js and the dictionary file, for building and testing screens).
// With --android it writes dist-android/ (the screens for the Android app, `npx cap sync`)
// and puts the dictionary (dist-dict/<lang>.db, from `npm run dict`) into the app's assets.
// Set SOURCE_DATE_EPOCH (seconds) for a reproducible build time.

import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ANDROID = process.argv.includes('--android');
const SRC = join(ROOT, 'src');
const OUT = join(ROOT, ANDROID ? 'dist-android' : 'dist');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version;
const epoch = process.env.SOURCE_DATE_EPOCH ? Number(process.env.SOURCE_DATE_EPOCH) * 1000 : Date.now();
const builtAt = new Date(epoch).toISOString().replace(/\.\d+Z$/, 'Z');

// platform:current -> the Android side or the browser stand-in
const platformPlugin = {
  name: 'platform',
  setup(b) {
    b.onResolve({ filter: /^platform:current$/ }, () => ({ path: join(SRC, 'platform', ANDROID ? 'native.js' : 'web.js') }));
  },
};

const js = await build({
  entryPoints: [join(SRC, 'main.js')],
  bundle: true,
  minify: process.env.LL_MINIFY !== '0',
  format: 'esm',
  target: ['chrome100'],
  write: false,
  legalComments: 'none',
  plugins: [platformPlugin],
  define: { __APP_VERSION__: JSON.stringify(version), __BUILD_TIME__: JSON.stringify(builtAt), __NATIVE__: ANDROID ? 'true' : 'false' },
  banner: { js: `/*! La Langua ${version} | GPL-3.0-only */` },
});
const css = await build({ entryPoints: [join(SRC, 'styles.css')], bundle: true, minify: true, target: ['chrome100'], write: false });
const appJs = js.outputFiles[0].contents;
const appCss = css.outputFiles[0].contents;
const hash = createHash('sha256').update(appJs).update(appCss).digest('hex').slice(0, 10);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'app.js'), appJs);
writeFileSync(join(OUT, 'app.css'), appCss);
writeFileSync(join(OUT, 'index.html'), readFileSync(join(SRC, 'index.html'), 'utf8').replaceAll('__BUILD__', hash));
// reads QR codes in photos (src/core/qr.js)
copyFileSync(join(ROOT, 'node_modules', 'zxing-wasm', 'dist', 'reader', 'zxing_reader.wasm'), join(OUT, 'zxing_reader.wasm'));
writeFileSync(join(OUT, 'version.json'), `${JSON.stringify({ version, build: `${version}-${hash}`, builtAt }, null, 2)}\n`);

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
console.log(`app.js   ${kb(appJs.length)}  app.css ${kb(appCss.length)}  -> ${OUT}`);

if (!ANDROID) {
  // the browser stand-in reads the dictionary with sql.js
  const sqljs = join(ROOT, 'node_modules', 'sql.js', 'dist');
  copyFileSync(join(sqljs, 'sql-wasm.js'), join(OUT, 'sql-wasm.js'));
  copyFileSync(join(sqljs, 'sql-wasm.wasm'), join(OUT, 'sql-wasm.wasm'));
  const db = join(ROOT, 'dist-dict', 'es.db');
  if (existsSync(db)) {
    mkdirSync(join(OUT, 'dict'), { recursive: true });
    copyFileSync(db, join(OUT, 'dict', 'es.db'));
    console.log(`dict     es.db ${kb(statSync(db).size)}`);
  } else console.log('dict     none (run npm run dict first)');
} else {
  const db = join(ROOT, 'dist-dict', 'es.db');
  const assets = join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'dict');
  if (!existsSync(db)) {
    if (!process.env.LL_ALLOW_NO_DICT) {
      console.error('dist-dict/es.db is missing: build the dictionary first (npm run dict -- <spanish_data folder>)');
      process.exit(1);
    }
  } else {
    mkdirSync(assets, { recursive: true });
    copyFileSync(db, join(assets, 'es.db'));
    // the dictionary's version, so the phone knows when to replace its copy
    const dbHash = createHash('sha256').update(readFileSync(db)).digest('hex').slice(0, 16);
    writeFileSync(join(assets, 'es.version'), dbHash);
    console.log(`dict     es.db ${kb(statSync(db).size)} (${dbHash}) -> android assets`);
  }
}
