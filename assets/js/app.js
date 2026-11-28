/* VICTORIA DECIDES — live updater (vanilla JS, no CDNs, no build step).
   Polls data/results.json every 30s with cache-busting, updates the DOM in
   place, animates seat changes and flashes new data. Never invents numbers:
   when the feed has no results yet, it shows the honest pre-count state.
   Layout mirrors the ABC 2026 results page structure (own branding/text).
*/
(function () {
  'use strict';
  var REFRESH_MS = 30000;
  var COUNT_START = new Date('2026-11-28T18:00:00+11:00').getTime();
  var PARTY = { LAB: { name: 'Labor', short: 'ALP', colour: '#E4002B' }, LIB: { name: 'Liberal', short: 'LIB', colour: '#0047AB' }, NAT: { name: 'Nationals', short: 'NAT', colour: '#006644' }, GRN: { name: 'Greens', short: 'GRN', colour: '#00A651' }, ONP: { name: 'One Nation', short: 'ONP', colour: '#FF7A00' }, IND: { name: 'Independent', short: 'IND', colour: '#9AA3B2' }, OTH: { name: 'Others', short: 'OTH', colour: '#6B7280' } };
  /* Dashboard groupings (ABC-style): ALP, L/NP, GRN, ONP, OTH. */
  var GROUPS = [
    { key: 'ALP', label: 'ALP', codes: ['LAB'], colour: '#E4002B' },
    { key: 'LNP', label: 'L/NP', codes: ['LIB', 'NAT'], colour: '#0047AB' },
    { key: 'GRN', label: 'GRN', codes: ['GRN'], colour: '#00A651' },
    { key: 'ONP', label: 'ONP', codes: ['ONP'], colour: '#FF7A00' },
    { key: 'OTH', label: 'OTH', codes: ['IND', 'OTH'], colour: '#9AA3B2' }
  ];
  /* Extra minor parties for the "All parties" tab — 0s pre-count, no results invented. */
  var MINORS = [
    { code: 'FFP', name: 'Family First', colour: '#6B7280' },
    { code: 'LCV', name: 'Legalise Cannabis', colour: '#6B7280' },
    { code: 'LBT', name: 'Libertarian', colour: '#6B7280' },
    { code: 'AJP', name: 'Animal Justice', colour: '#6B7280' },
    { code: 'VS', name: 'Victorian Socialists', colour: '#6B7280' },
    { code: 'DLP', name: 'Democratic Labour', colour: '#6B7280' },
    { code: 'SFF', name: 'Shooters Fishers & Farmers', colour: '#6B7280' },
    { code: 'ACP', name: 'Australian Citizens', colour: '#6B7280' },
    { code: 'FUS', name: 'Fusion', colour: '#6B7280' }
  ];
  var state = { results: null, districts: null, prevGroupSeats: null, lastGood: null, countdown: null, tab: 'summary' };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function fmt(n) { return (n == null ? '—' : Number(n).toLocaleString('en-AU')); }
  function pct(v) { return (v == null ? '—' : Number(v).toFixed(1) + '%'); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-'); }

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

  function copyLink(btn) {
    var url = location.href;
    function done() { if (btn) { var t = btn.textContent; btn.textContent = 'Copied!'; setTimeout(function () { btn.textContent = t; }, 1800); } }
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(url).then(done, done); }
    else { var ta = document.createElement('textarea'); ta.value = url; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) {} document.body.removeChild(ta); done(); }
  }

  function shareResults() {
    if (navigator.share) { navigator.share({ title: 'VICTORIA DECIDES — 2026 Victorian Election Live Results', url: location.href }).catch(function () {}); }
    else { copyLink($('share-btn')); }
  }

  function renderStatus(r) {
    var live = r.status === 'live' || r.status === 'counting';
    $('live-label').textContent = live ? 'LIVE' : (r.status === 'pre-count' ? 'PRE-COUNT' : String(r.status).toUpperCase());
    $('live-label').parentElement.classList.toggle('live', live);
    $('banner-title').textContent = live ? 'LIVE RESULTS — VEC' : (r.status_label || 'PRE-COUNT — POLLING PROJECTION ONLY');
    $('banner-text').textContent = live
      ? 'Counting is under way. Figures below are the VEC\'s published counts as at the last update. Unofficial until declared by the VEC.'
      : 'Polls close 6pm AEDT (5pm Brisbane) on Saturday 28 November. No votes have been counted yet. The figures below are polls and a projection — they are not results.';
    $('status-banner').classList.toggle('live', live);
    $('count-status').textContent = live ? 'Counting under way' : 'Awaiting the count';
    var t = fmtTime(r.last_updated);
    $('last-updated').textContent = t;
    $('footer-updated').textContent = t;
    $('updated-inline').textContent = t;
    $('dash-updated').textContent = t;
  }

  /* --- Dashboard: five ABC-style seat bars with the 45-to-win marker --- */
  function groupSeats(r, codes) {
    return codes.reduce(function (s, c) { return s + ((r.seats && r.seats[c]) || 0); }, 0);
  }

  function renderDashboard(r) {
    var total = r.seats_total || 88;
    $('pct-counted-big').textContent = pct(r.percent_counted);
    var called = r.seats_called != null ? r.seats_called : 0;
    $('seats-in-doubt').textContent = String(total - called);
    var wrap = $('dash-bars'); wrap.innerHTML = '';
    GROUPS.forEach(function (g) {
      var seats = groupSeats(r, g.codes);
      var changed = state.prevGroupSeats && state.prevGroupSeats[g.key] !== seats;
      var row = el('div', 'dash-row' + (changed ? ' flash' : ''));
      var pill = el('span', 'party-pill', g.label);
      pill.style.background = g.colour;
      row.appendChild(pill);
      row.appendChild(el('span', 'dash-num', String(seats)));
      var track = el('div', 'dash-track');
      var fill = el('div', 'dash-fill');
      fill.style.width = (seats / total * 100) + '%';
      fill.style.background = g.colour;
      track.appendChild(fill);
      track.appendChild(el('span', 'win-marker'));
      track.setAttribute('role', 'img');
      track.setAttribute('aria-label', g.label + ': ' + seats + ' seats');
      row.appendChild(track);
      wrap.appendChild(row);
    });
    var next = {};
    GROUPS.forEach(function (g) { next[g.key] = groupSeats(r, g.codes); });
    state.prevGroupSeats = next;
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

  /* --- Party Totals table: Summary / All parties tabs --- */
  function sumParts(parts, get) {
    var vals = parts.map(get).filter(function (v) { return v != null; });
    return vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) : null;
  }
  function partyRow(r, name, colour, codes) {
    var baseSeats = (r.baseline_2022 && r.baseline_2022.seats) || {};
    var basePct = (r.baseline_2022 && r.baseline_2022.primary_vote_pct) || {};
    var p = sumParts(codes, function (c) { return r.primary_vote_pct ? r.primary_vote_pct[c] : null; });
    var votes = (p != null && r.votes_counted) ? Math.round(p / 100 * r.votes_counted) : null;
    var swing = sumParts(codes, function (c) { return r.primary_vote_swing_vs_2022 ? r.primary_vote_swing_vs_2022[c] : null; });
    var seats = codes.reduce(function (s, c) { return s + ((r.seats && r.seats[c]) || 0); }, 0);
    var base = codes.reduce(function (s, c) { return s + (baseSeats[c] || 0); }, 0);
    void basePct;
    return { name: name, colour: colour, pct: p, votes: votes, swing: swing, seats: seats, changed: seats - base };
  }

  function renderPartyTotals(r) {
    var rows;
    if (state.tab === 'summary') {
      rows = [
        partyRow(r, 'Labor Party', '#E4002B', ['LAB']),
        partyRow(r, 'Coalition', '#0047AB', ['LIB', 'NAT']),
        partyRow(r, 'One Nation', '#FF7A00', ['ONP']),
        partyRow(r, 'The Greens', '#00A651', ['GRN']),
        partyRow(r, 'Others', '#9AA3B2', ['IND', 'OTH'])
      ];
    } else {
      rows = [
        partyRow(r, 'Liberal', '#0047AB', ['LIB']),
        partyRow(r, 'National', '#006644', ['NAT']),
        partyRow(r, 'Labor', '#E4002B', ['LAB']),
        partyRow(r, 'Greens', '#00A651', ['GRN']),
        partyRow(r, 'One Nation', '#FF7A00', ['ONP'])
      ].concat(MINORS.map(function (m) { return partyRow(r, m.name, m.colour, [m.code]); }))
        .concat([partyRow(r, 'Independents', '#9AA3B2', ['IND'])]);
    }
    var tb = $('party-table-body'); tb.innerHTML = '';
    rows.forEach(function (row) {
      var tr = document.createElement('tr');
      var nameTd = document.createElement('td');
      var nm = el('span', 'party-name', row.name); nm.style.color = row.colour;
      nameTd.appendChild(nm); tr.appendChild(nameTd);
      var barTd = document.createElement('td');
      var track = el('div', 'vote-track'); var fill = el('div', 'vote-fill');
      fill.style.width = (row.pct != null ? Math.min(100, row.pct) : 0) + '%'; fill.style.background = row.colour;
      track.appendChild(fill); barTd.appendChild(track); tr.appendChild(barTd);
      tr.appendChild(el('td', null, row.votes != null ? fmt(row.votes) : '—'));
      tr.appendChild(el('td', null, pct(row.pct)));
      tr.appendChild(el('td', null, row.swing != null ? (row.swing > 0 ? '+' : '') + row.swing.toFixed(1) : '—'));
      var seatsTd = el('td', null, String(row.seats)); seatsTd.style.fontWeight = '800'; tr.appendChild(seatsTd);
      tr.appendChild(el('td', null, row.changed > 0 ? '+' + row.changed : String(row.changed)));
      tb.appendChild(tr);
    });
    /* TPP (kept — ours is better than ABC's page, which has none). */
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

  /* --- Key seats, grouped Labor / Coalition --- */
  function renderKeySeats(r) {
    var wrap = $('key-seats-list'); wrap.innerHTML = '';
    var byName = {};
    (r.districts || []).forEach(function (x) { byName[x.name] = x; });
    var groups = [
      { id: 'key-labor', title: 'Labor', seats: (r.key_seats || []).filter(function (k) { return k.holder_2022 === 'LAB'; }) },
      { id: 'key-coalition', title: 'Coalition', seats: (r.key_seats || []).filter(function (k) { return k.holder_2022 === 'LIB' || k.holder_2022 === 'NAT'; }) }
    ];
    groups.forEach(function (g) {
      if (!g.seats.length) return;
      var div = el('div', 'key-group'); div.id = g.id;
      div.appendChild(el('h3', null, g.title + ' (' + g.seats.length + ')'));
      g.seats.forEach(function (k) {
        var holder = PARTY[k.holder_2022] || PARTY.OTH;
        var seat = el('div', 'key-seat');
        var block = el('span', 'key-block'); block.style.background = holder.colour; seat.appendChild(block);
        var body = el('div');
        body.appendChild(el('h4', null, k.district));
        var pill = el('span', 'margin-pill', (holder.short || k.holder_2022) + ' ' + k.margin_2022.toFixed(1) + '%');
        pill.style.background = holder.colour; body.appendChild(pill);
        body.appendChild(el('p', null, holder.name + ' held in 2022 vs ' + (PARTY[k.opponent_2022] ? PARTY[k.opponent_2022].name : k.opponent_2022) + ' · margin ' + k.margin_2022.toFixed(2) + '%'));
        if (k.note) body.appendChild(el('p', null, k.note));
        var res = byName[k.district];
        body.appendChild(el('p', null, res && res.leader_2026 ? '2026 leader: ' + res.leader_2026 + ' (' + (res.percent_counted != null ? res.percent_counted + '%' : '—') + ' counted)' : '2026: awaiting count'));
        seat.appendChild(body);
        div.appendChild(seat);
      });
      wrap.appendChild(div);
    });
  }

  /* --- Electorates: search/filters/sort + A–Z letter groups --- */
  function filteredDistricts(r) {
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
    return { rows: rows, byName: byName };
  }

  function renderElectorates(r) {
    var data = filteredDistricts(r);
    var rows = data.rows, byName = data.byName;
    $('district-count').textContent = rows.length + ' of 88 districts shown.';
    var groups = $('electorate-groups'); groups.innerHTML = '';
    var letters = {};
    rows.forEach(function (d) { var L = d.name.charAt(0).toUpperCase(); (letters[L] = letters[L] || []).push(d); });
    Object.keys(letters).sort().forEach(function (L) {
      groups.appendChild(el('h3', 'letter-head', L)).id = 'letter-' + L;
      var wrap = el('div', 'table-wrap');
      var table = el('table', 'elec-table');
      table.innerHTML = '<thead><tr><th>Electorate</th><th>Party</th><th>Margin</th></tr></thead>';
      var tb = document.createElement('tbody');
      letters[L].forEach(function (d) {
        var live = byName[d.name] || {};
        var holder = PARTY[d.holder_2022] || PARTY.OTH;
        var tr = document.createElement('tr');
        tr.id = 'district-' + slug(d.name);
        var nameTd = document.createElement('td');
        nameTd.style.borderLeftColor = holder.colour;
        var a = document.createElement('a'); a.href = '#district-' + slug(d.name); a.textContent = d.name;
        nameTd.appendChild(a);
        if (live.leader_2026) {
          nameTd.appendChild(document.createElement('br'));
          nameTd.appendChild(el('span', 'muted', '2026: ' + live.leader_2026 + ' leading' + (live.percent_counted != null ? ' · ' + live.percent_counted + '% counted' : '')));
        } else if (d.member_2022) {
          nameTd.appendChild(document.createElement('br'));
          nameTd.appendChild(el('span', 'muted', d.member_2022 + ' (2022)'));
        }
        tr.appendChild(nameTd);
        var partyTd = document.createElement('td');
        var tag = el('span', 'party-tag', holder.short || d.holder_2022);
        tag.style.background = holder.colour; partyTd.appendChild(tag); tr.appendChild(partyTd);
        var marginTd = document.createElement('td');
        marginTd.appendChild(el('span', 'margin-num', d.margin_2022 != null ? d.margin_2022.toFixed(1) + '%' : '—'));
        if (d.opponent_2022 === 'GRN' || d.opponent_2022 === 'IND') {
          marginTd.appendChild(el('span', 'vs-note', 'vs ' + (PARTY[d.opponent_2022] ? PARTY[d.opponent_2022].short : d.opponent_2022)));
        }
        tr.appendChild(marginTd);
        tb.appendChild(tr);
      });
      table.appendChild(tb); wrap.appendChild(table); groups.appendChild(wrap);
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
    renderStatus(state.results);
    renderDashboard(state.results);
    renderPartyTotals(state.results);
    renderKeySeats(state.results);
    renderElectorates(state.results);
    renderCouncil(state.results);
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
      if (announce) { /* seat-change flash is handled in renderDashboard */ }
    }).catch(function (err) {
      setConn(false, 'Connection lost — showing last update at ' + (state.lastGood ? state.lastGood.toLocaleTimeString('en-AU') : '—') + '.');
    });
  }

  function setTab(tab) {
    state.tab = tab;
    $('tab-summary').classList.toggle('active', tab === 'summary');
    $('tab-all').classList.toggle('active', tab === 'all');
    $('tab-summary').setAttribute('aria-selected', tab === 'summary' ? 'true' : 'false');
    $('tab-all').setAttribute('aria-selected', tab === 'all' ? 'true' : 'false');
    renderAll();
  }

  function init() {
    $('share-url').textContent = location.href;
    var parties = new Set(), regions = new Set(), letters = new Set();
    fetchJSON('data/districts.json').then(function (d) {
      state.districts = d;
      d.districts.forEach(function (x) {
        if (x.holder_2022) parties.add(x.holder_2022);
        if (x.region) regions.add(x.region);
        if (x.name) letters.add(x.name.charAt(0).toUpperCase());
      });
      var fp = $('filter-party'); Array.from(parties).sort().forEach(function (c) { var o = el('option', null, PARTY[c].name); o.value = c; fp.appendChild(o); });
      var fr = $('filter-region'); Array.from(regions).sort().forEach(function (reg) { var o = el('option', null, reg); o.value = reg; fr.appendChild(o); });
      var nav = $('letter-nav');
      Array.from(letters).sort().forEach(function (L) {
        var a = document.createElement('a'); a.href = '#letter-' + L; a.className = 'letter-btn'; a.textContent = L; nav.appendChild(a);
      });
      renderAll();
    }).catch(function () { /* electorates list simply stays empty until the file loads */ });
    ['search', 'filter-party', 'filter-region', 'filter-status', 'sort-by'].forEach(function (id) {
      $(id).addEventListener('input', renderAll);
      $(id).addEventListener('change', renderAll);
    });
    $('refresh-btn').addEventListener('click', function () { load(true); });
    $('copy-link-btn').addEventListener('click', function () { copyLink(this); });
    $('share-btn').addEventListener('click', shareResults);
    $('share-results-btn').addEventListener('click', shareResults);
    $('tab-summary').addEventListener('click', function () { setTab('summary'); });
    $('tab-all').addEventListener('click', function () { setTab('all'); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-nav]'), function (a) {
      a.addEventListener('click', function () {
        Array.prototype.forEach.call(document.querySelectorAll('[data-nav]'), function (x) { x.classList.remove('active'); });
        a.classList.add('active');
      });
    });
    state.countdown = setInterval(tickCountdown, 1000); tickCountdown();
    load(false);
    setInterval(function () { load(true); }, REFRESH_MS);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
