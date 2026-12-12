/* Token Radar page: reads window.RADAR (../data.js, written by main.ts) and renders four views from the hash.
   No framework, no network. Filters live in the hash, so a filtered view can be linked and reloaded. */
(function () {
  'use strict';
  var R = window.RADAR;
  var view = document.getElementById('view');
  if (!R) { view.innerHTML = '<p class="empty">No data.js beside the dashboard: run <code>node main.ts</code> first.</p>'; return; }

  var rows = R.rows;
  var M = R.model;
  var BEST = M.checks.filter(function (c) { return c.key === M.key; })[0];
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });

  // ---------------------------------------------------------------- formatting
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(x) {
    if (x === null || x === undefined) return '–';
    var a = Math.abs(x);
    if (a >= 1e9) return '$' + (x / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (x / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
    if (a >= 1e3) return '$' + (x / 1e3).toFixed(1) + 'K';
    return '$' + x.toFixed(a >= 10 ? 0 : 2);
  }
  function pct(x) { return x === null ? '<span class="pcat">n/a</span>' : '<span class="' + (x >= 0 ? 'up' : 'down') + '">' + (x >= 0 ? '+' : '') + x.toFixed(1) + '%</span>'; }
  function months(m) { return m === null ? '<span class="pcat">?</span>' : m < 1 ? '<1 mo' : Math.round(m) + ' mo'; }
  function badge(stage) { var t = { watchlist: 'Watchlist', early: 'Early', trades: 'Trades', aside: 'Set aside' }[stage] || stage; return '<span class="badge ' + stage + '">' + t + '</span>'; }

  // Log-scale band: low to high with the point estimate marked, on a shared $1M..$5B axis.
  var LO = Math.log(1e6), HI = Math.log(5e9);
  function pos(x) { return Math.max(0, Math.min(100, (Math.log(Math.max(x, 1e6)) - LO) / (HI - LO) * 100)); }
  function band(r) {
    var a = pos(r.low_usd), b = pos(r.high_usd), m = pos(r.implied_value_usd);
    return '<span class="band" title="' + money(r.low_usd) + ' to ' + money(r.high_usd) + '"><i style="left:' + a + '%;width:' + Math.max(2, b - a) + '%"></i><b style="left:calc(' + m + '% - 1px)"></b></span>';
  }

  // ---------------------------------------------------------------- routing
  function parseHash() {
    var h = location.hash.replace(/^#\/?/, '');
    var q = {}, path = h, i = h.indexOf('?');
    if (i >= 0) {
      path = h.slice(0, i);
      h.slice(i + 1).split('&').forEach(function (kv) { if (!kv) return; var p = kv.split('='); q[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); });
    }
    var parts = path.split('/');
    return { tab: parts[0] || 'board', arg: parts[1] ? decodeURIComponent(parts[1]) : '', q: q };
  }
  function boardHash(st) {
    var keys = Object.keys(st).filter(function (k) { return st[k] !== '' && st[k] !== undefined && DEF[k] !== st[k]; });
    return '#/board' + (keys.length ? '?' + keys.map(function (k) { return k + '=' + encodeURIComponent(st[k]); }).join('&') : '');
  }

  var DEF = { q: '', stage: 'all', cat: '', chain: '', min: '0', dir: 'any', sort: 'rank', asc: '1' };
  function state(q) { var s = {}; Object.keys(DEF).forEach(function (k) { s[k] = q[k] !== undefined ? q[k] : DEF[k]; }); return s; }

  // ---------------------------------------------------------------- header
  function header() {
    document.getElementById('sub').textContent = 'DefiLlama snapshot of ' + R.as_of + ' · ' + R.protocols_total + ' protocols over $5M TVL';
    var total = rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
    var covered = rows.filter(function (r) { return r.stage === 'watchlist'; }).length;
    var k = [
      ['hot', money(total), 'combined implied value on the board'],
      ['', rows.length, 'pre-token protocols ranked'],
      ['', covered + ' / ' + R.watchlist_size, 'house watchlist covered'],
      ['', R.early_size, 'early picks beyond the watchlist'],
      ['', '×' + BEST.median_error_x.toFixed(2), 'out-of-sample error, ' + M.n + ' traded tokens'],
    ];
    document.getElementById('kpis').innerHTML = k.map(function (x) { return '<div class="kpi ' + x[0] + '"><b>' + x[1] + '</b><span>' + x[2] + '</span></div>'; }).join('');
  }


  // ---------------------------------------------------------------- model check: leave-one-out scatter
  function scatter(w, h) {
    var all = [];
    M.loo.forEach(function (l) { all.push(Math.log(l.actual), Math.log(l.predicted)); });
    var lo = Math.min.apply(null, all) - 0.3, hi = Math.max.apply(null, all) + 0.3, pad = 6, L = Math.exp(lo), H = Math.exp(hi);
    function sx(v) { return pad + (Math.log(v) - lo) / (hi - lo) * (w - 2 * pad); }
    function sy(v) { return h - pad - (Math.log(v) - lo) / (hi - lo) * (h - 2 * pad); }
    var dots = M.loo.map(function (l) {
      var off = Math.abs(Math.log(l.predicted / l.actual)) <= Math.LN2;
      return '<circle cx="' + sx(l.predicted).toFixed(1) + '" cy="' + sy(l.actual).toFixed(1) + '" r="2.4" class="' + (off ? 'hit' : 'miss') + '"><title>' + esc(l.name) + ': predicted ' + money(l.predicted) + ', actual ' + money(l.actual) + '</title></circle>';
    }).join('');
    var band = 'M' + sx(L) + ' ' + sy(2 * L) + ' L' + sx(H / 2) + ' ' + sy(H) + ' L' + sx(H) + ' ' + sy(H) + ' L' + sx(H) + ' ' + sy(H / 2) + ' L' + sx(2 * L) + ' ' + sy(L) + ' L' + sx(L) + ' ' + sy(L) + 'Z';
    return '<svg class="scatter" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Leave-one-out predicted versus actual market cap"><path class="b2" d="' + band + '"/><line x1="' + sx(L) + '" y1="' + sy(L) + '" x2="' + sx(H) + '" y2="' + sy(H) + '" class="diag"/>' + dots + '</svg>';
  }
  function modelCard() {
    return '<div class="mcard"><h3>Model check</h3>' + scatter(204, 150) +
      '<p class="note">Each dot is a traded token priced by a fit on the other ' + (M.n - 1) + ' (x: predicted, y: actual market cap, log scale; band = within 2×).</p>' +
      '<div class="mstats"><div><b>×' + BEST.median_error_x.toFixed(2) + '</b><span>median error</span></div><div><b>' + Math.round(BEST.within_2x * 100) + '%</b><span>within 2×</span></div><div><b>' + BEST.spearman.toFixed(2) + '</b><span>rank ρ</span></div></div>' +
      '<p class="note">Chosen: ' + esc(M.label) + ', mcap ∝ TVL<sup>' + M.elasticity.toFixed(2) + '</sup>. <a href="#/method">Compare models →</a></p></div>';
  }

  // ---------------------------------------------------------------- board
  var COLS = [
    ['rank', '#', 'l'], ['name', 'Protocol', 'l'], ['stage', 'Stage', 'l'], ['tvl_usd', 'TVL', ''], ['change_7d', '7d', ''],
    ['months_tracked', 'No token for', ''], ['implied_value_usd', 'Implied value', ''], ['value_per_tvl', 'Value / TVL', ''],
    ['airdrop_per_1k', 'Est. drop per $1k', ''], ['ticket', 'Ticket', ''],
  ];
  function key(r, k) { return k === 'ticket' ? r.plan.ticket_usd : k === 'name' || k === 'stage' ? String(r[k]).toLowerCase() : r[k] === null ? -Infinity : r[k]; }

  function filtered(st) {
    var q = st.q.toLowerCase(), min = Number(st.min) * 1e6;
    var out = rows.filter(function (r) {
      if (st.stage !== 'all' && r.stage !== st.stage) return false;
      if (st.cat && r.category !== st.cat) return false;
      if (st.chain && r.chains.indexOf(st.chain) < 0) return false;
      if (r.tvl_usd < min) return false;
      if (st.dir === 'up' && !(r.change_7d > 0)) return false;
      if (st.dir === 'down' && !(r.change_7d < 0)) return false;
      if (q && (r.name + ' ' + r.category + ' ' + r.slug).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var asc = st.asc === '1' ? 1 : -1, k = st.sort;
    out.sort(function (a, b) { var x = key(a, k), y = key(b, k); return (x < y ? -1 : x > y ? 1 : a.rank - b.rank) * asc; });
    return out;
  }

  function options(list, cur, all) {
    return '<option value="">' + all + '</option>' + list.map(function (v) { return '<option' + (v[0] === cur ? ' selected' : '') + ' value="' + esc(v[0]) + '">' + esc(v[0]) + ' (' + v[1] + ')</option>'; }).join('');
  }
  function tally(get) {
    var m = {};
    rows.forEach(function (r) { [].concat(get(r)).forEach(function (v) { m[v] = (m[v] || 0) + 1; }); });
    return Object.keys(m).map(function (k) { return [k, m[k]]; }).sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); });
  }
  var CATS = tally(function (r) { return r.category; });
  var CHAINS = tally(function (r) { return r.chains; }).slice(0, 40);

  function chipRow(name, cur, list) {
    return '<div class="chips">' + list.map(function (v) { return '<button class="chip' + (cur === v[0] ? ' on' : '') + '" data-set="' + name + '" data-val="' + v[0] + '">' + v[1] + '</button>'; }).join('') + '</div>';
  }

  function board(st) {
    var list = filtered(st);
    var sumV = list.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
    var html = '<div class="layout"><aside class="filters" aria-label="Filters">' +
      '<div><h3>Search</h3><input id="f-q" type="search" placeholder="name, category…" value="' + esc(st.q) + '"></div>' +
      '<div><h3>Stage</h3>' + chipRow('stage', st.stage, [['all', 'All'], ['watchlist', 'Watchlist'], ['early', 'Early']]) + '</div>' +
      '<div><h3>Category</h3><select data-set="cat">' + options(CATS, st.cat, 'All categories') + '</select></div>' +
      '<div><h3>Chain</h3><select data-set="chain">' + options(CHAINS, st.chain, 'All chains') + '</select></div>' +
      '<div><h3>Minimum TVL</h3>' + chipRow('min', st.min, [['0', 'Any'], ['25', '$25M'], ['50', '$50M'], ['100', '$100M'], ['250', '$250M']]) + '</div>' +
      '<div><h3>7-day TVL</h3>' + chipRow('dir', st.dir, [['any', 'Any'], ['up', 'Rising'], ['down', 'Falling']]) + '</div>' +
      '<button class="reset" data-reset>Reset filters</button>' + modelCard() + '</aside>' +
      '<section class="tablewrap"><div class="tablehead"><h2>Pre-token protocols by implied value</h2><span class="count">' + list.length + ' of ' + rows.length + ' shown · ' + money(sumV) + ' implied</span></div>';
    if (!list.length) html += '<p class="empty">No protocol matches these filters.</p>';
    else {
      html += '<table><thead><tr>' + COLS.map(function (c) {
        var on = st.sort === c[0];
        return '<th class="' + c[2] + (on ? ' sorted' + (st.asc === '1' ? ' asc' : '') : '') + '" data-sort="' + c[0] + '">' + c[1] + '</th>';
      }).join('') + '</tr></thead><tbody>';
      html += list.map(function (r) {
        return '<tr data-slug="' + esc(r.slug) + '"><td class="rank l">' + r.rank + '</td>' +
          '<td class="l"><div class="pname">' + esc(r.name) + '</div><div class="pcat">' + esc(r.category) + ' · ' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + '</div></td>' +
          '<td class="l">' + badge(r.stage) + '</td><td class="num">' + money(r.tvl_usd) + '</td><td class="num">' + pct(r.change_7d) + '</td>' +
          '<td class="num">' + months(r.months_tracked) + '</td><td class="num"><span class="val">' + money(r.implied_value_usd) + '</span>' + band(r) + '</td>' +
          '<td class="num">×' + r.value_per_tvl.toFixed(2) + '</td><td class="num">' + money(r.airdrop_per_1k) + '</td><td class="num">' + money(r.plan.ticket_usd) + '</td></tr>';
      }).join('') + '</tbody></table>';
    }
    view.innerHTML = html + '</section></div>';

    function go(patch) { var n = {}; Object.keys(st).forEach(function (k) { n[k] = st[k]; }); Object.keys(patch).forEach(function (k) { n[k] = patch[k]; }); location.hash = boardHash(n); }
    view.querySelectorAll('[data-set]').forEach(function (el) {
      var ev = el.tagName === 'SELECT' ? 'change' : 'click';
      el.addEventListener(ev, function () { var p = {}; p[el.dataset.set] = el.tagName === 'SELECT' ? el.value : el.dataset.val; go(p); });
    });
    var q = document.getElementById('f-q'), t;
    q.addEventListener('input', function () { clearTimeout(t); t = setTimeout(function () { go({ q: q.value }); }, 200); });
    view.querySelector('[data-reset]').addEventListener('click', function () { location.hash = '#/board'; });
    view.querySelectorAll('th[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () {
        var k = th.dataset.sort;
        var asc = st.sort === k ? (st.asc === '1' ? '0' : '1') : (k === 'rank' || k === 'name' || k === 'stage' ? '1' : '0');
        go({ sort: k, asc: asc });
      });
    });
    view.querySelectorAll('tbody tr').forEach(function (tr) { tr.addEventListener('click', function () { location.hash = '#/p/' + encodeURIComponent(tr.dataset.slug); }); });
    if (document.activeElement !== q && st.q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  }

  // ---------------------------------------------------------------- detail
  function detail(slug) {
    var r = bySlug[slug];
    if (!r) { view.innerHTML = '<p class="empty">No protocol <code>' + esc(slug) + '</code> on the board. <a class="back" href="#/board">Back to the board</a></p>'; return; }
    var prev = rows[r.rank - 2], next = rows[r.rank];
    var peers = R.live.filter(function (l) { return l.category === r.category && l.ratio !== null; }).sort(function (a, b) { return b.mcap_usd - a.mcap_usd; }).slice(0, 6);
    var running = 0;
    var facts = r.factors.map(function (f) {
      running = f.key === 'tvl' ? f.value : running * f.value;
      var v = f.key === 'tvl' ? money(f.value) : '×' + f.value.toFixed(2);
      return '<div class="fact"><span class="k">' + esc(f.label) + '</span><span class="v">' + v + '</span><span class="n">' + esc(f.note) + (f.key === 'tvl' ? '' : ' → ' + money(running)) + '</span></div>';
    }).join('');
    var p = r.plan;
    var steps = p.steps.map(function (s) {
      var mins = s.minutes >= 60 ? (s.minutes / 60).toFixed(1).replace(/\.0$/, '') + ' h' : s.minutes + ' min';
      return '<li><span class="t">' + esc(s.title) + '</span><span class="tags"><span>' + mins + '</span><span>' + money(s.cost_usd) + '</span></span><p>' + esc(s.text.replace(/^[A-Z][a-z]+ \([^)]*\):\s*(.)/, function (_, c) { return c.toUpperCase(); })) + '</p></li>';
    }).join('');
    view.innerHTML = '<a class="back" href="#/board">← Board</a>' +
      '<div class="dhead"><div><div>' + badge(r.stage) + ' <span class="pcat">Rank ' + r.rank + ' of ' + rows.length + '</span></div><h2>' + esc(r.name) + '</h2>' +
      '<div class="meta">' + esc(r.category) + ' · TVL ' + money(r.tvl_usd) + ' · 7d ' + pct(r.change_7d) + ' · tracked since ' + (r.listed_at || 'unknown') + ' · ' + esc(r.reason) + '</div></div>' +
      '<div class="bigval"><b>' + money(r.implied_value_usd) + '</b><span>implied value · band ' + money(r.low_usd) + ' – ' + money(r.high_usd) + ' · ×' + r.value_per_tvl.toFixed(2) + ' TVL</span></div></div>' +
      '<div class="grid2"><div><div class="card"><h3>How the value is built</h3>' + facts +
      '<p class="note">Band: the same build at the fit\'s 25th and 75th percentile residuals (×' + Math.exp(M.q25).toFixed(2) + ' to ×' + Math.exp(M.q75).toFixed(2) + '). ' + r.peers + ' traded peer' + (r.peers === 1 ? '' : 's') + ' in ' + esc(r.category) + '.</p>' +
      '<div class="chain">' + r.chains.slice(0, 18).map(function (c) { return '<span>' + esc(c) + '</span>'; }).join('') + (r.chains.length > 18 ? '<span>+' + (r.chains.length - 18) + ' more</span>' : '') + '</div></div>' +
      '<div class="card" style="margin-top:16px"><h3>Traded peers in ' + esc(r.category) + '</h3>' +
      (peers.length ? '<table class="peers"><thead><tr><th class="l">Token</th><th>TVL</th><th>Market cap</th><th>Mcap / TVL</th></tr></thead><tbody>' + peers.map(function (l) {
        return '<tr><td class="l">' + esc(l.name) + (l.symbol ? ' <span class="pcat">' + esc(l.symbol) + '</span>' : '') + '</td><td class="num">' + money(l.tvl_usd) + '</td><td class="num">' + money(l.mcap_usd) + '</td><td class="num">×' + l.ratio.toFixed(2) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="note">No traded token in this category records a market cap: the size curve alone prices it.</p>') + '</div></div>' +
      '<div class="card"><h3>Farm plan · ' + esc(p.action) + ' on ' + esc(p.chain) + '</h3>' +
      '<div class="totals"><div><b>' + money(p.ticket_usd) + '</b><span>ticket</span></div><div><b>' + money(p.total_cost_usd) + '</b><span>all-in gas</span></div><div><b>' + p.hold_days + ' d</b><span>hold</span></div><div><b class="val">' + money(p.est_airdrop_usd) + '</b><span>model drop estimate</span></div></div>' +
      '<ol class="steps">' + steps + '</ol><p class="note">Gas at ~' + money(p.gas_per_tx) + ' per transaction on ' + esc(p.chain) + '. Ticket keeps gas under 1% of the deposit and the position under 0.05% of TVL.</p></div></div>' +
      '<div class="pager">' + (prev ? '<a href="#/p/' + encodeURIComponent(prev.slug) + '">← #' + prev.rank + ' ' + esc(prev.name) + '</a>' : '<span></span>') +
      (next ? '<a href="#/p/' + encodeURIComponent(next.slug) + '">#' + next.rank + ' ' + esc(next.name) + ' →</a>' : '<span></span>') + '</div>';
  }

  // ---------------------------------------------------------------- other tabs
  function simpleTable(title, sub, head, body) {
    return '<section class="tablewrap"><div class="tablehead"><h2>' + title + '</h2><span class="count">' + sub + '</span></div><table><thead><tr>' +
      head.map(function (h) { return '<th class="' + h[1] + '">' + h[0] + '</th>'; }).join('') + '</tr></thead><tbody>' + body + '</tbody></table></section>';
  }
  function miss(p, a) { var x = p / a; return '<span class="' + (Math.abs(Math.log(x)) <= Math.LN2 ? 'up' : 'down') + '">' + (x >= 1 ? '×' + x.toFixed(1) + ' high' : '×' + (1 / x).toFixed(1) + ' low') + '</span>'; }
  function trades() {
    view.innerHTML = simpleTable('Tokens that already trade', R.live.length + ' protocols record a token · kept off the board; the ' + M.n + ' with a market cap train the size curve',
      [['Protocol', 'l'], ['Category', 'l'], ['Symbol', 'l'], ['TVL', ''], ['Market cap', ''], ['Mcap / TVL', ''], ['Model, out of sample', ''], ['Miss', '']],
      R.live.slice(0, 250).map(function (l) {
        return '<tr><td class="l pname">' + esc(l.name) + '</td><td class="l pcat">' + esc(l.category) + '</td><td class="l">' + badge('trades') + ' ' + esc(l.symbol || '') + '</td><td class="num">' + money(l.tvl_usd) + '</td><td class="num">' + money(l.mcap_usd) + '</td><td class="num">' + (l.ratio === null ? '–' : '×' + l.ratio.toFixed(2)) + '</td><td class="num val">' + (l.predicted === null ? '–' : money(l.predicted)) + '</td><td class="num">' + (l.predicted === null ? '–' : miss(l.predicted, l.mcap_usd)) + '</td></tr>';
      }).join(''));
  }
  function aside() {
    view.innerHTML = simpleTable('Set aside: no token recorded, but not a launch candidate', R.set_aside.length + ' protocols · wrappers, venues, bridges, later versions and family products',
      [['Protocol', 'l'], ['Category', 'l'], ['TVL', ''], ['Why it is off the board', 'l']],
      R.set_aside.map(function (a) {
        return '<tr><td class="l pname">' + esc(a.name) + '</td><td class="l pcat">' + esc(a.category) + '</td><td class="num">' + money(a.tvl_usd) + '</td><td class="l pcat">' + badge('aside') + ' ' + esc(a.reason) + '</td></tr>';
      }).join(''));
  }
  function method() {
    view.innerHTML = '<div class="method"><div class="card"><h3>The value model</h3><div class="formula">implied value = TVL × size curve × category tilt × growth × track record × reach</div>' +
      '<p><b>Size curve</b>: every traded token in the snapshot that records a market cap (' + M.n + ') is a point, ln(TVL) against ln(market cap / TVL). A Huber regression (robust to the few tokens priced at 100× their TVL) gives ln multiple = ' + M.a.toFixed(2) + ' ' + (M.b < 0 ? '−' : '+') + ' ' + Math.abs(M.b).toFixed(3) + ' · ln TVL: market cap grows as TVL<sup>' + M.elasticity.toFixed(2) + '</sup>, so a $10M protocol earns a far larger multiple than a $2B one. <b>Category tilt</b>: the median residual of a category\'s traded peers, shrunk toward ×1 with four pseudo-peers; used only when it wins the test below. <b>Growth</b>: 1 + half the seven-day TVL change, within ×0.55 and ×1.6. <b>Track record</b>: months tracked with no token, ×0.6 when new up to ×1.25 at three years. <b>Reach</b>: 1 + 0.06 × log₂(chains).</p>' +
      '<p><b>How the model was chosen</b>: four candidates are each scored leave-one-out, every traded token priced by a fit on all the others, and the smallest median error wins, at run time, from the snapshot alone. The band is the winning fit\'s 25th to 75th percentile residual (×' + Math.exp(M.q25).toFixed(2) + ' to ×' + Math.exp(M.q75).toFixed(2) + ').</p>' +
      '<p><b>Which protocols</b>: every protocol on the house watchlist, plus every protocol over $5M TVL that records no token and is not a bridge, CEX, liquid-staking or restaked wrapper, a later version, a wrapped or staked product, an exchange-branded product, or a product whose name opens with the same word as a protocol whose token trades. <b>Est. drop per $1k</b>: ' + Math.round(R.airdrop_share * 100) + '% of the implied value shared pro rata over today\'s TVL.</p>' +
      '<p class="note">Source: ' + esc(R.source) + '. No name is hardcoded: every number comes from the snapshot.</p></div>' +
      '<div class="grid2" style="margin-top:16px"><div>' + simpleTable('Leave-one-out test on ' + M.n + ' traded tokens', 'lower error wins', [['Model', 'l'], ['Median error', ''], ['Within 2×', ''], ['Rank ρ', '']],
        M.checks.map(function (c) { var on = c.key === M.key; return '<tr><td class="l">' + (on ? '<span class="badge watchlist">chosen</span> ' : '') + esc(c.label) + '</td><td class="num' + (on ? ' val' : '') + '">×' + c.median_error_x.toFixed(2) + '</td><td class="num">' + Math.round(c.within_2x * 100) + '%</td><td class="num">' + c.spearman.toFixed(2) + '</td></tr>'; }).join('')) +
      '</div><div class="card"><h3>Predicted vs actual market cap</h3>' + scatter(520, 300) + '<p class="note">Out-of-sample: each token priced without itself. Teal dots land within 2× of their market cap.</p></div></div></div>';
  }

  // ---------------------------------------------------------------- render
  function render() {
    var h = parseHash();
    var tab = h.tab === 'p' ? 'board' : h.tab;
    document.querySelectorAll('.tabs a').forEach(function (a) { a.classList.toggle('on', a.dataset.tab === tab); });
    if (h.tab === 'p') detail(h.arg);
    else if (h.tab === 'trades') trades();
    else if (h.tab === 'aside') aside();
    else if (h.tab === 'method') method();
    else board(state(h.q));
    if (h.tab === 'p') window.scrollTo(0, 0);
  }
  header();
  window.addEventListener('hashchange', render);
  render();
})();
