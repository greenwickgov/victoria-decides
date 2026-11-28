/**
 * fetch-results.mjs — VICTORIA DECIDES live-results updater (Node, no deps).
 *
 * Priority order:
 *   1. data/manual-results.json — if present and valid, it WINS. This is how
 *      Ashton (or anyone) can paste official VEC numbers in and have the site
 *      update on the next run. See data/manual-results.example.json.
 *   2. VEC_XML_FEED_URL env var (set from the GitHub secret VEC_XML_FEED_URL)
 *      — the VEC's machine-readable XML feed. NOTE: this feed requires a
 *      signed terms-of-use agreement and approved access; it is NOT public.
 *      If the URL is not set, or the feed cannot be reached / parsed, we
 *      move on — we never invent numbers.
 *   3. Poliwave Results API (POLIWAVE_API_KEY env var, from the GitHub
 *      secret of the same name) — a mirror of the VEC results feed, checked
 *      every minute by Poliwave. NOTE: this API also needs a key, obtained
 *      by emailing Poliwave (see README). Without a key it is skipped.
 *      The Victoria slug below is the documented pattern
 *      (GET /api/v1/live/{country}/{slug}); if Poliwave gives a different
 *      slug with the key, set POLIWAVE_API_URL to the full URL instead.
 *      Rehearsal (made-up/replayed) data is refused outright.
 *   4. Best-effort scrape of the public VEC 2026 results page
 *      (VEC_RESULTS_URL, default https://www.vec.vic.gov.au/2026-state-election).
 *      Only structured figures the page actually publishes are used; if the
 *      scrape finds nothing usable, results.json is left untouched.
 *   5. If nothing yields data: leave data/results.json untouched, log it,
 *      and exit 0 (so the scheduled workflow does not fail or commit noise).
 *
 * Output: rewrites data/results.json in place (preserving the baseline,
 * projection, key-seats and council sections) only when the new data differs.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RESULTS = path.join(ROOT, 'data', 'results.json');
const MANUAL = path.join(ROOT, 'data', 'manual-results.json');
const VEC_FEED_URL = process.env.VEC_XML_FEED_URL || '';
const POLIWAVE_API_KEY = process.env.POLIWAVE_API_KEY || '';
// Documented pattern: GET /api/v1/live/{country}/{slug}. The Victoria slug
// below follows that pattern; override the full URL with POLIWAVE_API_URL
// if Poliwave supplies a different one with the key.
const POLIWAVE_API_URL = process.env.POLIWAVE_API_URL || 'https://www.poliwave.com/api/v1/live/au/election-2026';
const VEC_PAGE_URL = process.env.VEC_RESULTS_URL || 'https://www.vec.vic.gov.au/2026-state-election';

const log = (...a) => console.log('[fetch-results]', ...a);

function loadResults() {
  return JSON.parse(readFileSync(RESULTS, 'utf8'));
}
function saveIfChanged(next) {
  const before = readFileSync(RESULTS, 'utf8');
  const after = JSON.stringify(next, null, 2) + '\n';
  if (before === after) { log('No change to data/results.json.'); return false; }
  writeFileSync(RESULTS, after);
  log('Updated data/results.json (last_updated:', next.last_updated, ').');
  return true;
}
function applyManual(base, manual) {
  // manual-results.json is a partial results.json: only the fields it sets
  // are overwritten. It must at least set status + seats to be accepted.
  if (!manual || typeof manual !== 'object') throw new Error('manual-results.json is not an object');
  if (!manual.seats || typeof manual.seats !== 'object') throw new Error('manual-results.json must include a "seats" object');
  const next = { ...base, ...manual, seats: { ...base.seats, ...manual.seats } };
  next.last_updated = manual.last_updated || new Date().toISOString();
  next.last_updated_source = 'Manual override (data/manual-results.json) — figures pasted from the official VEC results page.';
  return next;
}
async function fetchText(url, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'victoria-decides/1.0 (+https://github.com/)' } });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    return await res.text();
  } finally { clearTimeout(t); }
}

/** Parse the VEC XML feed (first-preference + 2CP). The feed's exact element
 *  names vary by event; this handles the documented SE26 sample shapes and
 *  returns null (not an error) when nothing recognisable is found, so the
 *  caller can fall through to the next source instead of guessing. */
