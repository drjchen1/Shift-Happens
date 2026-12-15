# Shift Happens — Architecture & Explanation

This document explains how the application is put together, how scheduling
decisions are made, and where the sharp edges are. It is written for
maintainers and for colleagues adapting the app to another department.

## Table of contents

- [Module map](#module-map)
- [State model](#state-model)
- [Data flow: three ways in](#data-flow-three-ways-in)
- [Scheduling algorithm](#scheduling-algorithm)
- [The click-to-assign popup](#the-click-to-assign-popup)
- [Rendering & dialogs](#rendering--dialogs)
- [Autosave, sessions, exports, printing](#autosave-sessions-exports-printing)
- [Security & privacy model](#security--privacy-model)
- [Testing](#testing)
- [Customizing for another department](#customizing-for-another-department)
- [Known limitations & possible futures](#known-limitations--possible-futures)

## Module map

Shift Happens is a set of classic (non-module) scripts loaded in a fixed
order at the end of `index.html`. There is no bundler, framework, or build
step; each file works in the browser and (where pure) in Node tests.

| Order | File | Responsibility |
|---|---|---|
| 1 | `vendor/lucide.min.js`, `vendor/papaparse.min.js` | Pinned icon + CSV libraries, vendored so the app runs offline. See `vendor/README.md`. |
| 2 | `scheduler-constraints.js` | Pure feasibility analysis → `window.ShiftHappensConstraints.analyze(state, getSlotsForDay, normalizeCourse)`. |
| 3 | `department-import.js` | Pure importer for raw Qualtrics + UniTime + MRR-list exports → `window.ShiftHappensImport` (also `module.exports` for tests). Owns the shared Levenshtein implementation. |
| 4 | `app.js` | `ShiftHappensScheduler` (`window.scheduler`): state, scoring, greedy assignment, MRR coverage, swap + relocation improvement, undo/redo snapshots, all import paths, session (de)serialization + validation, placement API for the popup, change-request plans + group reshuffle solver, baseline/diff. |
| 5 | `scheduler-ui.js` | Small shared renderers: feasibility alerts and the department import summary (`window.ShiftHappensUI`). |
| 6 | `ui.js` | Everything DOM: stage navigation, slot/priority editors, preview roster, grid + sidebar rendering, drag & drop, swap/assign/fill modals, change-requests workspace, toasts/choice dialogs, roster filter, autosave, theme, sample loading, rules-editor wiring. Publishes the global handler functions referenced by inline `on*` attributes. |

`Shift_Happens_Help.html` is a standalone handbook page (its own small inline
script); keep its vendored Lucide reference in sync with the main page.

Why classic scripts instead of ES modules? So `index.html` works from
`file://` by double-click (module CORS rules block sibling module imports
from disk in some browsers) and so the whole app can be shared as loose
files. The cost is a load-order contract — keep it.

## State model

```text
state = {
  instructors: [ { id, name, course, sections, required, assigned,
                   assignments: ["Mon 09:30", ...],   // slot IDs this person holds
                   unavail:     ["Tue 10:30", ...],   // blocked slot IDs
                   isMRR, pref: "Yes"|"No"|"No preference",
                   email?, notes?, importWarning? } ],
  schedule: { Mon: { "09:30": [ { instructorId, name, course, isMRR } ] } },
  history: [snapshot, ...],        // ≤ 50, undo stack (see below)
  redoStack: [snapshot, ...],      // undone states, cleared by any new action
  config: { days, slots, slotsByDay, potentialCore, customCoreCourses,
            selectedCoreCourses, coreCourses, weights{preset, backToBack,
            staffingBalance, courseDiversity, coreCoverage}, halfHourCourses },
  importReport, lastImportError, lastImportIssues, feasibilityReport,
  changeRequests: [ { id, title, type: direct|cycle|group, status,
                      participants, entries, groupTargetCounts,
                      preferredSlotsByInstructor, avoidSlotsByInstructor,
                      includeEmpty, desiredSlots, notes, createdAt, resolvedAt } ],
  changeLog: [ { timestamp, requestId, title, kind, changes[], overrideSlots[] } ],
  baselineSchedule, baselineAt        // snapshot the diff export compares against
}
```

Slot IDs are strings `"Day HH:MM"` (24-hour). Days are `Mon`…`Sun`; times are
whatever the configured day slots are (the built-in grid is hourly `:30`
starts).

**Dual storage, carefully.** Assignments are stored twice: on each instructor
(`assignments`) and in each schedule cell (entry objects). Every mutator in
`app.js` (`assignToSlot`/`unassignFromSlot`, `moveStaff`, `swapStaff`,
`removeStaffFromSlot`, `assignStaffToSlot`, optimizer swaps/relocations) is
responsible for keeping both in sync; `syncInstructorCounts()` rewrites the
cached `assigned` counter from `assignments.length` after bulk operations and
imports, and the score/alert UI reads `assignments.length` directly.
Schedule entries carry `instructorId` so duplicate display names stay
distinct; legacy entries without IDs are upgraded when the name is
unambiguous, or — for duplicate names — when course + held-slot + MRR
signals pick a unique instructor (`hydrateLegacyScheduleEntries`);
name-only matching refuses ambiguous duplicates so removals can't
delete the wrong person's entry.

**Undo/redo.** `saveHistory()` pushes a deep snapshot *before* a mutation and
clears the redo stack. `undo()` pushes a snapshot of the live state onto the
redo stack, pops history, and restores; `redo()` is the mirror image. Both
cap history at 50 snapshots. Note the historical quirk this preserves: the
top of `history` is the state *before* the last action (the initial
post-generation snapshot is saved at the end of `runScheduler`); `undo()`
restores the popped pre-action snapshot and stops at
`history.length <= 1` (that baseline). Snapshots also carry
`changeRequests`/`changeLog`, so undoing an applied plan reverts its
request status and log entry too.

## Data flow: three ways in

1. **Consolidated CSV** (`processSingleFile` in `app.js`). Headers
   `Instructor`, `Course`, `Sections`, `Back-to-Back Preference`,
   `Total Unavailability` (case variants tolerated). Rows are validated
   one by one: blank rows ignored, missing names skipped, invalid
   sections/unavailability tokens reported back and shown in the preview's
   import summary (`singleFileIssues`) rather than failing the whole upload.
2. **Department files** (`department-import.js`, pure functions):
   Qualtrics exports (both known layouts; repeat submissions merged by
   PUID/e-mail/name, latest wins, all name variants kept as aliases) +
   UniTime offerings (not-offered sections skipped, co-taught cells split,
   every overlapped hourly slot blocked) + MRR-only list (CSV rows, pasted
   names, a plain-text `.txt` file, or headerless/headered CSV rows —
   `readMrrFile` in `ui.js` normalizes all of these via `parseMrrList`; unknown-content `.txt` files sniff as the MRR list) →
   `buildRoster({surveys, offerings, mrr, rules})` → instructors +
   a structured `report` rendered by `scheduler-ui.js`. Matching is
   deliberately conservative (`nameScore`): a shared surname with a
   disagreeing first name is *not* a match — the person is flagged instead
   of inheriting a classmate's availability. Department heuristics
   (faculty/coordinator/LTL/MA 15300-undergrad skipping, hours-per-section
   with rounding) live in `DEFAULT_RULES` and can now be overridden from the
   upload screen's *Advanced* section (`collectDepartmentRules` in `ui.js`
   passes them to `buildRoster`).
3. **Legacy three-file path** (`processFiles` in `app.js`): hand-prepared
   people/MRR/teaching CSVs, matched with the older fuzzy matcher. Still
   supported; department files are preferred.

All three converge on `state.instructors` + `ensureInstructorIds()` +
`computeCoreCourses()` + `onPreview` (the roster-review stage).

## Scheduling algorithm

`runScheduler()` in `app.js`:

1. **Feasibility first** (`scheduler-constraints.js`): per instructor,
   `required > available slots` is impossible; per required course, slots
   where *no* qualified instructor/MRR is available are reported as
   `uncoverable-slots` (aggregated per course). The report is shown in the
   schedule view afterwards (`state.feasibilityReport`).
2. **Most-constrained-first greedy**: instructors are ordered by ascending
   available-slot count (ties: more required hours first), then assigned
   round-robin — one hour per round per person — each time to the
   lowest-scoring available slot. Round-robin prevents early instructors
   from starving later ones.
3. **Scoring** is one function, `scorePlacement(person, day, time)`, shared
   by greedy assignment, under-assigned filling, swap evaluation, and
   relocation (lower is better):
   - balance: `occupants² × balanceMultiplier` (prefers emptier slots);
   - diversity: bonus if nobody in the slot teaches the same course;
   - coverage (greedy/fill scoring): bonus for a primary instructor teaching
     a missing required core course (larger when no MRR is present yet to
     claim it). The swap/relocation passes skip this term for speed and
     instead reject any move that would leave a slot's required courses
     uncovered without MRR cover;
   - back-to-back: bonus/penalty if the slot is adjacent to an existing
     assignment that day, per the instructor's preference;
   - soft staffing targets: bonus for filling a slot below its ideal total
     (`slotTargetTotal`), penalty past it, and the coverage bonus already
     accounts for per-course coverage counts (`courseTargets`, default 1)
     via the target-repeated missing list;
   - soft per-person preferred/avoid slots (±250).
   
   The four preset strategies (Balanced, Staff Preference Focus, Even Room
   Load, Subject Coverage Focus) and per-dimension pills map to numeric
   weights in `WEIGHT_SCALES`.
4. **MRR coverage** (`ensureCoverageWithMRR`): slots missing a required core
   course and lacking an MRR person get one — first from unassigned MRR
   capacity, then by moving an MRR person from a slot that doesn't need them.
5. **Fill under-assigned** (`fillUnderAssigned`): anyone still short picks
   their best remaining slot (same scoring).
6. **Improvement passes**: `optimizeSchedule` tries pairwise assignment
   swaps (≤2 passes, coverage-guarded), then `relocateImprovements` tries
   moving single assignments to better slots (≤2 passes, origin-coverage
   guarded). Both strictly improve the shared score and respect
   availability — the *automatic* passes never override a block.

The greedy pass is *not* a global optimizer (no backtracking or
multi-start); the improvement passes polish the result. The displayed
**Schedule Score** is a separate, user-facing metric (Coverage 40% /
Completeness 30% / B2B 20% / Balance 10%, computed in `ui.js` from state).

**Manual overrides.** Drag, swap, and the assign popup may place someone in
an unavailable slot after an explicit confirmation. Those assignments stay
in state, are flagged ⚠ conflict in the grid, appear in Undo history, and
are included in saved sessions — they are visible, not hidden.

## The click-to-assign popup

Goal: filling someone's remaining hours shouldn't require aiming a drag at
the right cell.

- UI (`ui.js`): clicking a sidebar staff card — or its **Assign hours**
  button, or pressing Enter on a focused card — calls
  `openAssignModal(id)`. The modal groups **every active slot** by day
  (`getPlacementOptions` in `app.js` returns `available` / `unavailable` /
  `assigned` per slot). Available slots are buttons; unavailable slots are
  shown dashed with an “Unavailable” label and, when clicked, ask for
  confirmation before assigning with `{ allowUnavailable: true }`; assigned
  slots are inert chips. After each assignment the popup re-renders from
  fresh `getPlacementOptions` data, so counts and statuses stay truthful
  while the window stays open. Esc/× closes and returns focus.
- Engine (`app.js`): `assignStaffToSlot(id, slotId, {allowUnavailable})`
  validates the slot exists in the current schedule, rejects duplicates,
  rejects unavailable slots without the override flag, saves history, keeps
  both assignment stores in sync, and re-renders.
- Roster drags reuse the same method (`handleDrop` detects sidebar-sourced
  drags via the absence of `data-slot` and adds instead of moving/swapping).

## Change requests & assignment plans

Instructor change requests live in `state.changeRequests` and are edited in
the Requests workspace (`ui.js`): an inbox with statuses (new / reviewing /
applied / rejected), search/filter, and a type-specific editor.

- **Direct & cycle trades** are built by `buildRotationPlan` (ordered
  `{instructorId, slotId}` entries; each person receives the next slot).
  Validation rejects duplicate people/slots and slots the person doesn't
  currently hold. Only the listed slots exchange — every other assignment
  the participants hold is preserved — and a warning (not a block) is added
  when a receiving instructor and the slot's current holder share no assigned
  course (courses are compared per `/`-separated token); when exactly one
  side is MRR staff that becomes an info note instead — their covered course
  is dynamic per slot, so crossing courses is expected. Unavailable target
  slots likewise warn and require an explicit override at apply time.
- **Group reshuffles** are solved by `generateGroupReshuffle`: the pool is
  the participants' current slots (or an explicit wish-list, optionally
  plus empty slots from `includeEmpty`), target counts default to current
  hours, unavailable/avoid slots are hard exclusions, preferred slots get a
  large bonus, and actually changing slot gets a modest bonus so a
  "reshuffle" never returns the identity arrangement on ties. Candidates
  come from three deterministic greedy orderings plus pairwise-swap/move
  improvement, scored by the shared `scorePlacement`; state is never
  mutated during solving.
- Every plan is summarized by `summarizeAssignmentPlan` (per-person
  before/after hours, coverage gaps before/after on a cloned schedule,
  unavailable conflicts, assignment-quality delta) and applied by
  `applyAssignmentPlan`: full validation first, one history snapshot, then
  only the affected instructors are rewritten — all-or-nothing, one Undo.
  Applied plans append to `state.changeLog`. Plans survive in session JSON
  (older sessions default to empty); the autosave blanks request notes.

Additional helpers: **trade finder** (`findTradeChain` — DFS over taker/giver chains up to a people cap, availability-feasible only, ranked by plan quality; surfaced as a request type and as a plain move when the desired slot is empty), **candidate schedules** (three preset generations scored by `computeScheduleScore` — the same formula as the ribbon — with the best pre-loaded and the rest switchable), and **rebalance** (creates an ad-hoc group request from a post-generation selection modal, reusing the whole preview/apply/log path). **CSV import/export** of requests (`ui.js`, participants
resolved by exact name/ID, unknown staff rows skipped and counted),
`getFillCandidates(slotId)` powering the click-an-empty-slot finder
(available staff ranked by `scorePlacement`, unavailable staff last behind
an override), and `setBaselineSchedule`/`diffSchedules` (snapshotted at
generation and on session import) powering the “changes since baseline”
text export. Manual drag/swap/assign edits are *not* individually logged;
the baseline diff is what captures them.

## Rendering & dialogs

`app.js` knows nothing about the DOM except Full-View animation hooks; it
calls `this.onPreview(state)` / `this.onRender(state)` /
`this.onImportSession(state)`, which `ui.js` assigns. Rendering rebuilds the
sidebar roster (`renderRoster`, filterable via `#roster-search-input`) and
the grid (one HTML string per render; MRR claim badges and coverage gaps are
derived from **state** during rendering — `getMissingCoreForEntries` — not
by scanning the DOM afterwards).

User-supplied strings (names, courses) are escaped at template insertion
points (`escHtml`/`escAttr` in `ui.js`; the import summary escapes in
`scheduler-ui.js`), and anything passed to an inline handler goes through
`dataset` (`this.dataset.id`, …) rather than string interpolation.
Identifiers generated by the app (`inst-N`) are also escaped defensively.

Native `alert()`/`confirm()` are gone: `showToast()` renders dismissible,
auto-expiring messages into `#toast-region`, and `showChoiceDialog()` /
`showConfirm()` render a real modal dialog (promise-based, focus-trapped,
Esc = cancel) used for availability overrides, destructive confirms, and
the Full/Normal export choice. Icon rendering goes through
`refreshIcons()`, which no-ops if Lucide failed to load — a CDN/library
failure can no longer kill the controller.

Accessibility baseline: option cards and staff/course/constraint chips are
focusable with Enter/Space; dialogs use `role="dialog"`/`aria-modal` with
labelled titles and focus return; icon-only buttons carry `aria-label`s;
the heatmap publishes exact depth as a `title`; `:focus-visible` outlines
and a `prefers-reduced-motion` media query (CSS + skipped Full-View delays
in `app.js`) are included.

## Autosave, sessions, exports, printing

- **Autosave** (`ui.js`): 600 ms after preview/render changes, if the
  start-screen checkbox is on, a session payload with private fields removed
  (`exportSessionJSON({redactPrivate:true, autosave:true})` — e-mail, notes,
  PUID, phone, and the import report are dropped) is written to
  `localStorage["shiftHappensDraft.v1"]`. Nothing leaves the device. The
  start screen offers *Restore autosaved draft* (timestamp shown) and
  *Clear saved draft*; unchecking the box or starting a new session clears
  it. All storage access is wrapped in `try/catch` (private mode / `file://`
  restrictions degrade silently).
- **Manual sessions** (`Save` button) export the *full* state including
  e-mails/notes — see the privacy note in the handbook. Import is validated
  by `validateSessionData` (structure, version stub, per-instructor and
  per-slot shape checks) **before** any state is touched; failures set
  `scheduler.lastImportError` and leave the current schedule untouched,
  instead of half-restoring a malformed file. Legacy sessions without IDs
  are upgraded on import.
- **HTML export** clones the live grid, strips edit controls, and embeds
  the screen CSS plus the **single-source print CSS** read from
  `#print-css-source` in `index.html` — the same stylesheet the app itself
  prints with, so the two can't drift.
- **Printing** uses that same `#print-css-source` block (`@page letter
  landscape`, name-preserving grid rules).
- **CSV export** ("Save This Data" in preview) writes the consolidated
  roster format with proper quoting.

## Security & privacy model

- **Local-only processing.** Files are read with `FileReader`/PapaParse in
  the page; there are no network calls with user data. Fonts are the only
  remote resource, and they are optional (system-font fallback).
- **Vendored, pinned libraries.** Lucide 0.469.0 and PapaParse 5.3.2 are
  committed under `vendor/` with their licenses — no `@latest`, no CDN
  supply-chain surface at runtime. Upgrade deliberately (see
  `vendor/README.md`).
- **Injection resistance.** All CSV/session-derived strings are escaped
  before entering `innerHTML` or attributes; inline handlers receive values
  via `dataset`. There is no `eval`, no remote code, and no CSP would be
  needed for data safety (a CSP would still require removing inline
  handlers — noted as future work).
- **Secrets hygiene.** `.gitignore` ignores root-level CSV/JSON and common
  raw-export names, re-including only the synthetic samples; tests use
  synthetic fixtures exclusively. See `SECURITY.md`.
- **Session files are sensitive.** They can contain e-mails and survey
  notes by design (they are your working draft). The HTML export contains
  only names/courses/times. The autosave is redacted.

## Testing

- `npm test` — Node's built-in runner, zero dependencies, Node 20+.
  `tests/scheduler.smoke.test.js` loads `app.js` in a `vm` context with a
  minimal DOM stub (mirroring browser load order) and covers: conflict
  freedom, duplicate-name safety (including legacy duplicate-name session
  disambiguation), blank-course coverage rejection, feasibility (including
  uncoverable slots), move/swap/remove + one-step-at-a-time undo/redo,
  placement options and overrides, change-request plans (rotation
  validation, atomic apply with status/log revert on undo, group reshuffle,
  fill-slot ranking, baseline diff, session round-trip of
  requests/log/baseline), relocation, session validation/redaction,
  single-file row reporting, fuzzy matching, MRR/custom-course coverage,
  weights/presets, and print/UI structure invariants.
  `tests/department-import.test.js` uses synthetic Qualtrics/UniTime
  fixtures to cover both survey layouts, dedupe (including same-name
  distinct respondents), alias matching, hour rules, coordinator heuristics
  (distinct partners), and skip heuristics.
- `npm run test:e2e` — optional real-browser smoke test
  (`tests/e2e/smoke.mjs`, puppeteer-core + a locally installed Chrome; no
  browser download). It serves the repo, loads the sample, generates,
  opens the assign popup, assigns against an available slot (including an
  unavailable override), closes with Esc, exercises undo/redo and the
  roster filter, runs the change-requests flow (create → preview → stale
  preview invalidation on edit → apply), the fill-slot finder, baseline
  set/diff, `.txt` MRR-list upload, and autosave clearing, and fails on
  any page error. This is the coverage for the DOM-heavy paths that unit
  tests stub out.
- CI (`.github/workflows/test.yml`) runs `npm test` on push/PR.

Known gaps: no visual-regression or print-PDF tests (print CSS is guarded
by source assertions), no automated accessibility audit, and the e2e suite
is a smoke test rather than a full user-journey suite.

## Customizing for another department

- **Hours/rules**: edit `DEFAULT_RULES` in `department-import.js`, or use
  the *Advanced: department hour rules* UI (same values, per-import).
  Course codes in `hoursPerSection` define which courses carry MRR hours.
- **Core-course universe**: `potentialCore` / `halfHourCourses` defaults in
  `app.js` state; users can also pick/add required courses per session.
- **Slot grid**: the hardcoded survey times (`SURVEY_ROW_TIMES`) and the
  `blockedSlots` 07:30–21:30 hourly window in `department-import.js`
  assume the current department's survey. A different survey grid means
  updating those constants (and their tests) together.
- **Scoring feel**: adjust `WEIGHT_SCALES` / presets in `app.js`; the
  on-screen Schedule Score weights live in `renderScheduleSummary` in
  `ui.js`.

## Known limitations & possible futures

- Greedy + local search, not a global optimum; no per-slot staffing
  min/max (room capacity) constraints — balance is a preference, not a cap.
- Feasibility analysis is per-instructor and per-course counts; it does not
  solve the full assignment problem (e.g. Hall-type bottlenecks across
  instructors competing for the same few slots are caught only indirectly).
- Drag & drop is the only grid-editing gesture (touch devices get the
  click-to-assign popup, fill-slot finder, and swap modal instead).
- Group reshuffle is a greedy + local-search solver over the chosen pool,
  not an exact optimizer; very large groups get a good arrangement, not a
  proven-optimal one.
- No redo *history list* UI, no roster sorting options beyond name, no
  multi-schedule scenarios (the baseline diff is the lightweight answer).
- Inline `on*` handlers remain (by design for `file://` simplicity); a CSP
  would require replacing them with delegated listeners.
- The vendor libraries and Google Fonts are the only external-adjacent
  pieces; fonts remain remote-optional.

---

*Questions about behaviour that isn't covered here? Start with the
[handbook](../Shift_Happens_Help.html) for user-facing explanations and
`README.md` for the short version. For data-handling rules, see
`SECURITY.md`.*
