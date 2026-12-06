// Seals the alchemy page's data: builds each day's entry from private/alchemy/entries.json, then
// gzips and encrypts it (AES-256-GCM) into data/alchemy/sealed.json, which is safe to commit
// and publish. The page decrypts it in the browser with the key from its own URL.
//
//   npm run seal
//
// The key lives in .env (never committed) as ALCHEMY_KEY. The first run makes one. Keep it:
// a new key means a new device URL.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { webcrypto as crypto } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepare } from './prepare.mjs';
import { readEnv, writeEnvValue } from '../env.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SOURCE = path.join(ROOT, 'private/alchemy/entries.json');
const OUT = path.join(ROOT, 'data/alchemy/sealed.json');

const b64url = (buf) => Buffer.from(buf).toString('base64url');

async function main() {
  const raw = JSON.parse(await readFile(SOURCE, 'utf8').catch(() => {
    throw new Error(`${path.relative(ROOT, SOURCE)} is missing: run npm run extract -- "path/to/book.pdf" first`);
  }));
  const { entries, order } = prepare(raw);

  // One item per day, in walking order.
  const days = order.map(({ at, from }) => {
    const e = entries[at];
    return {
      h: e.headword,
      p: e.page,
      t: e.html,
      q: e.quote && { t: e.quote.text, b: e.quote.by, c: e.quote.cite },
      r: e.related.map((j) => entries[j].headword),
      f: from == null ? null : entries[from].headword,
    };
  });

  const env = await readEnv();
  let key = env.ALCHEMY_KEY;
  if (!key) {
    key = b64url(crypto.getRandomValues(new Uint8Array(32)));
    await writeEnvValue('ALCHEMY_KEY', key);
    console.log('Made a new key and saved it in .env as ALCHEMY_KEY.');
  }
  const cryptoKey = await crypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = gzipSync(JSON.stringify({ days }), { level: 9 });
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, plain);

  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, `${JSON.stringify({ v: 1, iv: b64url(iv), data: b64url(sealed) })}\n`);
  const kb = (n) => `${Math.round(n / 1024)} KB`;
  console.log(`Sealed ${days.length} days (${kb(plain.length)} gzipped) -> ${path.relative(ROOT, OUT)}`);
  console.log('Device URL: https://<user>.github.io/<repo>/alchemy/#key=<ALCHEMY_KEY from .env>');
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
