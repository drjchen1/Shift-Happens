# 🗓️ Shift Happens

**Shift Happens** is an intelligent, dynamic web-based staffing and scheduling dashboard designed for clinical and academic rosters. It turns instructor availability, teaching sections, and coverage requirements into an optimized initial schedule with rich live-editing capabilities.

Built with modern **HTML5**, **CSS3**, and vanilla JavaScript (ES6+), Shift Happens runs **entirely in your browser** — no backend, database, account, or build step. Your files are processed locally and never uploaded anywhere.

📖 **New here?** Start with the [visual handbook](Shift_Happens_Help.html) (`Shift_Happens_Help.html`). Developers and the curious should read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## ✨ Key Features

### 🧠 Intelligent optimization & constraints
- 🛡️ **Conflict Armor**: availability overlaps from instructor data are hard constraints for automatic scheduling — nobody is double-booked or placed in a blocked hour.
- 🎯 **Dynamic Course Coverage & MRR Engine**: required core courses (e.g. *MA 15300*, *MA 16100*) must be covered in every slot. Missing courses are covered by MRR staff and labelled dynamically (`MRR / MA 15800, MA 16010`).
- 🔁 **Back-to-Back (B2B) Optimization**: honours per-instructor preferences (`Yes` / `No` / `No preference`) to group or spread consecutive hours.
- 📊 **Real-Time Schedule Score**: live composite of Coverage (40%), Assignment Completeness (30%), B2B Satisfaction (20%), and Balance (10%).
- ⚠️ **Feasibility Check**: before assigning anyone, impossible hour requests, uncoverable slots, and required courses with no eligible cover are explained in the schedule view.
- 🪪 **Stable Instructor Identity**: every instructor has a persistent internal ID, so people who share a display name can be scheduled, moved, swapped, saved, and restored independently.

### 🖱️ Live editing
- 🖐️ **Click-to-Assign Hours** *(new)*: click a staff card in the sidebar (or its **Assign hours** button) to open a placement window listing every active slot — **available** slots assign with one click, **unavailable** slots are shown and can be overridden after a confirmation, and **already-assigned** slots are marked. Overrides stay visible as ⚠ conflict badges on the calendar.
- 🔄 **Drag-and-Drop & Swapping**: drag staff between slots, drag one card onto another to swap, remove assignments with the × on a card, or use the **Swap Staff** modal for distant trades.
- 📥 **Change Requests workspace** *(new)*: track instructor trade requests in an inbox with statuses instead of email threads. Build **direct trades**, **multi-way cycles** (A→B→C→A), or a **group reshuffle** (“X, Y and Z worked something out — auto-arrange their current slots, optionally plus empty slots”), preview the impact (hours, coverage gaps, conflicts, score delta), and apply everything **atomically** with one Undo. Applied plans land in a persistent **change log** saved with your session; requests import/export as CSV. Clicking an empty calendar slot opens a ranked **“fill this slot”** finder, and a **baseline snapshot** powers a “changes since baseline” export.
- 👥 **Filterable Staff Roster**: collapsible sidebar with live progress, B2B badges, tooltips, hover cross-highlighting, a name/course **filter box**, and click-to-locate from the grid.
- 🎯 **Staffing targets & preferences**: optional ideal staff-per-slot and per-course coverage counts (soft preferences, not caps), plus per-person preferred/avoid slots scored alongside back-to-back wishes.
- 🧪 **Candidate schedules & rebalance**: generate three starting schedules (Balanced / Staff-preference / Coverage), compare scores, and pick one; after generating, **Rebalance** re-arranges a selected subset with the group solver while everyone else stays frozen. A **trade finder** request type searches direct swaps and short chains for a desired slot.
- 🌡️ **Availability Heatmap** (with exact depth on hover), **Full View** high-density mode, and **Undo/Redo** (50-state history).
- ⌨️ **Keyboard-friendly**: staff cards, dialogs (Esc to close, focus trapped), course/constraint chips, and slot buttons all work without a mouse; animations respect `prefers-reduced-motion`.

### 💾 Saving, printing & exporting
- 💾 **Autosave draft**: a *redacted* copy (no e-mails or survey notes) is kept in your browser's local storage so a refresh won't lose work — opt out or clear it from the start screen.
- 📄 **Print**: US Letter landscape layout fitting the full schedule on one page with names never truncated.
- 💾 **Session Save & Restore (.json)**: full roster + schedule + settings, with IDs preserved. ⚠️ Sessions include e-mails/survey notes from department imports — share accordingly (the autosave is redacted; HTML export is schedule-only).
- 📤 **Standalone HTML Export**: self-contained read-only calendar (editing controls stripped) in light or dark theme.
- 🌓 **Dark & Light Mode**: remembers your choice on this device; otherwise follows your system preference.

---

## 🧭 Start workflow

| Step | What happens |
| :--- | :--- |
| **1. Choose a source** | Upload a consolidated roster CSV, drop the raw department files (Qualtrics + UniTime + MRR list), build a roster manually, load a saved session, or restore an autosave. **Try sample schedule** loads the practice roster directly when served over HTTP. |
| **2. Review the roster** | Check instructors, required hours, preferences, and unavailable slots. An **Import summary** flags anything that needs a human. |
| **3. Configure the schedule** | Set operating days/times, scheduling priorities, required courses — and, for department imports, the advanced hour rules. |
| **4. Generate and refine** | Create the schedule, read feasibility/coverage alerts, then drag, click-assign, swap, file and apply change requests, undo/redo, save, print, or export. |

---

## ⚙️ Department files (no hand-editing)

`department-import.js` reads the **untouched** exports:

