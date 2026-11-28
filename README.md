# VICTORIA DECIDES

Live results for the **2026 Victorian state election** — Saturday 28 November 2026.
88 Legislative Assembly seats, 45 for a majority. 40 Legislative Council seats
(8 regions × 5).

Dark theme only. Vanilla HTML/CSS/JS — no build step, no CDNs required for core
function, so it works on GitHub Pages and offline once loaded.

![VICTORIA DECIDES logo](assets/logo.png)

> **Unofficial until declared by the VEC.** Nothing on this site is a result
> until the Victorian Electoral Commission publishes it. Polling is labelled
> as polling, and the site shows an honest "awaiting the count" state until
> counting starts at 6pm AEDT (5pm Brisbane) on 28 November 2026.

## What it shows

- **Race to 45** — animated seat bar, party seat totals, seats/votes counted.
- **Statewide primary vote** and **two-party-preferred**, with swing vs 2022.
- **Leaders head-to-head** — Jess Wilson (Liberal, Kew) vs Ben Carroll
  (Labor Premier, Niddrie), with Kew highlighted.
- **Key seats to watch** — Kew plus the ten closest seats from 2022:
  Northcote (LAB 0.22% vs GRN), Bass (LAB 0.24%), Pakenham (LAB 0.39%),
  Mornington (LIB 0.70% vs IND), Benambra (LIB 0.94% vs IND),
  Mildura (NAT 1.18% vs IND), Hastings (LAB 1.35%), Croydon (LIB 1.37%),
  Hawthorn (LIB 1.74%), Polwarth (LIB 1.79%). Margins are two-candidate-
  preferred from the VEC's official 2022 results (via The Count AU).
- **All 88 districts** — searchable, filterable by 2022 holder / region /
  status, sortable by margin, name or % counted. Each row shows the 2022
  holder and margin, the 2026 leader (when counted) and % counted.
- **Legislative Council** — 40 seats, 8 regions, and why it is not callable
  on election night (single transferable vote; count takes weeks).
- **How the count works** — 2CP is an early indication only; preference
  distribution takes weeks; writs due back 19 December 2026.

## How live updates work

```
VEC (official figures)
   │  1. data/manual-results.json (paste official VEC numbers — wins)
   │  2. VEC XML feed (approved access only, see below)
   │  3. Poliwave Results API (key required, see below) — a mirror of the
   │     VEC feed, checked every minute by Poliwave
   │  4. best-effort public VEC page scrape (never guesses)
   ▼
scripts/fetch-results.mjs  →  data/results.json  (committed by GitHub Action)
   ▼  every 2 min, 28 Nov – 19 Dec 2026
GitHub Pages deploy  →  index.html
   ▼  every 30 s, cache-busted fetch
assets/js/app.js  →  updates the DOM in place, flashes seat changes
```

- **Frontend:** `assets/js/app.js` fetches `data/results.json` every 30 seconds
  with a cache-busting query string, updates the DOM without a reload,
  animates seat-count changes, shows a "new data" flash, and handles fetch
  failure gracefully (keeps the last data and shows
  "Connection lost — showing last update at …"). There is also a manual
  Refresh button and a countdown to 6pm AEDT on 28 November 2026.
- **Updater:** `.github/workflows/update-results.yml` runs
  `scripts/fetch-results.mjs` every 2 minutes from 28 November to
  19 December 2026 and commits `data/results.json` only when it changed.
  It also has a manual `workflow_dispatch` trigger.
- **Manual override (the easiest way to get real numbers in):**
  copy `data/manual-results.example.json` to `data/manual-results.json`,
  paste the official VEC figures into it (seats, primary %, TPP, and any
  district leaders), commit it, and the site updates on the next run.
  Delete `manual-results.json` to return to the automatic sources.
  **Never paste invented numbers — only figures the VEC has published.**

## The VEC feed — read this

The VEC's machine-readable XML results feed **requires a signed terms-of-use
agreement and approved access — it is NOT public.** This project does not
have VEC access and does not claim to.

To wire the real feed in:

1. Apply for access at the VEC: https://www.vec.vic.gov.au/about-us/media/2026-results-data-feed
   (sign the terms of use; access was provided from 4 November 2026).
2. In the GitHub repo, add a secret named `VEC_XML_FEED_URL` with the feed
   URL you are given (Settings → Secrets and variables → Actions).
3. The `update-results` workflow already passes that secret to
   `scripts/fetch-results.mjs`, which parses first-preference and 2CP XML
   into `data/results.json`.

If no feed URL is configured, the script logs that clearly, tries the
public VEC page as a best-effort fallback, and — if that yields nothing
usable — leaves `data/results.json` untouched and exits 0. It never
fabricates results.

## The Poliwave API — the only other automatic source found

