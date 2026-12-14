# Security & privacy

## Data-handling model

Shift Happens is a **local-only** application:

- Files you load (survey exports, offering exports, rosters, sessions) are
  parsed **in the browser on your device**. There is no server, no account,
  no analytics, and no network request carries your files anywhere.
- The only remote resource is Google Fonts (cosmetic; the app falls back to
  system fonts offline). The icon and CSV libraries are vendored in
  `vendor/` at pinned versions, so there is no runtime CDN dependency.
- **Autosave** writes a *redacted* session (e-mail addresses, survey notes,
  PUIDs, phone numbers, the import report, and change-request notes removed)
  to this browser's
  `localStorage` only. It can be turned off or cleared from the start
  screen, and starting a new session clears it. Other people who use the
  same browser profile on a shared machine could read that local copy —
  clear it when you finish on a shared computer.
- **Manual session files (`.json`) are the sensitive artifact.** By design
  they contain the full roster including e-mail addresses and survey notes
  from department imports. Treat them like the spreadsheets they came from:
  store them in your department's approved locations, share only with
  people who need them, and prefer the schedule-only HTML export for
  posting. (The **HTML export** contains only names, courses, and times.)
- **Raw exports must never be committed.** Qualtrics/UniTime downloads
  contain PUIDs and phone numbers. `.gitignore` ignores root-level
  CSV/JSON files plus common raw-export names (re-including only the two
  synthetic samples, `sample_math_practice.csv` and
  `anonymized_mrr_scheduler_input.csv`), but treat that as a safety net,
  not a guarantee — check `git status` before every commit, and never
  attach real exports to issues or pull requests.

## What the code does to protect you

- All file-derived strings are HTML-escaped before rendering; handler
  arguments travel via `data-*` attributes, not interpolated code.
- Session import validates structure before touching state, so a malformed
  or tampered file errors out instead of half-loading.
- Library code is pinned and vendored (no `@latest`, no mutable CDN URLs).

## Reporting a vulnerability or privacy issue

Please **do not** open a public issue containing exploit details or anyone's
personal data. Instead, contact the repository owner privately (GitHub
profile: [drjchen1](https://github.com/drjchen1)) with:

1. a description of the problem,
2. steps to reproduce using **synthetic** data only, and
3. the impact you believe it has.

Expect an acknowledgement within a few days. Fixes will be released as
ordinary commits; if your copy is affected, update by pulling the latest
`main` (or re-downloading the files).

## Supported versions

Only the latest `main` is supported. Because the app is static files with no
server component, “upgrading” means replacing your copy with the current
files — your saved sessions remain compatible (version-stamped JSON;
unknown future versions are rejected with an explanation rather than
mis-loaded).