- **Qualtrics survey export(s)** — all three header rows and all columns. Two layouts are recognized:
  - *continuing-TA survey*: one checkbox per (time, day) (`Q1_<row>_<day>`); any mark counts;
  - *TA-screening survey*: one column per time whose value lists unavailable days (`M,T,W,Th,F`).
  
  In the fall, drop both. Repeat submissions (same PUID, e-mail, or name) collapse to the latest; recipient names, embedded-data names, and signatures are kept as matching aliases.
- **UniTime offerings export** for the whole department. Co-taught cells split; every hourly slot a class overlaps is blocked, including non-MRR courses.
- **Special MRR-only TAs**: paste names (one per line, optional hours), drop a plain-text **`.txt`** list (one name per line, optional trailing hours), or drop the list CSV — headered (`name_last`, `name_first`, hours) or headerless `Last,First,Hours` rows, same information as the text list.

Department rules default to the Purdue Mathematics MRR memo (in `DEFAULT_RULES` in `department-import.js`) and can be adjusted **in the UI** under *Advanced: department hour rules* on the upload screen — hours per section by course, rounding, MRR-only hours, TA section-size/coordinator heuristics, LTL exclusion. Faculty are recognised because they never take the TA survey; MA 15300 undergraduates/lecturers are skipped quietly, while graduate TAs teaching 15300 are matched and credited. Teaching TAs missing from every survey are still scheduled (teaching times blocked) and flagged in the import summary.

> **Privacy:** raw exports contain phone numbers and PUIDs. `.gitignore` covers them (root-level CSV/JSON and the usual export names, with the two synthetic samples re-included), and they must never be committed. See [SECURITY.md](SECURITY.md).

### Consolidated CSV format

`Instructor,Course,Sections,Back-to-Back Preference,Total Unavailability` — e.g. `Al Gebra,"MA 15800",2,Yes,"Mon 09:30, Tue 09:30"`. Unavailability entries use `Day HH:MM` (24-hour). Rows that can't be read are reported in the import summary instead of failing silently. The legacy hand-prepared three-file (`people.csv` / `teaching.csv` / `mrr.csv`) workflow still works.

### Scheduling behaviour & manual overrides

Availability is a hard constraint for the *automatic* scheduler. Manual actions (drag, swap, click-to-assign) may be confirmed as overrides when staff have negotiated exceptions; those remain visible with ⚠ conflict badges. The engine uses a constraint-aware, most-constrained-first greedy pass, then improvement passes (pairwise swaps and single-move relocations) against one shared scoring function driven by your chosen priorities. It is a strong local optimum, **not** a guaranteed global optimum — see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#scheduling-algorithm).

---

## 🚀 Quick start

Zero installation. The icon/CSV libraries are **vendored** (`vendor/`), so it works with no network:

- **Double-click** `index.html` in any modern browser, or
- **Serve it** (recommended; enables the direct sample load and font):
  ```bash
  git clone https://github.com/drjchen1/Shift-Happens.git
  cd Shift-Happens
  python3 -m http.server 8000   # then open http://localhost:8000
  # or: npx serve .
  ```

### Sharing with colleagues (GitHub Pages)

Push this repo to GitHub and enable **Settings → Pages → Deploy from branch** (`main`, `/`) — the static site needs no build step. Keep real roster exports out of the repo (see Privacy above); colleagues can load them locally in their own browser.

---

## 📂 Project structure

```
Shift-Happens/
├── index.html                  # Page markup, dialogs, and the single-source print CSS
├── ui.js                       # UI controller: stages, rendering, dialogs, autosave, assign popup
├── app.js                      # Scheduling engine, scoring, legacy import, sessions
├── scheduler-constraints.js    # Feasibility analysis (pure)
├── scheduler-ui.js             # Feasibility + import-summary rendering
├── department-import.js        # Raw Qualtrics + UniTime + MRR list → roster (pure)
├── style.css                   # Layout, themes, components (print CSS lives in index.html)
├── vendor/                     # Pinned Lucide + PapaParse builds + licenses (offline-safe)
├── Shift_Happens_Help.html     # Visual handbook
├── docs/ARCHITECTURE.md        # How it works, for maintainers & the curious
├── tests/                      # Node test suite (+ optional browser smoke test in tests/e2e/)
├── anonymized_mrr_scheduler_input.csv   # Consolidated example input
└── sample_math_practice.csv    # Small practice roster (safe to share)
```

Load order matters and is documented in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#module-map): vendor libraries → constraints → department import → engine → scheduler UI → `ui.js`.

---

## ✅ Tests

```bash
npm test          # Node unit/regression suite (zero dependencies; Node 20+)
npm install       # once, only for the optional browser test below
npm run test:e2e  # optional: real-Chrome smoke test of the main flows (needs Chrome/Chromium)
```

Covered: conflict prevention, custom slot configs, move/swap/remove/undo/redo consistency, duplicate-name safety (stable IDs), CSV parsing + row-level error reporting, session validation & redaction, fuzzy name matching, department-import rules, MRR coverage, feasibility explanations, click-to-assign placement logic, change-request plans (rotation validation, atomic apply, group reshuffle solver, trade-chain finder, fill-slot ranking, baseline diff, staffing targets, soft slot preferences, candidate scoring), print styles, and UI structure/escaping invariants. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#testing) for the honest gaps (the inline UI handlers are exercised by the browser smoke test rather than unit tests).

## 🤝 Contributing & security

See [CONTRIBUTING.md](CONTRIBUTING.md) (setup, conventions, synthetic-data-only rule) and [SECURITY.md](SECURITY.md) (data-handling model and how to report issues). Please never commit real survey/offering exports.

## 📝 License

MIT — see [LICENSE](LICENSE). Vendored libraries keep their own licenses in `vendor/`.
