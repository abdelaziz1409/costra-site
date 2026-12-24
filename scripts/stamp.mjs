#!/usr/bin/env node
// Keeps the ?v= stamp on every local <script src> equal to a hash of that
// file's own bytes. A browser that cached i18n.js from an earlier deploy asks
// for a different URL the moment the file changes, so a new page can never be
// paired with an old script. Run before every commit (the pre-commit hook does
// it), or with --check to fail a build whose stamps are stale.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const checkOnly = process.argv.includes('--check');

const htmlFiles = ['index.html', 'cashier/index.html', 'delivery/index.html', 'attendance.html', '404.html'];
const scriptRe = /(<script[^>]*\ssrc=")([^"?]+)(\?v=[^"]*)?(")/g;

const hashCache = new Map();
function hashOf(absPath) {
  if (hashCache.has(absPath)) return hashCache.get(absPath);
  const h = createHash('sha256').update(readFileSync(absPath)).digest('hex').slice(0, 12);
  hashCache.set(absPath, h);
  return h;
}

let stale = 0;
let edited = 0;

for (const rel of htmlFiles) {
  const abs = join(root, rel);
  if (!existsSync(abs)) continue;
  const before = readFileSync(abs, 'utf8');
  // a page may declare <base href>; relative src values resolve against that, not the folder
  const baseM = before.match(/<base\s[^>]*href="([^"]+)"/i);
  const dir = baseM ? resolve(dirname(abs), baseM[1]) : dirname(abs);
  const after = before.replace(scriptRe, (whole, open, src, _v, close) => {
    if (/^(https?:)?\/\//.test(src)) return whole;
    const target = join(dir, src);
    if (!existsSync(target)) return whole;
    const want = '?v=' + hashOf(target);
    const have = _v || '';
    if (have !== want) {
      stale++;
      console.log(`${rel}: ${src} ${have || '(no stamp)'} -> ${want}`);
    }
    return open + src + want + close;
  });
  if (after !== before) {
    edited++;
    if (!checkOnly) writeFileSync(abs, after);
  }
}

if (checkOnly) {
  if (stale) {
    console.error(`\n${stale} stale script stamp(s). Run: node scripts/stamp.mjs`);
    process.exit(1);
  }
  console.log('Script stamps match the files they load.');
} else {
  console.log(edited ? `Restamped ${stale} reference(s) in ${edited} file(s).` : 'Script stamps already match.');
}