There is **no free, public, key-free live-results JSON feed** for this
election that we could verify. Every live-results site checked
(Poliwave, The Swing Is On, ElectioMap, Pushbuild, The Count AU, the
Election Booth Atlas, Wikipedia) either reads the VEC's gated feed
itself, has no documented API, or only publishes polls/candidates.
Poliwave is the one exception: it publishes a documented Results API
(https://www.poliwave.com/about/api) returning exactly what its live
page shows — per-district status, leader/winner, % counted and
candidates in vote order, plus seat totals and calls — sourced from the
VEC feed and checked every minute. But it **requires an API key**:
email [email protected] with who you are and how you will use the results.
Each key is for one organisation, is sent only in the `Authorization`
header, and allows 120 requests a minute.

To wire it in:

1. Email Poliwave for a key (allow time for a reply — this is not instant).
2. In the GitHub repo, add a secret named `POLIWAVE_API_KEY` with the key
   (Settings → Secrets and variables → Actions).
3. The `update-results` workflow already passes that secret to
   `scripts/fetch-results.mjs`. The fetcher uses the documented endpoint
   pattern `GET /api/v1/live/{country}/{slug}` — by default
   `https://www.poliwave.com/api/v1/live/au/election-2026`. If Poliwave
   gives you a different slug with the key, add a secret named
   `POLIWAVE_API_URL` with the full URL instead.

Limits, stated plainly:

- This path is **untested end-to-end** — without a key we could only
  verify that the endpoint exists and refuses unauthenticated requests
  (HTTP 401), and that the documented response shape matches the
  parser. The Victoria slug above is the documented pattern, not a
  confirmed URL; a wrong slug just makes the fetcher log the failure
  and fall through to the next source.
- Poliwave is a **third-party mirror of VEC data**, not the VEC itself.
  Its seat calls are Poliwave's own calls (labelled as such); the VEC's
  declaration is the official result. The site credits Poliwave and the
  VEC when this source is used.
- The API does not supply a two-party-preferred figure, so TPP stays
  blank (null) when this source is used — the fetcher does not derive
  one. Rehearsal (made-up/replayed) data is refused outright, and a
  response covering fewer than 80 of the 88 districts is refused as
  incomplete.
- If no key is configured, the fetcher skips this source silently and
  the site stays in its pre-count state until the manual override or
  the VEC feed supplies figures.

## Deploy to GitHub Pages

1. Create a repo (e.g. `victoria-decides`) and push this folder to `main`.
2. Settings → Pages → Source: **GitHub Actions**.
   (Do not also enable "Deploy from a branch" — the `pages.yml` workflow
   is the deploy source.)
3. Push — the site deploys automatically. The URL will be
   `https://<your-username>.github.io/victoria-decides/`.
4. To test locally: `python3 -m http.server` in this folder, then open
   http://localhost:8000/.

## Data sources

- **Results / count times:** Victorian Electoral Commission —
  https://www.vec.vic.gov.au/ and the VEC 2026 results data feed page above.
  Results begin publication from 6pm AEDT, Saturday 28 November 2026.
- **Live-results mirror (key required):** Poliwave Results API —
  https://www.poliwave.com/about/api — per-district counts from the VEC
  feed, checked every minute. See "The Poliwave API" above.
- **2022 district results (holder, margin, member):** VEC official results
  via The Count AU — https://thecountau.com/vic/seats/
- **District regions:** Wikipedia, "Electoral districts of Victoria" —
  https://en.wikipedia.org/wiki/Electoral_districts_of_Victoria
- **Marginal seats:** 2022 Victorian state election pendulum —
  https://en.wikipedia.org/wiki/2022_Victorian_state_election and
  https://acestrategies.au/victoria-election-2026/seat-projection/
- **Pre-count polling (labelled as polls, never as results):** YouGov MRP
  (News Corp), fieldwork 6–23 Nov 2026, n=3,890 — Coalition 31%, Labor 20%,
  One Nation 21%, Greens 16% primary; TPP Coalition 58–42; ~55 Coalition
  seats projected. Resolve Strategic (The Age), final poll — Coalition 31%,
  One Nation 25%, Labor 20%, Greens 13%.
- **2022 baseline:** Labor 56, Liberal 18, Nationals 9, Greens 4,
  Independents 1 = 88 seats. TPP Labor 55.0% – Coalition 45.0%.
  (District-by-district 2022 winners in `data/districts.json`; where a
  holder or margin could not be verified it is `null` — in the shipped
  file every district has a verified 2022 holder and margin, and every
  `member_2022` is filled from The Count AU.)

## Repo layout

```
.
├── index.html                  # the site
├── assets/
│   ├── logo.png                # VICTORIA DECIDES logo (light card in the header)
│   ├── favicon.svg             # dark VD tick mark
│   ├── css/style.css           # dark theme only
│   └── js/app.js               # 30s live refresh, countdown, filters
├── data/
│   ├── results.json            # live state (seeded pre-count; updated by the Action)
│   ├── districts.json          # all 88 districts, 2022 holder/margin/region
│   ├── parties.json            # party names, codes, colours, leaders
│   └── manual-results.example.json
├── scripts/fetch-results.mjs   # Node, no dependencies
└── .github/workflows/
    ├── update-results.yml      # every 2 min, 28 Nov – 19 Dec 2026
    └── pages.yml               # GitHub Pages deploy
```

## Licence

MIT — see `LICENSE`.
