# Contributing to Shift Happens

Thanks for helping improve the scheduler. This file covers setup, testing,
and the conventions that keep the codebase (and everyone's data) safe.

## Setup

No build step and no runtime dependencies:

```bash
git clone https://github.com/drjchen1/Shift-Happens.git
cd Shift-Happens
npm test        # unit suite — zero installs needed (Node 20+)
```

To try the app, serve the folder (`python3 -m http.server 8000`) or just
open `index.html`. Optional browser smoke test (needs a local Chrome):

```bash
npm install     # installs puppeteer-core only (devDependency; downloads no browser)
npm run test:e2e
```

## Golden rules

1. **Synthetic data only in the repo.** Never commit real Qualtrics/UniTime
   exports, rosters, session files, or screenshots showing real names with
   schedules. `.gitignore` blocks root-level CSV/JSON and common export
   names as a safety net, but the rule is yours to uphold — check
   `git status` before committing. Tests must use invented people.
2. **Keep it dependency-free and offline.** New browser libraries go in
   `vendor/` pinned, with license + version notes (see `vendor/README.md`).
   No CDNs at runtime, no `@latest`.
3. **Respect the script load order** in `index.html`:
   vendor → `scheduler-constraints.js` → `department-import.js` → `app.js`
   → `scheduler-ui.js` → `ui.js`. `app.js` expects
   `window.ShiftHappensImport` (Levenshtein lives there now) and
   `ui.js` expects the DOM above it.
4. **Escape user data.** Anything originating from a file or an input must
   pass through `escHtml`/`escAttr` before touching `innerHTML`, and values
   handed to inline handlers must travel via `dataset`, never string
   interpolation. Add a regression test when you add a template.
5. **Keep the two assignment stores in sync.** If you mutate
   `state.schedule`, mutate `instructor.assignments` too (or use
   `assignStaffToSlot`/`unassignFromSlot`), and keep `assigned` ==
   `assignments.length` (`syncInstructorCounts` after bulk changes).
6. **Tests with behaviour changes.** Bug fixes get a regression test;
   features get unit tests in `tests/` and, for DOM flows, coverage in
   `tests/e2e/smoke.mjs`.

## Style notes

- Plain, readable vanilla JS; match the surrounding file's style. Comments
  explain *why*, briefly. No frameworks, no transpilation.
- Pure logic (parsing, feasibility, scoring) stays in `app.js` /
  `department-import.js` / `scheduler-constraints.js` so Node tests can
  reach it; DOM work stays in `ui.js`/`scheduler-ui.js`.
- User-facing errors go through `showToast` / `showConfirm` in `ui.js` —
  please don't reintroduce `alert()`/`confirm()`.
- Update `README.md`, `Shift_Happens_Help.html`, and
  `docs/ARCHITECTURE.md` when behaviour changes; the handbook is the
  user-facing source of truth.

## Before you open a PR

- [ ] `npm test` passes (and `npm run test:e2e` if you touched UI flows)
- [ ] No real exports/rosters/sessions in the diff (`git status`, `git diff --stat`)
- [ ] New templates escape user data; new dialogs close on Esc
- [ ] Docs/help updated if behaviour, files, or workflows changed

## Reporting bugs / security issues

Bugs: open an issue with steps to reproduce — with a *synthetic* minimal
roster, never real exports. Security/privacy concerns: see `SECURITY.md`
(please don't post exploit details or personal data publicly).
