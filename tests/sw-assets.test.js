import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8');
const assets = [...sw.matchAll(/^\s+'([^']+)',$/gm)].map((m) => m[1]);

/** @param {string} dir */
const walk = (dir) => readdirSync(join(ROOT, dir)).flatMap((f) => (statSync(join(ROOT, dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f).replaceAll('\\', '/')]));

test('every precached asset exists', () => {
  for (const a of assets) if (a !== './') assert.ok(existsSync(join(ROOT, a)), a);
});

test('every shipped JS and CSS file is precached (offline P0)', () => {
  for (const f of [...walk('js'), ...walk('css')]) assert.ok(assets.includes(f), `${f} missing from sw.js`);
});

test('package.json has zero runtime dependencies', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.dependencies ?? {}, {});
});

test('index.html has no inline scripts or styles (CSP)', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(html), 'inline <script>');
  assert.ok(!/<style[\s>]/.test(html), 'inline <style>');
  assert.ok(!/\sstyle="/.test(html), 'style attribute');
});
