# Vendored browser libraries

Shift Happens runs entirely offline, so its two browser libraries are pinned
and vendored here instead of being loaded from a CDN at runtime. This keeps
"open `index.html`" working with no network and removes a mutable
`@latest` dependency.

| File | Library | Version | Source | License |
|---|---|---|---|---|
| `lucide.min.js` | Lucide icons (UMD build) | 0.469.0 | https://unpkg.com/lucide@0.469.0/dist/umd/lucide.min.js | ISC — see `LUCIDE-LICENSE.txt` |
| `papaparse.min.js` | Papa Parse CSV parser | 5.3.2 | https://cdnjs.cloudflare.com/ajax/libs/PapaParse/5.3.2/papaparse.min.js | MIT — see `PAPAPARSE-LICENSE.txt` |

To upgrade, download the new pinned build over the file above, update this
table, and re-run `npm test`. Google Fonts is still loaded when online for
nicer typography, but the app falls back to system fonts offline.
