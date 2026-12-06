// Builds the site into out/: one folder per page in config.json, each with its HTML, script,
// stylesheet, fonts and sealed data. Needs no keys and no book: it only copies what's in the repo.
//
//   npm run build
import { mkdir, readFile, writeFile, cp, rm, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OUT = path.join(ROOT, 'out');

const exists = (p) => access(p).then(() => true, () => false);

async function buildPage(name, config) {
  const src = path.join(ROOT, 'pages', name);
  const dir = path.join(OUT, name);
  await mkdir(path.join(dir, 'fonts'), { recursive: true });

  // Fonts: point the stylesheet at copies next to it instead of node_modules.
  const fonts = [];
  const css = (await readFile(path.join(src, 'style.css'), 'utf8')).replace(
    /url\('((?:\.\.\/)+node_modules\/[^']+\/([^'/]+\.woff2?))'\)/g,
    (_, rel, file) => { fonts.push([rel, file]); return `url('fonts/${file}')`; },
  );
  for (const [rel, file] of fonts) await cp(path.join(src, rel), path.join(dir, 'fonts', file));
  await writeFile(path.join(dir, 'style.css'), css);

  const values = { timezone: config.timezone, ...config.pages[name] };
  const html = (await readFile(path.join(src, 'index.html'), 'utf8')).replace(/\{\{(\w+)\}\}/g, (m, k) => {
    if (values[k] == null) throw new Error(`pages/${name}/index.html uses {{${k}}}, which config.json doesn't set`);
    return values[k];
  });
  await writeFile(path.join(dir, 'index.html'), html);
  await cp(path.join(src, 'page.js'), path.join(dir, 'page.js'));

  const sealed = path.join(ROOT, 'data', name, 'sealed.json');
  if (await exists(sealed)) await cp(sealed, path.join(dir, 'sealed.json'));
  else console.warn(`No data/${name}/sealed.json yet: the page will say it's delayed. See the README.`);
}

export async function build() {
  const config = JSON.parse(await readFile(path.join(ROOT, 'config.json'), 'utf8'));
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  for (const name of Object.keys(config.pages)) await buildPage(name, config);

  // Nothing at the top level: the pages are only for the device. Keep search engines away too.
  await writeFile(path.join(OUT, 'index.html'), '<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>ePaper pages</title>\n');
  await writeFile(path.join(OUT, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
  await writeFile(path.join(OUT, '.nojekyll'), '');
  return Object.keys(config.pages);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  build().then(
    (pages) => console.log(`Built ${pages.map((p) => `${p}/`).join(', ')} -> out/`),
    (err) => { console.error(err); process.exit(1); },
  );
}
