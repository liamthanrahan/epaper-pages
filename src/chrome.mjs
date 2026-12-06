// Finds a Chrome (or Edge) to take screenshots with. Set CHROME_PATH if it isn't found.
import { access } from 'node:fs/promises';

export async function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  for (const c of candidates) {
    try { await access(c); return c; } catch {}
  }
  throw new Error('Chrome not found. Set CHROME_PATH to your Chrome or Chromium executable.');
}
