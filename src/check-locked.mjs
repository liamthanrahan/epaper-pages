// Checks the published site gives nothing away: with no key or a wrong key the alchemy page shows
// only its notice, and no file in out/ contains text from the book.
//
//   npm run check
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { build, OUT } from './build.mjs';
import { serve } from './serve.mjs';
import { findChrome } from './chrome.mjs';

const ROOT = path.resolve(OUT, '..');

async function files(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await files(p)));
    else out.push(p);
  }
  return out;
}

async function main() {
  await build();
  let failed = false;

  // 1. No phrase from the book appears in any published file.
  const entries = JSON.parse(await readFile(path.join(ROOT, 'private/alchemy/entries.json'), 'utf8').catch(() => '[]'));
  const phrases = entries.flatMap((e) => e.paragraphs).map((p) => p.replace(/[\u0001\u0002*]/g, '').slice(20, 60)).filter((p) => p.length >= 30);
  for (const file of await files(OUT)) {
    if (!/\.(html|js|css|json|txt)$/.test(file)) continue;
    const text = await readFile(file, 'utf8');
    const hit = phrases.find((p) => text.includes(p));
    if (hit) { failed = true; console.error(`FAIL ${path.relative(ROOT, file)} contains book text: "${hit}"`); }
  }
  console.log(`Checked ${phrases.length} phrases from the book against out/`);

  // 2. Without the right key, the page shows its notice and no entry.
  const server = await serve(0);
  const base = `http://127.0.0.1:${server.address().port}/alchemy/`;
  const browser = await puppeteer.launch({ executablePath: await findChrome() });
  try {
    for (const [label, url] of [['no key', base], ['wrong key', `${base}#key=${'A'.repeat(43)}`]]) {
      const page = await browser.newPage();
      await page.goto(url);
      await page.waitForFunction(() => document.documentElement.dataset.ready, { timeout: 15000 });
      const r = await page.evaluate(() => ({
        ready: document.documentElement.dataset.ready,
        notice: document.getElementById('notice-title').textContent,
        headword: document.getElementById('headword-text').textContent,
      }));
      const ok = r.ready === 'error' && !r.headword;
      if (!ok) failed = true;
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: shows "${r.notice}"${r.headword ? `, but also "${r.headword}"` : ''}`);
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