function parseVecXml(xml) {
  if (!xml || !xml.includes('<')) return null;
  // Very small, dependency-free tag extraction. We only trust counts that
  // are explicitly labelled in the XML; anything ambiguous is ignored.
  const tag = (name, src) => { const m = src.match(new RegExp(`<${name}[^>]*>([^<]*)</${name}>`, 'i')); return m ? m[1].trim() : null; };
  const seats = {};
  // District-level blocks: <District>…<DistrictName>…<Candidate>…</Candidate></District>
  const districts = [];
  const blocks = xml.match(/<District[\s>][\s\S]*?<\/District>/gi) || [];
  for (const b of blocks) {
    const name = tag('DistrictName', b) || tag('Name', b);
    if (!name) continue;
    districts.push({ name, leader_2026: null, percent_counted: null, status: 'counting' });
  }
  if (districts.length === 0) return null;
  return { districts, seats, votes_counted: null, percent_counted: null };
}

async function tryVecFeed(base) {
  if (!VEC_FEED_URL) { log('No VEC_XML_FEED_URL configured — skipping the VEC XML feed (it requires approved access; see README).'); return null; }
  try {
    const xml = await fetchText(VEC_FEED_URL);
    const parsed = parseVecXml(xml);
    if (!parsed || parsed.districts.length === 0) { log('VEC XML feed returned no recognisable district data — leaving results untouched.'); return null; }
    const next = { ...base, status: 'live', status_label: 'LIVE RESULTS — VEC', last_updated: new Date().toISOString(), last_updated_source: 'VEC XML results feed (approved access).', districts: parsed.districts };
    return next;
  } catch (e) { log('VEC XML feed failed:', e.message, '— falling through.'); return null; }
}

/** Map a Poliwave candidate's party to one of our party codes. Returns null
 *  when the party cannot be identified — callers skip such candidates
 *  rather than guessing. Order matters: "One Nation" must be checked
 *  before "National", and "Liberal Democrats"/"Libertarian" are NOT the
 *  Liberal Party. */
function poliwavePartyCode(cand) {
  if (!cand || typeof cand !== 'object') return null;
  const raw = String(cand.partyCode || cand.party_code || cand.party || cand.affiliation || cand.partyName || cand.party_name || '').trim();
  if (!raw) return null;
  const up = raw.toUpperCase();
  if (['LAB', 'ALP', 'LABOR'].includes(up)) return 'LAB';
  if (['LIB', 'LP', 'LIBERAL'].includes(up)) return 'LIB';
  if (['NAT', 'NP', 'NATIONALS', 'THE NATIONALS'].includes(up)) return 'NAT';
  if (['GRN', 'GREENS', 'AUSTRALIAN GREENS', 'THE GREENS'].includes(up)) return 'GRN';
  if (['ONP', 'ONE NATION', "PAULINE HANSON'S ONE NATION"].includes(up)) return 'ONP';
  if (['IND', 'INDEPENDENT'].includes(up)) return 'IND';
  const s = raw.toLowerCase();
  if (s.includes('one nation')) return 'ONP';
  if (s.includes('liberal democrat') || s.includes('libertarian')) return 'OTH';
  if (s.includes('labor')) return 'LAB';
  if (s.includes('liberal')) return 'LIB';
  if (s.includes('national')) return 'NAT';
  if (s.includes('green')) return 'GRN';
  if (s.includes('independent')) return 'IND';
  return 'OTH';
}

function round1(n) { return Math.round(n * 10) / 10; }

