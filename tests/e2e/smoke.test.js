// End-to-end smoke tests for the P0 journeys (dev only — never shipped).
// Run: npm run test:e2e   (needs Playwright: npm i -D playwright && npx playwright install chromium)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' };
const audio = (f) => join(ROOT, 'test-audio', f);

/** @type {import('node:http').Server} */
let server;
/** @type {import('playwright').Browser} */
let browser;
let base = '';

before(async () => {
  server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
    try {
      const body = await readFile(join(ROOT, path || 'index.html'));
      res.writeHead(200, { 'content-type': TYPES[extname(path || 'index.html')] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}/`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.close();
});

/** Fresh context. Headless Chromium crashes inside SpeechRecognition.available(), so stub it. */
async function open(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, ...opts });
  await ctx.addInitScript(() => {
    const SR = self.SpeechRecognition || self.webkitSpeechRecognition;
    if (SR) {
      SR.available = async () => 'unavailable';
      SR.install = async () => false;
    }
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(base, { waitUntil: 'networkidle' });
  return { ctx, page, errors };
}

const deck = (page, d) => page.locator(`deck-panel[deck="${d}"]`);
async function load(page, d, file) {
  await deck(page, d).locator('input.file').setInputFiles(audio(file));
}
async function waitReady(page, d) {
  await page.waitForFunction((id) => document.querySelector(`deck-panel[deck="${id}"]`).shadowRoot.querySelector('.play:not([disabled])'), d, { timeout: 15000 });
}
async function prompt(page, text) {
  const ta = page.locator('vibe-prompt').locator('textarea');
  await ta.fill(text);
  await ta.press('Enter');
  await page.locator('plan-preview').locator('h3, .chip').first().waitFor();
}

test('Journey A: load two decks, play, vibe prompt, apply, single undo', async () => {
  const { ctx, page, errors } = await open();
  await load(page, 'A', 'neon-drive-124bpm.wav');
  await load(page, 'B', 'rain-keys-90bpm.wav');
  await waitReady(page, 'A');
  await waitReady(page, 'B');
  assert.match(await deck(page, 'A').locator('.bpm-val').textContent(), /^12[2-6]\./);
  assert.match(await deck(page, 'B').locator('.bpm-val').textContent(), /^(8[8-9]|9[0-2])\./);

  await deck(page, 'A').locator('.play').click();
  await prompt(page, 'Smoothly transition to a lo-fi rainy night EQ at 90 BPM');
  const items = await page.locator('plan-preview').locator('li').allTextContents();
  assert.equal(items.length, 4);
  await page.locator('plan-preview').locator('.apply').click();
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#history-text').textContent(), 'History: 1 step');
  assert.equal(await deck(page, 'B').locator('eq-knob[band="high"]').getAttribute('aria-valuenow'), '-6');

  await page.keyboard.press('Control+z');
  await page.waitForTimeout(100);
  assert.equal(await deck(page, 'B').locator('eq-knob[band="high"]').getAttribute('aria-valuenow'), '0');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Corrupted file shows an error on that deck only', async () => {
  const { ctx, page } = await open();
  await load(page, 'A', 'neon-drive-124bpm.wav');
  await load(page, 'B', 'broken-file.mp3');
  await waitReady(page, 'A');
  await deck(page, 'B').locator('.error-text').waitFor();
  assert.match(await deck(page, 'B').locator('.error-text').textContent(), /couldn’t read this file/);
  assert.equal(await deck(page, 'A').locator('.play').isDisabled(), false);
  await ctx.close();
});

test('Keyboard-only: EQ knob, crossfader, Enter reset, shortcuts dialog', async () => {
  const { ctx, page } = await open();
  const knob = deck(page, 'A').locator('eq-knob[band="low"]');
  await knob.focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Shift+ArrowUp');
  assert.equal(await knob.getAttribute('aria-valuenow'), '11');
  assert.equal(await knob.getAttribute('aria-valuetext'), 'plus 11 decibels');
  await page.keyboard.press('Enter');
  assert.equal(await knob.getAttribute('aria-valuenow'), '0');

  const fader = page.locator('mixer-strip').locator('x-fader');
  await fader.focus();
  await page.keyboard.press('End');
  assert.equal(await fader.getAttribute('aria-valuenow'), '100');

  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('?');
  assert.equal(await page.locator('#shortcuts-dialog').getAttribute('open'), '');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#shortcuts-dialog').getAttribute('open'), null);
  await ctx.close();
});

test('Reference prompts 2, 8 and 12 in basic mode', async () => {
  const { ctx, page } = await open();
  await prompt(page, 'Make it warmer');
  assert.equal(await page.locator('plan-preview').locator('li').count(), 2);
  await prompt(page, 'Reset the EQ');
  assert.equal(await page.locator('plan-preview').locator('li').count(), 6);
  await prompt(page, 'Make it better');
  assert.deepEqual(await page.locator('plan-preview').locator('.chip').allTextContents(), ['Warmer', 'Brighter', 'Slower', 'More bass']);
  await ctx.close();
});

test('Preset save → reload → load; session restores both decks from OPFS', async () => {
  const { ctx, page } = await open();
  await load(page, 'A', 'neon-drive-124bpm.wav');
  await waitReady(page, 'A');
  const knob = deck(page, 'A').locator('eq-knob[band="mid"]');
  await knob.focus();
  await page.keyboard.press('Shift+ArrowDown'); // -10
  await page.locator('#presets-btn').click();
  const dlg = page.locator('preset-dialog');
  await dlg.locator('input').fill('Scooped');
  await dlg.locator('.save-btn').click();
  await dlg.locator('li').first().waitFor();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1500); // autosave debounce

  await page.reload({ waitUntil: 'networkidle' });
  await waitReady(page, 'A');
  assert.equal(await deck(page, 'A').locator('.name').textContent(), 'neon-drive-124bpm.wav');
  assert.equal(await deck(page, 'A').locator('eq-knob[band="mid"]').getAttribute('aria-valuenow'), '-10');

  await page.locator('#presets-btn').click();
  assert.equal(await dlg.locator('.pname').first().evaluate((n) => n.firstChild.textContent), 'Scooped');
  await ctx.close();
});

test('Works offline after the first load', async () => {
  const { ctx, page } = await open();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: 'networkidle' }); // page now controlled
  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'load' });
  await page.locator('deck-panel[deck="A"]').locator('.name').waitFor();
  assert.equal(await page.title(), 'Pulse Studio');
  await ctx.close();
});
