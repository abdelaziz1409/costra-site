#!/usr/bin/env node
// Stamps the commit this build came from into every page's source, never on
// screen. A manual upload deploys whatever sits in the working tree, so without
// this the live site cannot be tied back to a commit. Read it with
//   document.querySelector('meta[name=costra-commit]').content
// or window.COSTRA_COMMIT.
// Usage: node scripts/build-commit.mjs [sha] [isoDate]
// With no arguments it reads git HEAD, so a pre-commit hook or a build step can
// call it bare.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const htmlFiles = ['index.html', 'cashier/index.html', 'delivery/index.html', 'delivery-admin.html', 'attendance.html', '404.html'];

function git(args) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

const sha = (process.argv[2] || git(['rev-parse', 'HEAD'])).trim();
const iso = (process.argv[3] || git(['log', '-1', '--format=%cI'])).trim();
if (!/^[0-9a-f]{7,40}$/.test(sha)) {
  console.error('no commit sha: pass one as the first argument or run inside a git checkout');
  process.exit(1);
}

const tag = `<meta name="costra-commit" content="${sha}${iso ? ' ' + iso : ''}">`;
const script = `<script>window.COSTRA_COMMIT='${sha}';</script>`;
const block = `${tag}\n${script}\n`;

let edited = 0;
for (const rel of htmlFiles) {
  const abs = join(root, rel);
  if (!existsSync(abs)) continue;
  let html = readFileSync(abs, 'utf8');

  // drop any stamp from an earlier run so this stays idempotent
  html = html.replace(/<meta name="costra-commit"[^>]*>\n?/g, '');
  html = html.replace(/<script>window\.COSTRA_COMMIT='[^']*';<\/script>\n?/g, '');

  // the stamp sits at the top of <head>, above anything the page itself sets
  const at = html.search(/<head[^>]*>/i);
  if (at === -1) continue;
  const end = html.indexOf('>', at) + 1;
  const after = html.slice(0, end) + '\n' + block + html.slice(end);
  if (after !== html) {
    writeFileSync(abs, after);
    edited++;
  }
}

console.log(edited ? `Stamped commit ${sha} into ${edited} page(s).` : 'Nothing to stamp.');