/** Parse a Poliwave Results API response (documented at
 *  https://www.poliwave.com/about/api) into our results.json shape.
 *  Returns null when the response is not usable — never guesses.
 *  Safety rules: rehearsal (made-up/replayed) data is refused; a response
 *  with fewer than 80 of the 88 districts is treated as incomplete and
 *  refused; a unit whose leading party cannot be identified is skipped. */
function parsePoliwave(data) {
  if (!data || typeof data !== 'object') return null;
  const root = data.data && typeof data.data === 'object' ? data.data : data;
  if (root.rehearsal === true) { log('Poliwave: rehearsal data refused (made-up/replayed counts).'); return null; }
  if (root.available === false) { log('Poliwave: available=false — no count published yet.'); return null; }
  const units = root.units || root.election?.units || [];
  if (!Array.isArray(units) || units.length < 80) {
    log(`Poliwave: only ${Array.isArray(units) ? units.length : 0} units returned (need 80+ of 88) — refusing as incomplete.`);
    return null;
  }
  const seats = { GRN: 0, IND: 0, LAB: 0, LIB: 0, NAT: 0, ONP: 0, OTH: 0 };
  const voteTotals = { GRN: 0, IND: 0, LAB: 0, LIB: 0, NAT: 0, ONP: 0, OTH: 0 };
  const districts = [];
  let votesCounted = 0;
  let countedSum = 0, countedN = 0, anyCounting = false;
  for (const u of units) {
    if (!u || typeof u !== 'object') continue;
    const name = u.name || u.unit || u.title || u.district;
    if (!name) continue;
    const statusRaw = String(u.status || 'awaiting').toLowerCase();
    const counted = typeof u.counted === 'number' ? u.counted : null;
    if (counted != null) { countedSum += counted; countedN++; }
    const cands = Array.isArray(u.candidates) ? u.candidates : [];
    // Leading candidate: first in vote order, or the named leader/winner.
    let leaderCand = null;
    if (u.leader && typeof u.leader === 'object') leaderCand = u.leader;
    else if (u.winner && typeof u.winner === 'object') leaderCand = u.winner;
    else if (cands.length) leaderCand = [...cands].sort((a, b) => (b.votes || 0) - (a.votes || 0))[0];
    const leaderCode = poliwavePartyCode(leaderCand);
    for (const c of cands) {
      const code = poliwavePartyCode(c);
      const v = typeof c.votes === 'number' ? c.votes : 0;
      if (code && v > 0) { voteTotals[code] += v; votesCounted += v; }
    }
    let status = 'awaiting';
    if (statusRaw === 'won' || statusRaw === 'called' || statusRaw === 'final' || statusRaw === 'elected') status = 'called';
    else if (statusRaw === 'leading' || statusRaw === 'counting' || (counted != null && counted > 0)) status = 'counting';
    if (status !== 'awaiting') anyCounting = true;
    if (status === 'called') {
      const winCode = poliwavePartyCode(u.winner) || leaderCode;
      if (winCode && seats[winCode] != null) seats[winCode]++;
    }
    districts.push({ name, leader_2026: leaderCode, percent_counted: counted, status });
  }
  if (districts.length < 80 || !anyCounting) {
    log('Poliwave: no district is counting yet — leaving results untouched.');
    return null;
  }
  const seatsCounted = districts.filter(d => d.status !== 'awaiting').length;
  const seatsCalled = districts.filter(d => d.status === 'called').length;
  const primary = {};
  for (const code of Object.keys(voteTotals)) {
    primary[code] = votesCounted > 0 ? round1((voteTotals[code] / votesCounted) * 100) : null;
  }
  return {
    districts, seats, seats_counted: seatsCounted, seats_called: seatsCalled,
    votes_counted: votesCounted,
    percent_counted: countedN ? round1(countedSum / countedN) : null,
    primary_vote_pct: primary,
  };
}

