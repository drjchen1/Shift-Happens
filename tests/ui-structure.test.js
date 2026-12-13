const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const exists = rel => fs.existsSync(path.join(root, rel));

test('browser libraries are vendored and pinned (no mutable CDN)', () => {
  const index = read('index.html');
  const help = read('Shift_Happens_Help.html');
  for (const [name, source] of [['index.html', index], ['Shift_Happens_Help.html', help]]) {
    assert.doesNotMatch(source, /unpkg\.com/, `${name} should not load from unpkg`);
    assert.doesNotMatch(source, /cdnjs/, `${name} should not load from cdnjs`);
    assert.doesNotMatch(source, /@latest/, `${name} must not use a @latest dependency`);
  }
  assert.match(index, /vendor\/lucide\.min\.js/, 'index.html should load vendored Lucide');
  assert.match(index, /vendor\/papaparse\.min\.js/, 'index.html should load vendored PapaParse');
  assert.ok(exists('vendor/lucide.min.js'));
  assert.ok(exists('vendor/papaparse.min.js'));
  assert.match(read('vendor/README.md'), /0\.469\.0/, 'vendored Lucide version should be documented');
  assert.match(read('vendor/README.md'), /5\.3\.2/, 'vendored PapaParse version should be documented');
});

test('script load order matches the documented contract', () => {
  const index = read('index.html');
  const at = marker => index.indexOf(marker);
  assert.ok(at('vendor/lucide.min.js') > -1 && at('vendor/lucide.min.js') < at('scheduler-constraints.js'));
  assert.ok(at('scheduler-constraints.js') < at('department-import.js'));
  assert.ok(at('department-import.js') < at('app.js'));
  assert.ok(at('app.js') < at('scheduler-ui.js'));
  assert.ok(at('scheduler-ui.js') < at('ui.js'), 'ui.js must load last');
});

test('no native alert()/confirm() dialogs remain in app code', () => {
  for (const rel of ['ui.js', 'app.js', 'scheduler-ui.js', 'scheduler-constraints.js', 'department-import.js']) {
    const source = read(rel);
    assert.doesNotMatch(source, /\balert\s*\(/, `${rel} should use toasts, not alert()`);
    assert.doesNotMatch(source, /\bconfirm\s*\(/, `${rel} should use showConfirm(), not confirm()`);
  }
  const ui = read('ui.js');
  assert.match(ui, /function showToast\(/, 'ui.js should define showToast');
  assert.match(ui, /function showConfirm\(/, 'ui.js should define showConfirm');
  assert.match(ui, /function refreshIcons\(/, 'ui.js should guard icon rendering via refreshIcons');
});

test('click-to-assign popup contract spans markup, UI, and engine', () => {
  const index = read('index.html');
  const ui = read('ui.js');
  const app = read('app.js');
  for (const id of ['assign-modal', 'assign-modal-title', 'assign-modal-summary', 'assign-slot-list', 'assign-modal-note']) {
    assert.match(index, new RegExp(`id="${id}"`), `index.html missing #${id}`);
  }
  assert.match(ui, /function openAssignModal\(/, 'ui.js should define openAssignModal');
  assert.match(ui, /getPlacementOptions\(/, 'popup should read placement options from the engine');
  assert.match(ui, /assignStaffToSlot\(/, 'popup should assign via the engine API');
  assert.match(ui, /allowUnavailable/, 'popup should pass explicit override intent');
  assert.match(ui, /handleRosterCardClick\(/, 'roster cards should open the popup on click');
  assert.match(app, /getPlacementOptions\(instructorId\)/, 'app.js should define getPlacementOptions');
  assert.match(app, /assignStaffToSlot\(instructorId, slotId/, 'app.js should define assignStaffToSlot');
});

test('user-derived strings are escaped in render templates', () => {
  const ui = read('ui.js');
  assert.match(ui, /escAttr\(inst\.name\)/, 'preview/roster names must be attribute-escaped');
  assert.match(ui, /escHtml\(displayName\)/, 'grid display names must be HTML-escaped');
  assert.match(ui, /data-course="\$\{escAttr\(course\)\}"/, 'course chips must pass values via dataset');
  const schedulerUi = read('scheduler-ui.js');
  assert.match(schedulerUi, /&quot;/, 'import summary escaping should cover quotes');
});

test('autosave is redacted and opt-out-able', () => {
  const ui = read('ui.js');
  const index = read('index.html');
  assert.match(ui, /AUTOSAVE_KEY/, 'ui.js should define the autosave storage key');
  assert.match(ui, /redactPrivate: true/, 'autosave should request redacted exports');
  assert.match(index, /id="autosave-toggle"/, 'start screen should expose the autosave toggle');
  assert.match(index, /id="autosave-restore"/, 'start screen should expose draft restore');
  assert.doesNotMatch(ui, /storageSet\(AUTOSAVE_KEY, window\.scheduler\.exportSessionJSON\(\)\)/,
    'autosave must not store the full (unredacted) session');
});

test('accessibility contracts are present in markup and CSS', () => {
  const index = read('index.html');
  const css = read('style.css');
  assert.match(index, /id="confirm-modal"[^>]*role="dialog"/, 'confirm dialog needs dialog semantics');
  assert.match(index, /id="assign-modal"[^>]*role="dialog"/, 'assign dialog needs dialog semantics');
  assert.match(index, /id="roster-search-input"/, 'roster filter needs a labelled input');
  assert.match(index, /for="roster-search-input"/, 'roster filter needs a <label>');
  assert.ok((index.match(/aria-label=/g) || []).length >= 8, 'icon controls should carry aria-labels');
  assert.match(css, /prefers-reduced-motion/, 'CSS should honour reduced-motion');
  assert.match(css, /:focus-visible/, 'CSS should define visible focus');
  assert.match(css, /\.visually-hidden/, 'CSS should provide visually-hidden labels');
});

test('repository hygiene: license, CI, docs, and no stale old/ copy', () => {
  assert.ok(exists('LICENSE'), 'LICENSE file should exist (README claims MIT)');
  assert.ok(exists('.github/workflows/test.yml'), 'CI workflow should exist');
  assert.ok(exists('docs/ARCHITECTURE.md'), 'architecture doc should exist');
  assert.ok(exists('CONTRIBUTING.md'), 'contributing guide should exist');
  assert.ok(exists('SECURITY.md'), 'security/privacy doc should exist');
  assert.equal(exists('old/app.js'), false, 'stale old/ duplicate should be retired (history keeps it)');
  const gitignore = read('.gitignore');
  assert.match(gitignore, /ualtrics/, '.gitignore should cover raw Qualtrics exports');
  assert.match(gitignore, /!sample_math_practice\.csv/, '.gitignore should re-include the synthetic sample');
  assert.match(gitignore, /!package\.json/, '.gitignore should not ignore package.json');
});
