# Victoria Decides 2026

Independent, responsive Victorian election coverage for GitHub Pages. Features the race to 45, an 88-seat distribution, party totals, seat explorer, searchable/sortable electorate results, persistent saved seats, deep links, accessible result dialogs, dark/light themes and JSON download.

## Results and provenance

`scripts/fetch-results.mjs` retrieves **public structured result facts** from the ABC News 2026 Victorian election results page. It does not copy articles, analysis or branding. Every published snapshot carries its source URL and original timestamp. No private API key is required. This is a public-page integration, not an official VEC feed or a guaranteed service; source changes can break it.

- All 88 known electorates must be present and uniquely named.
- Seat totals must agree with the source's count of seats in doubt.
- Media calls, leads and final results are distinct. A leading candidate never automatically becomes a seat won.
- Predicted vote shares and polling projections are not imported.
- Statewide primary vote totals and the full party breakdown are imported from the public party totals page only when its source timestamp matches the overview and its seat counts reconcile. An out-of-sync breakdown is withheld.
- Raw candidate first-preference totals are unavailable in the current overview snapshot and remain unavailable in the interface. Links open the detailed source. No rounded-percentage estimates are substituted.
- Liberal/National seat totals are shown as combined Coalition totals if a split is not provided.
- Statewide percent counted is the source's published value, never an average of electorate percentages.
- A failed request, invalid payload, pre-count reset after live results, or older live snapshot retains the last verified file.
- `data/health.json` records the last retrieval attempt separately from `results.json`'s source update time. The interface labels source updates over 20 minutes old as delayed, even when the page itself is connected.
- Upper house results are not inferred from Assembly results.

The [VEC](https://www.vec.vic.gov.au/results) is the authority for official declarations. The [public result source](https://www.abc.net.au/news/elections/vic/2026/results) is credited throughout the application. A zero-result source snapshot is displayed as awaiting published results, even after polling closes.

## Automatic publication

A single workflow, `.github/workflows/pages.yml`, fetches, validates, commits the data and **deploys the exact snapshot in the same run**. This avoids relying on bot commits to trigger another workflow (GitHub suppresses most such triggers). Pushes and manual workflow runs also refresh and publish.

GitHub Actions schedules have a five-minute minimum and may be delayed. The page checks the published JSON every 30 seconds; that is not a promise that the upstream source or Pages deployment has changed. The election schedule runs during the November/December count window; the date gate prevents source fetching outside 28 November–19 December 2026. Disable the schedule after the count.

Pages must use GitHub Actions as its publishing source. Only index.html, assets and public data are uploaded; repository metadata and scripts are excluded.

## Local validation

Node 24+ recommended.

```sh
node --check assets/js/app.js
node --test scripts/results.test.mjs
node scripts/fetch-results.mjs
```

To validate a saved source response without a network request:

```sh
RESULTS_HTML_FILE=/absolute/path/source.html node scripts/fetch-results.mjs
```

Tests cover zero results, leads vs wins, provisional vs final calls, incomplete responses, source failures and stale/reset protection. Test fixtures are synthetic and are not deployed as results.

Serve the repository root with a static HTTP server for local use. No framework, dependencies or build step is required.
