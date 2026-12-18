#!/usr/bin/env node
// Repository checks that enforce project rules not covered by the TypeScript compiler:
//   1. no hex colours in frontend components (design tokens only)
//   2. no German text outside the German dictionaries (frontend) and outside L(en, de) (server)
//   3. German dictionary entries use the same {placeholders} as their English key
//   4. report English strings without a German translation (informational)
// Exit code 1 on violations of 1–3.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const walk = (dir, ext) => {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!['node_modules', 'dist'].includes(e.name)) out.push(...walk(p, ext));
    } else if (ext.some((x) => p.endsWith(x))) out.push(p);
  }
  return out;
};
const rel = (p) => path.relative(root, p).replace(/\\/g, '/');
let errors = 0;
const fail = (msg) => {
  errors++;
  console.error(`✗ ${msg}`);
};

// 1 + 2: frontend sources
const webFiles = walk(path.join(root, 'web/src'), ['.ts', '.tsx']);
const HEX = /['"`]#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{1,5})?['"`]/;
const GERMAN = /[äöüÄÖÜß]/;
for (const f of webFiles) {
  const r = rel(f);
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (!r.includes('/i18n/') && HEX.test(line)) fail(`${r}:${i + 1} hex colour – use a design token`);
    if (!r.includes('/i18n/de/') && GERMAN.test(line) && !/\[ÃÂ\]|mojibake|aliases?:|quelle|kategorie|stufe/i.test(line)) fail(`${r}:${i + 1} German text outside the German dictionary`);
  });
}

// 2: server – German only as the second argument of L(en, de)
for (const f of walk(path.join(root, 'server/src'), ['.ts'])) {
  const r = rel(f);
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (!GERMAN.test(line)) return;
    const prev = lines[i - 1] ?? '';
    if (/^\s*['"\w.-]+:\s*\[\s*'[^']*',\s*'[^']*'\s*\],?\s*$/.test(line)) return; // [en, de] pair passed to L()
    if (/\bL\(/.test(line) || /\bL\($/.test(prev.trim()) || /,\s*$/.test(prev) && /\bL\(/.test(lines[i - 2] ?? '')) return;
    if (/^\s*['"`].*['"`],?\s*$/.test(line) && /\bL\(/.test(lines.slice(Math.max(0, i - 3), i).join(' '))) return;
    fail(`${r}:${i + 1} German text outside L(en, de)`);
  });
}

// 3 + 4: dictionaries
const dictDir = path.join(root, 'web/src/i18n/de');
const de = {};
for (const f of fs.readdirSync(dictDir).filter((x) => x.endsWith('.ts') && x !== 'index.ts')) {
  const src = fs.readFileSync(path.join(dictDir, f), 'utf8');
  for (const m of src.matchAll(/^\s*(['"])((?:\\.|(?!\1).)*)\1\s*:\s*(['"])((?:\\.|(?!\3).)*)\3\s*,?\s*$/gm)) de[m[2]] = m[4];
}
const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
for (const [k, v] of Object.entries(de)) if (ph(k) !== ph(v)) fail(`placeholder mismatch: "${k}" → "${v}"`);

const keys = new Set();
for (const f of webFiles) {
  for (const m of fs.readFileSync(f, 'utf8').matchAll(/\bt[nj]?\(\s*(['"])((?:\\.|(?!\1).)*)\1/g)) keys.add(m[2]);
}
const missing = [...keys].filter((k) => !(k in de) && /[a-z]{3}/.test(k));
console.log(`i18n: ${keys.size} source strings, ${Object.keys(de).length} German entries, ${missing.length} without German translation (falls back to English).`);
if (process.argv.includes('--verbose')) for (const k of missing) console.log(`  - ${k}`);

if (errors) {
  console.error(`\n${errors} problem(s) found.`);
  process.exit(1);
}
console.log('✓ repository checks passed');
