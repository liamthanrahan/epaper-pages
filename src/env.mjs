// A tiny .env reader and writer (KEY=value lines), so secrets stay out of the repo.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env');

export async function readEnv() {
  const text = await readFile(FILE, 'utf8').catch(() => '');
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) env[m[1]] = m[2];
  }
  // A variable set in the environment wins over the file.
  for (const k of Object.keys(env)) if (process.env[k]) env[k] = process.env[k];
  return env;
}

export async function writeEnvValue(name, value) {
  const text = await readFile(FILE, 'utf8').catch(() => '');
  const lines = text.split(/\r?\n/).filter((l) => l && !l.startsWith(`${name}=`));
  lines.push(`${name}=${value}`);
  await writeFile(FILE, `${lines.join('\n')}\n`);
}
