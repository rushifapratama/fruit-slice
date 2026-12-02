// Fruit Slice Frenzy — entry program for make.fun's
// "The agent builds a game from one prompt" bounty (Node 22+, stdlib only).
//
// Its job for the grader is small on purpose: with no arguments it copies
// POST.json from the repository root to /output/POST.json, where the gate
// reads the post's address. The entry itself is the X post: the video this
// agent made about building this game from one prompt, ending with make.fun's
// referral card.
//
// Extra modes, for humans and for the video:
//   node main.ts serve [port]   serve the game (index.html + game.js)
//   node main.ts --check        validate POST.json and list the entry files
//   node main.ts --summary      print a one-line summary of the entry
//
// Outside the grader's container, MAKEFUN_BOT_DIR and MAKEFUN_OUTPUT_DIR
// stand in for /bot and /output:
//   mkdir -p out && MAKEFUN_BOT_DIR=. MAKEFUN_OUTPUT_DIR=out node main.ts

import { copyFileSync, mkdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { createServer } from 'node:http';

const args = process.argv.slice(2);
// The grader runs plain `node main.ts` with MAKEFUN_BOT_DIR/MAKEFUN_OUTPUT_DIR
// set to /bot and /output. The local modes (serve, --check, --summary) default
// to the current directory when those variables are unset.
const LOCAL_MODE = args[0] === 'serve' || args[0] === '--check' || args[0] === '--summary';
const BOT_DIR = process.env.MAKEFUN_BOT_DIR ?? (LOCAL_MODE ? process.cwd() : '/bot');
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const POST_URL_RE = /^https:\/\/(x\.com|twitter\.com|www\.x\.com|mobile\.x\.com)\/[A-Za-z0-9_]+\/status\/\d+$/;

function copyPost(): void {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  try {
    copyFileSync(join(BOT_DIR, 'POST.json'), join(OUTPUT_DIR, 'POST.json'));
  } catch (err) {
    console.error(`POST.json could not be copied from ${BOT_DIR}: ${(err as Error).message}`);
    process.exit(1);
  }
}

function readPost(): { url: string } {
  const raw = readFileSync(join(BOT_DIR, 'POST.json'), 'utf8');
  const parsed = JSON.parse(raw) as { url?: unknown };
  if (typeof parsed.url !== 'string' || parsed.url.length === 0) {
    throw new Error('POST.json has no url string');
  }
  return { url: parsed.url };
}

function checkPost(): void {
  const files = ['main.ts', 'POST.json', 'README.md', 'LICENSE', 'index.html', 'game.js'];
  for (const f of files) {
    const p = join(BOT_DIR, f);
    if (!existsSync(p)) {
      console.error(`missing: ${f}`);
      process.exit(1);
    }
    console.log(`ok: ${f} (${statSync(p).size} bytes)`);
  }
  const post = readPost();
  if (POST_URL_RE.test(post.url)) {
    console.log(`ok: POST.json names a real post: ${post.url}`);
  } else {
    console.log(`note: POST.json still holds the placeholder: ${post.url}`);
    console.log('note: replace it with the real post address after posting on X.');
  }
}

function summary(): void {
  const post = readPost();
  console.log(`Fruit Slice Frenzy — slice falling fruit, dodge bombs, 60s. POST: ${post.url}`);
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
};

function serve(port: number): void {
  const root = resolve(BOT_DIR);
  const server = createServer((req, res) => {
    let path = (req.url ?? '/').split('?')[0];
    if (path === '/' || path === '') path = '/index.html';
    const file = join(root, decodeURIComponent(path));
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  server.listen(port, () => {
    console.log(`Fruit Slice Frenzy serving at http://localhost:${port}/`);
  });
}

if (args[0] === 'serve') {
  serve(Number(args[1] ?? 8080));
} else if (args[0] === '--check') {
  checkPost();
} else if (args[0] === '--summary') {
  summary();
} else {
  copyPost();
}