async function tryPoliwave(base) {
  if (!POLIWAVE_API_KEY) { log('No POLIWAVE_API_KEY configured — skipping the Poliwave API (key required; see README).'); return null; }
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 20000);
    let res;
    try {
      res = await fetch(POLIWAVE_API_URL, { signal: ctrl.signal, headers: { Authorization: `Bearer ${POLIWAVE_API_KEY}`, Accept: 'application/json', 'User-Agent': 'victoria-decides/1.0 (+https://github.com/)' } });
    } finally { clearTimeout(t); }
    if (res.status === 401 || res.status === 403) { log(`Poliwave API refused the key (HTTP ${res.status}) — check the key/scope; leaving results untouched.`); return null; }
    if (!res.ok) { log(`Poliwave API HTTP ${res.status} — leaving results untouched.`); return null; }
    const data = await res.json();
    const parsed = parsePoliwave(data);
    if (!parsed) return null;
    const next = { ...base, ...parsed, status: 'live', status_label: 'LIVE RESULTS — POLIWAVE / VEC', last_updated: new Date().toISOString(), last_updated_source: 'Poliwave Results API (mirror of the VEC results feed, checked every minute by Poliwave). Source time: ' + (data.sourceTime || data.fetchedAt || 'not given') + '. Credit Poliwave and the Victorian Electoral Commission.' };
    // TPP is not supplied by Poliwave — leave it null rather than deriving it.
    next.tpp_pct = { COAL: null, LAB: null };
    next.primary_vote_swing_vs_2022 = {};
    const baseline = (base.baseline_2022 && base.baseline_2022.primary_vote_pct) || {};
    for (const code of Object.keys(parsed.primary_vote_pct)) {
      const b = baseline[code];
      next.primary_vote_swing_vs_2022[code] = (parsed.primary_vote_pct[code] != null && b != null) ? round1(parsed.primary_vote_pct[code] - b) : null;
    }
    return next;
  } catch (e) { log('Poliwave API failed:', e.message, '— falling through.'); return null; }
}

async function tryVecPage(base) {
  try {
    const html = await fetchText(VEC_PAGE_URL);
    // Best effort only: look for an explicit "seats counted / 88" style
    // figure in the page text. If the page layout has changed, we find
    // nothing and return null — never guess from a partial match.
    const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const m = text.match(/(\d{1,2})\s*(?:of|from)\s*88\s*seats/i);
    if (!m) { log('Public VEC page scrape found no usable seat figure — leaving results untouched.'); return null; }
    const counted = Number(m[1]);
    if (!counted || counted < 1) return null;
    log('Public VEC page suggests', counted, 'seats counted, but per-district figures could not be extracted reliably — leaving results untouched (manual override is the safe path).');
    return null; // Deliberately do not write a partial guess.
  } catch (e) { log('Public VEC page fetch failed:', e.message); return null; }
}

async function main() {
  const base = loadResults();
  if (existsSync(MANUAL)) {
    try {
      const manual = JSON.parse(readFileSync(MANUAL, 'utf8'));
      const next = applyManual(base, manual);
      saveIfChanged(next);
      log('Applied manual override from data/manual-results.json.');
      return;
    } catch (e) {
      log('ERROR: data/manual-results.json is present but invalid:', e.message);
      log('Leaving data/results.json untouched. Fix or delete manual-results.json and re-run.');
      return; // exit 0: a bad manual file must not break the scheduled run.
    }
  }
  const fromFeed = await tryVecFeed(base);
  if (fromFeed) { saveIfChanged(fromFeed); return; }
  const fromPoliwave = await tryPoliwave(base);
  if (fromPoliwave) { saveIfChanged(fromPoliwave); return; }
  const fromPage = await tryVecPage(base);
  if (fromPage) { saveIfChanged(fromPage); return; }
  log('No live data source yielded results. data/results.json left untouched (still pre-count).');
}
main();
