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
let activePage = null;
try {
  const puppeteer = (await import('puppeteer-core')).default;
  browser = await launchBrowser(puppeteer);
  const page = await browser.newPage();
  activePage = page;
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

  // Reset the popup/override test mutations so the default trade pair is valid.
  await page.evaluate(() => { undo(); undo(); });
  await new Promise(r => setTimeout(r, 300));

  // Change-requests workspace: create a direct trade, preview, apply.
  await page.evaluate(() => openRequestsModal());
  await page.waitForSelector('#requests-modal', { visible: true, timeout: 5000 });
  await page.click('#requests-new-btn');
  await page.waitForSelector('.req-rotation-row', { timeout: 5000 });
  const rowCount = await page.$$eval('.req-rotation-row', els => els.length);
  assert(rowCount === 2, `new direct request starts with two trade rows (${rowCount})`);
  await page.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove()));
  await page.click('#req-preview-btn');
  await page.waitForSelector('#req-apply-btn', { timeout: 5000 });
  const previewText = await page.$eval('#req-preview-area', el => el.textContent);
  assert(/Preview/.test(previewText), 'trade preview renders before applying');

  // Editing a row after previewing invalidates the stale plan...
  const changedValue = await page.evaluate(() => {
    const sel = document.querySelector('.req-rotation-row .req-rot-slot');
    sel.selectedIndex = sel.selectedIndex === 0 ? 1 : 0;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return sel.value;
  });
  await page.waitForFunction(() => !document.getElementById('req-apply-btn'), { timeout: 5000 });
  assert(true, 'editing a trade row invalidates the stale preview');
  // ...and the edit survives closing and reopening the workspace.
  await page.evaluate(() => closeRequestsModal());
  await page.evaluate(() => openRequestsModal());
  await page.waitForSelector('.req-rotation-row');
  const persistedValue = await page.evaluate(() =>
    document.querySelector('.req-rotation-row .req-rot-slot')?.value);
  assert(persistedValue === changedValue, `row edits persist across close/reopen (${persistedValue})`);
  // Restore a valid pair (receiver must not already hold the target slot) and re-preview.
  await page.evaluate(() => {
    const sch = window.scheduler;
    const rows = [...document.querySelectorAll('.req-rotation-row')];
    const insts = rows.map(r => sch.findInstructor(r.querySelector('.req-rot-instructor').value));
    outer: for (const sa of insts[0].assignments) {
      for (const sb of insts[1].assignments) {
        if (sa !== sb && !insts[0].assignments.includes(sb) && !insts[1].assignments.includes(sa)) {
          const s0 = rows[0].querySelector('.req-rot-slot');
          s0.value = sa; s0.dispatchEvent(new Event('change', { bubbles: true }));
          const s1 = rows[1].querySelector('.req-rot-slot');
          s1.value = sb; s1.dispatchEvent(new Event('change', { bubbles: true }));
          break outer;
        }
      }
    }
  });
  await page.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove()));
  await page.click('#req-preview-btn');
  await page.waitForSelector('#req-apply-btn', { timeout: 5000 });

  await page.click('#req-apply-btn');
  await page.waitForFunction(
    () => document.getElementById('req-status')?.value === 'applied'
      || (() => { const m = document.getElementById('confirm-modal'); return m && m.style.display !== 'none' && !m.classList.contains('hidden'); })(),
    { timeout: 5000 });
  const needsConfirm = await page.evaluate(() => {
    const m = document.getElementById('confirm-modal');
    return m && m.style.display !== 'none' && !m.classList.contains('hidden');
  });
  if (needsConfirm) {
    await page.evaluate(() => {
      [...document.querySelectorAll('#confirm-modal-buttons button')]
        .find(b => b.textContent.trim() === 'Confirm').click();
    });
  }
  await page.waitForFunction(
    () => document.getElementById('req-status')?.value === 'applied',
    { timeout: 5000 });
  const appliedCount = await page.evaluate(() =>
    window.scheduler.state.changeRequests.filter(r => r.status === 'applied').length);
  assert(appliedCount >= 1, 'applied plan marks the request applied');
  await page.keyboard.press('Escape');
  await new Promise(r => setTimeout(r, 200));

  // Fill-this-slot finder.
  await page.evaluate(() => openFillSlotModal('Mon 09:30'));
  await page.waitForSelector('#fill-modal', { visible: true, timeout: 5000 });
  const candidateRows = await page.$$eval('.fill-candidate-row', els => els.length);
  assert(candidateRows > 0, `fill finder lists candidates (${candidateRows})`);
  await page.keyboard.press('Escape');
  await new Promise(r => setTimeout(r, 200));
  const fillStillOpen = await page.evaluate(() => {
    const m = document.getElementById('fill-modal');
    return m.style.display !== 'none' && !m.classList.contains('hidden');
  });
  assert(!fillStillOpen, 'Esc closes the fill finder');

  // Baseline snapshot + diff are wired.
  const baselineOk = await page.evaluate(() => {
    setBaselineFromUI();
    const diff = window.scheduler.diffSchedules(
      window.scheduler.state.baselineSchedule, window.scheduler.state.schedule);
    return !!window.scheduler.state.baselineAt && typeof diff.added.length === 'number';
  });
  assert(baselineOk, 'baseline can be set and diffed from the UI layer');

  // Plain-text (.txt) MRR-only list upload: sniffing + parsing.
  const txtResult = await page.evaluate(async () => {
    const file = new File(['Doe, Jane 10\nSmith, John\n'], 'mrr_only.txt', { type: 'text/plain' });
    await handleFiles([file]);
    const rows = await readMrrFile(file);
    return { storedAs: (typeof files !== 'undefined' && files.mrr) ? files.mrr.name : null, rows };
  });
  assert(txtResult.storedAs === 'mrr_only.txt', 'a dropped .txt is classified as the MRR-only list');
  assert(txtResult.rows.length === 2
    && txtResult.rows[0].name_last === 'Doe' && txtResult.rows[0].name_first === 'Jane'
    && Number(txtResult.rows[0].hours) === 10
    && txtResult.rows[1].name_last === 'Smith',
    `plain-text MRR list parses to roster rows (${JSON.stringify(txtResult.rows)})`);

  // Starting from an empty roster clears any stale autosave draft.
  await page.evaluate(() => {
    localStorage.setItem('shiftHappensDraft.v1', '{"test":1}');
    window.scheduler.startFromEmpty();
  });
  await new Promise(r => setTimeout(r, 900));
  const autosaveCleared = await page.evaluate(() => localStorage.getItem('shiftHappensDraft.v1') === null);
  assert(autosaveCleared, 'empty roster clears the autosaved draft');

  // MRR-only lists as CSV: headerless, generic-headered, and Dom-style headered.
  const csvVariants = await page.evaluate(async () => {
    const mk = (content, name) => new File([content], name, { type: 'text/csv' });
    return {
      headerless: await readMrrFile(mk('Doe,Jane,10\nSmith,John\n', 'mrr_only.csv')),
      headered: await readMrrFile(mk('Last,First,Hours\nBrown,Bob,5\n', 'staff.csv')),
      domHeader: await readMrrFile(mk('name_last,name_first,Number of hours working in MRR\nTaylor,Tess,7\n', 'mrr.csv')),
    };
  });
  assert(csvVariants.headerless.length === 2
    && csvVariants.headerless[0].name_last === 'Doe' && Number(csvVariants.headerless[0].hours) === 10
    && csvVariants.headerless[1].name_last === 'Smith' && Number(csvVariants.headerless[1].hours) === 10,
    `headerless CSV MRR list parses (${JSON.stringify(csvVariants.headerless)})`);
  assert(csvVariants.headered.length === 1 && csvVariants.headered[0].name_last === 'Brown'
    && Number(csvVariants.headered[0].hours) === 5,
    `headered CSV MRR list parses (${JSON.stringify(csvVariants.headered)})`);
  assert(csvVariants.domHeader.length === 1 && csvVariants.domHeader[0].name_last === 'Taylor'
    && Number(csvVariants.domHeader[0].hours) === 7,
    `Dom-style headered CSV MRR list parses (${JSON.stringify(csvVariants.domHeader)})`);

  assert(pageErrors.length === 0, `no page errors (got: ${pageErrors.join(' | ') || 'none'})`);
  console.log('\nE2E PASS');
} catch (err) {
  console.error('\nE2E FAIL:', err.message);
  try {
    const state = await (async () => {
      const page = activePage;
      return page ? page.evaluate(() => ({
        url: location.href,
        lastPlanError: window.scheduler?.lastPlanError || null,
        toast: document.getElementById('toast-region')?.textContent || '',
        instructorCount: (window.scheduler?.state?.instructors || []).length,
        rotationRows: document.querySelectorAll('.req-rotation-row').length,
        previewHtml: (document.getElementById('req-preview-area')?.innerHTML || '').slice(0, 300),
        requests: (window.scheduler?.state?.changeRequests || []).map(r => ({
          type: r.type, status: r.status, entries: r.entries, participants: r.participants,
        })),
      })) : null;
    })();
    if (state) console.error('diagnostics:', JSON.stringify(state, null, 2));
  } catch (diagErr) { console.error('diagnostics unavailable:', diagErr.message); }
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}
