// Screenshots pages as the panel will show them (800 × 480, snapped to its 4 greys), using the
// keys in .env. The images stay in previews/ on this computer (it's in .gitignore): the site never
// includes them, since they'd show the sealed text.
//
//   npm run preview                  today's alchemy entry
//   npm run preview -- --days=1-12   entries 1 to 12 of the walk
//   npm run preview -- --date=2027-03-01
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import sharp from 'sharp';
import { build, OUT } from './build.mjs';
import { serve } from './serve.mjs';
import { readEnv } from './env.mjs';
import { findChrome } from './chrome.mjs';

const PREVIEWS = path.resolve(OUT, '../previews');
const GREYS = [0x00, 0x55, 0xaa, 0xff];
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));

async function toEpaper(png) {
  const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    data[i] = GREYS.reduce((best, g) => (Math.abs(g - v) < Math.abs(best - v) ? g : best));
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 1 } }).png().toBuffer();
}

async function main() {
  const { ALCHEMY_KEY } = await readEnv();
  if (!ALCHEMY_KEY) throw new Error('No ALCHEMY_KEY in .env: run npm run seal first.');
  await build();
  const server = await serve(0);
  const base = `http://127.0.0.1:${server.address().port}/alchemy/`;
  const shots = [];
  if (args.days) {
    const [a, b = a] = String(args.days).split('-').map(Number);
    for (let n = a; n <= b; n++) shots.push([`alchemy-day${n}`, `?day=${n}`]);
  } else {
    shots.push([`alchemy-${args.date ?? 'today'}`, args.date ? `?date=${args.date}` : '']);
  }

  const browser = await puppeteer.launch({ executablePath: await findChrome(), args: ['--font-render-hinting=none'] });
  try {
    await mkdir(PREVIEWS, { recursive: true });
    for (const [name, query] of shots) {
      const page = await browser.newPage();
      await page.setViewport({ width: 800, height: 480, deviceScaleFactor: 1 });
      page.on('pageerror', (e) => console.error(name, e.message));
      // ?guide outlines the space kept for the battery widget.
      await page.goto(`${base}${query ? `${query}&` : '?'}guide#key=${ALCHEMY_KEY}`, { waitUntil: 'load' });
      await page.waitForFunction(() => document.documentElement.dataset.ready, { timeout: 20000 });
      const info = await page.evaluate(() => ({
        ready: document.documentElement.dataset.ready,
        headword: document.getElementById('headword-text').textContent,
        body: document.getElementById('body').style.fontSize,
        trimmed: Boolean(document.querySelector('#body .more')),
        slot: (({ x, y, width, height }) => ({ x, y, width, height }))(document.getElementById('battery-slot').getBoundingClientRect()),
      }));
      if (!shots.slotShown) {
        const s = info.slot;
        console.log(`Battery space: x ${Math.round(s.x)}, y ${Math.round(s.y)}, ${Math.round(s.width)} × ${Math.round(s.height)} px`);
        shots.slotShown = true;
      }
      const file = path.join(PREVIEWS, `${name}.png`);
      await writeFile(file, await toEpaper(await page.screenshot({ type: 'png' })));
      console.log(`${path.relative(process.cwd(), file)}  ${info.ready === 'true' ? `${info.headword} (${info.body}${info.trimmed ? ', trimmed' : ''})` : 'ERROR'}`);
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
