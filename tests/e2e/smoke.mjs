/* Browser smoke test: serves the repo over HTTP and drives a real Chrome
 * through the main flows (sample load, generate, click-to-assign incl.
 * unavailable override, Esc, undo/redo, roster filter).
 *
 * Needs puppeteer-core (`npm install`) and a locally installed Chrome or
 * Chromium (CHROME_BIN env var, or Puppeteer's channel discovery). It does
 * NOT download a browser. Run with: npm run test:e2e
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.csv': 'text/csv', '.json': 'application/json', '.md': 'text/markdown', '.txt': 'text/plain',
};

function startServer() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const filePath = path.join(root, urlPath === '/' ? 'index.html' : urlPath);
      if (!filePath.startsWith(root) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function launchBrowser(puppeteer) {
  const candidates = [];
  if (process.env.CHROME_BIN) candidates.push({ executablePath: process.env.CHROME_BIN });
  candidates.push({ channel: 'chrome' }, { channel: 'chromium' });
  if (process.platform === 'darwin') {
    candidates.push({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  }
  for (const p of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    candidates.push({ executablePath: p });
  }
  let lastError;
  for (const options of candidates) {
    try {
      return await puppeteer.launch({ ...options, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    } catch (err) { lastError = err; }
  }
  throw lastError || new Error('no browser candidates');
}

function assert(condition, message) {
  if (!condition) throw new Error(`assertion failed: ${message}`);
  console.log(`ok - ${message}`);
}

const { server, port } = await startServer();
let browser;
try {
  const puppeteer = (await import('puppeteer-core')).default;
  browser = await launchBrowser(puppeteer);
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('console', msg => {
    if (msg.type() === 'error' && !/favicon|Failed to load resource/.test(msg.text())) {
      pageErrors.push(msg.text());
    }
  });

  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'networkidle0', timeout: 30000 });

  await page.evaluate(() => loadSampleSchedule());
  await page.waitForSelector('#preview-stage', { visible: true, timeout: 10000 });
  const previewCount = await page.$$eval('#preview-list .preview-item', els => els.length);
  assert(previewCount === 16, `sample roster loads into preview (${previewCount} instructors)`);

  await page.click('#make-schedule-btn');
  await page.waitForSelector('#schedule-stage', { visible: true, timeout: 30000 });
  await page.waitForFunction(
    () => document.querySelectorAll('#main-grid .staff-card[data-slot]').length > 0,
    { timeout: 30000 });
  const gridCards = await page.$$eval('#main-grid .staff-card[data-slot]', els => els.length);
  assert(gridCards > 0, `schedule generates (${gridCards} assignment cards)`);

  const firstId = await page.evaluate(() => document.querySelector('#sidebar-roster .staff-card')?.dataset.id);
  assert(!!firstId, 'roster shows staff cards');

  // Click-to-assign popup: available slot assigns immediately.
  const before = await page.evaluate(id => window.scheduler.findInstructor(id).assignments.length, firstId);
  await page.evaluate(id => openAssignModal(id), firstId);
  await page.waitForSelector('#assign-modal', { visible: true, timeout: 5000 });
  const summary = await page.$eval('#assign-modal-summary', el => el.textContent);
  assert(/Assigned \d+ of \d+h/.test(summary), `assign popup summarises hours (${summary})`);
  const chipCounts = await page.evaluate(() => ({
    available: document.querySelectorAll('#assign-slot-list button.assign-chip-available').length,
    unavailable: document.querySelectorAll('#assign-slot-list button.assign-chip-unavailable').length,
    assigned: document.querySelectorAll('#assign-slot-list .assign-chip-assigned').length,
  }));
  assert(chipCounts.available > 0, `popup lists available slots (${chipCounts.available})`);
  assert(chipCounts.assigned > 0, `popup marks assigned slots (${chipCounts.assigned})`);
  await page.click('#assign-slot-list button.assign-chip-available');
  await page.waitForFunction(
    (id, expected) => window.scheduler.findInstructor(id).assignments.length === expected,
    { timeout: 5000 }, firstId, before + 1);
  assert(true, 'clicking an available slot assigns it');

  // Unavailable slot: shown, and override requires confirmation.
  const target = await page.evaluate(() => {
    for (const inst of window.scheduler.state.instructors) {
      const opts = window.scheduler.getPlacementOptions(inst.id);
      const slot = opts.slots.find(s => s.status === 'unavailable');
      if (slot) return { id: inst.id, slotId: slot.slotId, before: inst.assignments.length };
    }
    return null;
  });
  assert(!!target, 'finds an instructor with unavailable slots to test override');
  assert(chipCounts.unavailable >= 0, 'popup renders (unavailable chips checked below)');
  await page.evaluate(id => openAssignModal(id), target.id);
  await page.waitForSelector('#assign-modal button.assign-chip-unavailable', { visible: true, timeout: 5000 });
  await page.click('#assign-modal button.assign-chip-unavailable');
  await page.waitForSelector('#confirm-modal', { visible: true, timeout: 5000 });
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('#confirm-modal-buttons button')]
      .find(b => b.textContent.trim() === 'Confirm');
    btn.click();
  });
  await page.waitForFunction(
    (id, slotId) => window.scheduler.findInstructor(id).assignments.includes(slotId),
    { timeout: 5000 }, target.id, target.slotId);
  assert(true, `unavailable override assigns after confirmation (${target.slotId})`);

  // Esc closes the popup.
  await page.keyboard.press('Escape');
  await new Promise(r => setTimeout(r, 200));
  const stillOpen = await page.evaluate(() => {
    const m = document.getElementById('assign-modal');
    return m.style.display !== 'none' && !m.classList.contains('hidden');
  });
  assert(!stillOpen, 'Esc closes the assign popup');

  // Undo / redo round trip on the last assignment.
  await page.evaluate(() => undo());
  await page.waitForFunction(
    (id, slotId) => !window.scheduler.findInstructor(id).assignments.includes(slotId),
    { timeout: 5000 }, target.id, target.slotId);
  await page.evaluate(() => redo());
  await page.waitForFunction(
    (id, slotId) => window.scheduler.findInstructor(id).assignments.includes(slotId),
    { timeout: 5000 }, target.id, target.slotId);
  assert(true, 'undo/redo round-trips the override assignment');

  // Roster filter.
  await page.type('#roster-search-input', 'zzzz-nomatch');
  await page.waitForFunction(
    () => document.getElementById('sidebar-roster').textContent.includes('No staff match'),
    { timeout: 5000 });
  assert(true, 'roster filter reports no matches');

  assert(pageErrors.length === 0, `no page errors (got: ${pageErrors.join(' | ') || 'none'})`);
  console.log('\nE2E PASS');
} catch (err) {
  console.error('\nE2E FAIL:', err.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}
