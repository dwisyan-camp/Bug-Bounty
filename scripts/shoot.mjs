// Dev tool, not run by the grader: renders the built dashboard in headless Chromium and writes the three
// screenshots the bounty asks for (board, a protocol's detail view, a filtered view) into screenshots/.
// Each is a 1440×1100 JPEG, its quality searched so the file lands in 300–350 KB as the rules advise.
//
//   node scripts/shoot.mjs out        (out/ holds data.js and dashboard/ from a main.ts run)
// The committed PNGs were then recompressed losslessly (oxipng level 6 + Zopfli, pixel-identical), then main.ts re-run.

import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const out = resolve(process.argv[2] ?? 'out');
const dest = resolve('screenshots');
const page0 = pathToFileURL(join(out, 'dashboard', 'index.html')).href;

const shots = [
  ['1-board.jpg', '#/board'],
  ['2-detail.jpg', '#/p/steakhouse-financial'],
  ['3-filtered.jpg', '#/board?stage=early&dir=up&sort=airdrop_per_1k&asc=0'],
];

mkdirSync(dest, { recursive: true });
for (const f of readdirSync(dest)) if (/\.(png|jpe?g)$/i.test(f)) unlinkSync(join(dest, f));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('request', (r) => { if (!r.url().startsWith('file:')) errors.push(`network request: ${r.url()}`); });

for (const [name, hash] of shots) {
  await page.goto(page0 + hash);
  await page.waitForTimeout(300);
  // A lossless PNG when it fits under 350 KB; else the sharpest JPEG that does.
  const png = await page.screenshot({ type: 'png' });
  if (png.length <= 350 * 1024) {
    const n = name.replace(/\.jpg$/, '.png');
    writeFileSync(join(dest, n), png);
    console.log(`${n}: ${(png.length / 1024).toFixed(0)} KB`);
    continue;
  }
  let lo = 40, hi = 95, best = null;
  while (lo <= hi) {
    const q = Math.floor((lo + hi) / 2);
    const buf = await page.screenshot({ type: 'jpeg', quality: q });
    if (buf.length <= 350 * 1024) { best = buf; lo = q + 1; } else hi = q - 1;
  }
  writeFileSync(join(dest, name), best);
  console.log(`${name}: ${(best.length / 1024).toFixed(0)} KB`);
}
await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
