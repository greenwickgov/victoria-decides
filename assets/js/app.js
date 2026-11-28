/* VICTORIA DECIDES — live updater (vanilla JS, no CDNs, no build step).
   Polls data/results.json every 30s with cache-busting, updates the DOM in
   place, animates seat changes and flashes new data. Never invents numbers:
   when the feed has no results yet, it shows the honest pre-count state.
*/
(function () {
  'use strict';
  var REFRESH_MS = 30000;
  var COUNT_START = new Date('2026-11-28T18:00:00+11:00').getTime();
  var PARTY = { LAB: { name: 'Labor', colour: '#E4002B' }, LIB: { name: 'Liberal', colour: '#0047AB' }, NAT: { name: 'Nationals', colour: '#006644' }, GRN: { name: 'Greens', colour: '#00A651' }, ONP: { name: 'One Nation', colour: '#FF7A00' }, IND: { name: 'Independent', colour: '#9AA3B2' }, OTH: { name: 'Others', colour: '#6B7280' } };
  var COAL = ['LIB', 'NAT'];
  var state = { results: null, districts: null, parties: null, prevSeats: null, lastGood: null, countdown: null };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function fmt(n) { return (n == null ? '—' : Number(n).toLocaleString('en-AU')); }
  function pct(v) { return (v == null ? '—' : Number(v).toFixed(1) + '%'); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function fmtTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d)) return iso;
    var aedt = d.toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    var bris = d.toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', hour: 'numeric', minute: '2-digit' });
    return aedt + ' AEDT (' + bris + ' Brisbane)';
  }

  function fetchJSON(path) {
    return fetch(path + '?_=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + path);
      return r.json();
    });
  }

  function setConn(ok, label) {
    var n = $('conn-status');
    n.textContent = label || (ok ? 'Connected — showing the latest data.' : 'Connection lost — showing last update.');
    n.className = ok ? 'conn-ok' : 'conn-bad';
  }

  function renderStatus(r) {
    var live = r.status === 'live' || r.status === 'counting';
    $('live-label').textContent = live ? 'LIVE' : (r.status === 'pre-count' ? 'PRE-COUNT' : r.status.toUpperCase());
    $('live-label').parentElement.classList.toggle('live', live);
    $('banner-title').textContent = live ? 'LIVE RESULTS — VEC' : r.status_label || 'PRE-COUNT — POLLING PROJECTION ONLY';
    $('banner-text').textContent = live
      ? 'Counting is under way. Figures below are the VEC\'s published counts as at the last update. Unofficial until declared by the VEC.'
      : 'Polls close 6pm AEDT (5pm Brisbane) on Saturday 28 November. No votes have been counted yet. The figures below are polls and a projection — they are not results.';
    $('status-banner').classList.toggle('live', live);
    $('count-status').textContent = live ? 'Counting under way' : 'Awaiting the count';
    $('last-updated').textContent = fmtTime(r.last_updated);
    $('footer-updated').textContent = fmtTime(r.last_updated);
  }

  function renderRace(r) {
    $('seats-counted').textContent = fmt(r.seats_counted);
    $('votes-counted').textContent = fmt(r.votes_counted);
    $('pct-counted').textContent = pct(r.percent_counted);
    var bar = $('seat-bar'); bar.innerHTML = '';
    var total = r.seats_total || 88, counted = 0;
    Object.keys(PARTY).forEach(function (code) {
      var seats = (r.seats && r.seats[code]) || 0; counted += seats;
      if (seats > 0) {
        var seg = el('div', 'seg'); seg.style.width = (seats / total * 100) + '%'; seg.style.background = PARTY[code].colour;
        seg.title = PARTY[code].name + ': ' + seats + ' seats'; bar.appendChild(seg);
      }
    });
    if (counted < total) { var e = el('div', 'seg empty'); e.style.width = ((total - counted) / total * 100) + '%'; e.title = 'Awaiting count'; bar.appendChild(e); }
    bar.setAttribute('aria-label', 'Seat bar: ' + counted + ' of ' + total + ' seats counted');
    var totals = $('party-totals'); totals.innerHTML = '';
    var changed = false;
    if (state.prevSeats) { Object.keys(PARTY).forEach(function (c) { if (((r.seats || {})[c] || 0) !== (state.prevSeats[c] || 0)) changed = true; }); }
    var order = ['LAB', 'LIB', 'NAT', 'GRN', 'ONP', 'IND', 'OTH'];
    order.forEach(function (code) {
      var chip = el('div', 'party-chip' + (changed ? ' flash' : ''));
      chip.appendChild(el('span', 'dot')).style.background = PARTY[code].colour;
      chip.appendChild(el('span', null, PARTY[code].name + ' '));
      chip.appendChild(el('b', null, String((r.seats && r.seats[code]) || 0)));
      totals.appendChild(chip);
    });
    var coal = COAL.reduce(function (s, c) { return s + ((r.seats && r.seats[c]) || 0); }, 0);
    var chip = el('div', 'party-chip' + (changed ? ' flash' : ''));
    chip.appendChild(el('span', null, 'Coalition (LIB+NAT) '));
    chip.appendChild(el('b', null, String(coal) + ' / 45'));
    totals.appendChild(chip);
    state.prevSeats = Object.assign({}, r.seats || {});
    var proj = r.projection;
    $('projection-note').textContent = (r.status === 'pre-count' && proj)
      ? 'Projection: ' + proj.label + ' — ' + (proj.note || '') + ' (' + (proj.pollster || 'polling') + ').'
      : 'Seat totals are VEC counts as at the last update. 45 seats are needed for a majority.';
    var polls = $('polls-body');
    if (proj) {
      polls.innerHTML = '<p><strong>' + esc(proj.label || 'Polling projection') + '.</strong> ' + esc(proj.note || '') + '</p>'
        + '<p>YouGov MRP primary vote: Coalition ' + (proj.primary_vote_pct ? proj.primary_vote_pct.COAL : '—') + '%, Labor ' + (proj.primary_vote_pct ? proj.primary_vote_pct.LAB : '—') + '%, One Nation ' + (proj.primary_vote_pct ? proj.primary_vote_pct.ONP : '—') + '%, Greens ' + (proj.primary_vote_pct ? proj.primary_vote_pct.GRN : '—') + '%; two-party-preferred Coalition ' + (proj.tpp_pct ? proj.tpp_pct.COAL : '—') + '–' + (proj.tpp_pct ? proj.tpp_pct.LAB : '—') + '. '
        + 'Resolve (The Age) final poll: Coalition ' + (proj.resolve_primary_vote_pct ? proj.resolve_primary_vote_pct.COAL : '—') + '%, One Nation ' + (proj.resolve_primary_vote_pct ? proj.resolve_primary_vote_pct.ONP : '—') + '%, Labor ' + (proj.resolve_primary_vote_pct ? proj.resolve_primary_vote_pct.LAB : '—') + '%, Greens ' + (proj.resolve_primary_vote_pct ? proj.resolve_primary_vote_pct.GRN : '—') + '%. '
        + 'Pollster: ' + esc(proj.pollster || '') + '. These are polls — not votes, not results.</p>';
    }
  }

  function renderVotes(r) {
    var wrap = $('primary-bars'); wrap.innerHTML = '';
    var base = (r.baseline_2022 && r.baseline_2022.primary_vote_pct) || {};
    var rows = [['LAB', 'Labor'], ['LIB', 'Liberal'], ['NAT', 'Nationals'], ['GRN', 'Greens'], ['ONP', 'One Nation'], ['OTH', 'Others']];
    var any = false;
    rows.forEach(function (row) {
      var code = row[0], v = r.primary_vote_pct ? r.primary_vote_pct[code] : null;
      if (v != null) any = true;
      var div = el('div', 'vote-row');
      div.appendChild(el('span', null, row[1]));
      var bar = el('div', 'bar'); var fill = el('div', 'fill');
      fill.style.width = (v != null ? v : 0) + '%'; fill.style.background = PARTY[code].colour; bar.appendChild(fill); div.appendChild(bar);
      div.appendChild(el('span', 'pct', pct(v)));
      var swing = r.primary_vote_swing_vs_2022 ? r.primary_vote_swing_vs_2022[code] : null;
      var sw = el('span', 'swing', (swing != null ? 'Swing vs 2022: ' + (swing > 0 ? '+' : '') + swing.toFixed(1) + ' pts' : '2022: ' + (base[code] != null ? base[code].toFixed(2) + '%' : '—')));
      div.appendChild(sw); wrap.appendChild(div);
    });
    $('primary-note').textContent = any ? 'First preferences, Legislative Assembly, as counted so far.' : 'First preferences, Legislative Assembly. Awaiting the count.';
    var tpp = r.tpp_pct || {};
    var lab = tpp.LAB, coal = tpp.COAL;
    $('tpp-lab').style.width = (lab != null ? lab : 50) + '%';
    $('tpp-coal').style.width = (coal != null ? coal : 50) + '%';
    $('tpp-lab-label').textContent = 'LAB ' + (lab != null ? lab.toFixed(1) + '%' : '—');
    $('tpp-coal-label').textContent = 'COAL ' + (coal != null ? coal.toFixed(1) + '%' : '—');
    $('tpp-note').textContent = (lab != null) ? 'Two-party-preferred, as counted so far.' : 'Labor vs Liberal–National Coalition. Awaiting the count.';
    var kew = (r.key_seats || []).find(function (k) { return k.district === 'Kew'; });
    if (kew) $('kew-status').textContent = 'Kew (LIB ' + kew.margin_2022 + '% in 2022): awaiting count';
  }

  function renderKeySeats(r) {
    var wrap = $('key-seats'); wrap.innerHTML = '';
    (r.key_seats || []).forEach(function (k) {
      var d = el('div', 'key-seat');
      d.appendChild(el('h3', null, k.district));
      d.appendChild(el('div', 'margin', k.margin_2022.toFixed(1) + '%'));
      var holder = el('div', 'holder'); holder.innerHTML = '<span class="dot" style="background:' + PARTY[k.holder_2022].colour + '"></span>' + esc(PARTY[k.holder_2022].name) + ' held in 2022 vs ' + esc(PARTY[k.opponent_2022].name);
      d.appendChild(holder);
      if (k.note) d.appendChild(el('p', 'muted', k.note));
      var res = (r.districts || []).find(function (x) { return x.name === k.district; });
      d.appendChild(el('p', 'muted', res && res.leader_2026 ? '2026 leader: ' + res.leader_2026 + ' (' + (res.percent_counted != null ? res.percent_counted + '%' : '—') + ' counted)' : '2026: awaiting count'));
      wrap.appendChild(d);
    });
  }

  function renderDistricts(r) {
    var list = (state.districts && state.districts.districts) || [];
    var byName = {};
    (r.districts || []).forEach(function (x) { byName[x.name] = x; });
    var q = ($('search').value || '').toLowerCase();
    var fp = $('filter-party').value, fr = $('filter-region').value, fs = $('filter-status').value, sort = $('sort-by').value;
    var rows = list.filter(function (d) {
      var live = byName[d.name] || {};
      var status = live.status || 'awaiting';
      if (q && d.name.toLowerCase().indexOf(q) === -1) return false;
      if (fp && d.holder_2022 !== fp) return false;
      if (fr && d.region !== fr) return false;
      if (fs && status !== fs) return false;
      return true;
    });
    rows.sort(function (a, b) {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'counted') return ((byName[b.name] || {}).percent_counted || 0) - ((byName[a.name] || {}).percent_counted || 0);
      return (a.margin_2022 == null ? 99 : a.margin_2022) - (b.margin_2022 == null ? 99 : b.margin_2022);
    });
    $('district-count').textContent = rows.length + ' of 88 districts shown.';
    var tb = $('district-rows'); tb.innerHTML = '';
    rows.forEach(function (d) {
      var live = byName[d.name] || {};
      var tr = document.createElement('tr');
      var status = live.status || 'awaiting';
      var statusLabel = status === 'called' ? 'Called / declared' : status === 'counting' ? 'Counting' : 'Awaiting count';
      tr.innerHTML = '<td><strong>' + esc(d.name) + '</strong>' + (d.member_2022 ? '<br><span class="muted">' + esc(d.member_2022) + ' (2022)</span>' : '') + '</td>'
        + '<td>' + esc(d.region || '—') + '</td>'
        + '<td><span class="dot" style="background:' + (PARTY[d.holder_2022] ? PARTY[d.holder_2022].colour : '#666') + '"></span>' + esc(d.holder_2022 ? PARTY[d.holder_2022].name : '—') + '</td>'
        + '<td>' + (d.margin_2022 != null ? d.margin_2022.toFixed(2) + '%' : '—') + '</td>'
        + '<td>' + esc(live.leader_2026 || 'Awaiting count') + '</td>'
        + '<td>' + (live.percent_counted != null ? live.percent_counted.toFixed(1) + '%' : '—') + '</td>'
        + '<td><span class="status-pill ' + status + '">' + statusLabel + '</span></td>';
      tb.appendChild(tr);
    });
  }

  function renderCouncil(r) {
    var wrap = $('council-regions'); wrap.innerHTML = '';
    ((r.council && r.council.regions) || []).forEach(function (reg) {
      wrap.appendChild(el('li', null, reg + ' — 5 seats'));
    });
  }

  function renderAll() {
    if (!state.results) return;
    renderStatus(state.results); renderRace(state.results); renderVotes(state.results);
    renderKeySeats(state.results); renderDistricts(state.results); renderCouncil(state.results);
  }

  function tickCountdown() {
    var now = Date.now(), diff = COUNT_START - now;
    var label = $('countdown-label'), val = $('countdown');
    if (diff > 0) {
      var h = Math.floor(diff / 3600000), m = Math.floor(diff % 3600000 / 60000), s = Math.floor(diff % 60000 / 1000);
      label.textContent = 'Counting starts in'; val.textContent = h + 'h ' + String(m).padStart(2, '0') + 'm ' + String(s).padStart(2, '0') + 's';
    } else {
      label.textContent = 'Counting started'; val.textContent = 'Live now';
    }
    var remain = REFRESH_MS - (Date.now() % REFRESH_MS);
    $('refresh-in').textContent = Math.ceil(remain / 1000) + 's';
  }

  function load(announce) {
    fetchJSON('data/results.json').then(function (r) {
      state.results = r; state.lastGood = new Date();
      setConn(true);
      renderAll();
      if (announce) { /* new data flash is handled by seat-chip animation */ }
    }).catch(function (err) {
      setConn(false, 'Connection lost — showing last update at ' + (state.lastGood ? state.lastGood.toLocaleTimeString('en-AU') : '—') + '.');
    });
  }

  function init() {
    var parties = new Set(), regions = new Set();
    fetchJSON('data/districts.json').then(function (d) {
      state.districts = d;
      d.districts.forEach(function (x) { if (x.holder_2022) parties.add(x.holder_2022); if (x.region) regions.add(x.region); });
      var fp = $('filter-party'); Array.from(parties).sort().forEach(function (c) { var o = el('option', null, PARTY[c].name); o.value = c; fp.appendChild(o); });
      var fr = $('filter-region'); Array.from(regions).sort().forEach(function (reg) { var o = el('option', null, reg); o.value = reg; fr.appendChild(o); });
      renderAll();
    }).catch(function () { /* districts table simply stays empty until the file loads */ });
    ['search', 'filter-party', 'filter-region', 'filter-status', 'sort-by'].forEach(function (id) {
      $(id).addEventListener('input', renderAll);
      $(id).addEventListener('change', renderAll);
    });
    $('refresh-btn').addEventListener('click', function () { load(true); });
    state.countdown = setInterval(tickCountdown, 1000); tickCountdown();
    load(false);
    setInterval(function () { load(true); }, REFRESH_MS);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
