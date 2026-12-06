// Builds the site and serves out/ locally, for checking a page in a browser:
//
//   npm run serve        -> http://localhost:8800/alchemy/#key=<ALCHEMY_KEY from .env>
//
// The page needs a secure context to decrypt, which localhost counts as.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, OUT } from './build.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.txt': 'text/plain' };

export function serve(port = 0) {
  const server = http.createServer(async (req, res) => {
    let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(OUT, path.normalize(rel).replace(/^([/\\])+/, ''));
    if (!file.startsWith(OUT)) { res.writeHead(403).end(); return; }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await build();
  const port = Number(process.env.PORT ?? 8800);
  await serve(port);
  console.log(`Serving out/ at http://localhost:${port}/ (Ctrl+C to stop)`);
  console.log(`Alchemy page: http://localhost:${port}/alchemy/#key=<ALCHEMY_KEY from .env>`);
}
