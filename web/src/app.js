import { keccak256, toHex } from 'viem';
import { swapCall, approveCall } from './swap.js';
import { $, $$, esc, href, usd, pct, tone, mins, ago, spark, change, watch, newsRow, mark, callCard, NO_CALL, buyUrl } from './common.js';
import { read, explain, SIGNALS, LIMITS } from '../server/rules.mjs';
import { preimage } from '../server/record.mjs';
import './app.css';

// ---------------------------------------------------------------- settings
const SET_KEY = 'qw-settings';
const DEFAULTS = { time: 'utc', watch: [], notify: false, alertSide: 'all', alertMin: 3, alertWatch: false, home: 'desk', compact: false, focus: 'IONQ', mini: false };
let cfg = { ...DEFAULTS, ...safeJson(localStorage.getItem(SET_KEY)) };
function safeJson(s) {
  try {
    return JSON.parse(s) ?? {};
  } catch {
    return {};
  }
}
const saveCfg = () => localStorage.setItem(SET_KEY, JSON.stringify(cfg));
const tfmt = (t, withDate = true) => {
  const d = new Date(t);
  if (cfg.time === 'local') return d.toLocaleString(undefined, { ...(withDate ? { month: 'short', day: 'numeric' } : {}), hour: '2-digit', minute: '2-digit' });
  return (withDate ? d.toISOString().slice(5, 16).replace('T', ' ') : d.toISOString().slice(11, 16)) + ' UTC';
};
document.body.classList.toggle('compact', cfg.compact);

// ---------------------------------------------------------------- pages and menu
const PAGES = {
  desk: { n: '1', label: 'Desk', note: 'Chart, tape, agent', art: 0, title: 'Desk', lede: 'One ticker in focus: its price, the headlines about it, and what the agent makes of them right now.' },
  wire: { n: '2', label: 'Wire', note: 'Live headlines', art: 1, title: 'The wire', lede: 'Every quantum headline from the last 48 hours, tagged to the one company it is about and read by the published rules.' },
  calls: { n: '3', label: 'Calls', note: 'BUY and SELL', art: 2, title: 'Calls', lede: 'A call opens when fresh headlines about one company add up to ±3. Each is stamped with the token price at that minute.' },
  score: { n: '4', label: 'Scorecard', note: 'Right or wrong', art: 3, title: 'Scorecard', lede: 'Every call is read again at +1 hour and +24 hours. Moves under the flat band count as flat. Nothing is removed from the record.' },
  activity: { n: '5', label: 'Activity', note: 'Agent log', art: 0, title: 'Activity', lede: 'What the agent did, as it did it: news checks, headlines tagged, calls opened, results scored, records written.' },
  market: { n: '6', label: 'Stock tokens', note: '10 quantum names', art: 1, title: 'Quantum stock tokens', lede: 'The ten Robinhood Chain stock tokens the agent covers, priced every minute from the official token price API.' },
  token: { n: '7', label: '$QUBIT', note: 'Token and holders', art: 2, title: 'The token', lede: 'Price and market data from Pons, and every holder rebuilt from on-chain Transfer events since the launch block.' },
  board: { n: '8', label: 'Leaderboard', note: 'Tickers, signals, sources', art: 3, title: 'Leaderboard', lede: 'Which names the agent reads best, which signals were right, and which outlets carry the news that counts.' },
  portfolio: { n: '9', label: 'Portfolio', note: 'Your wallet', art: 0, title: 'Portfolio', lede: 'Quantum stock tokens and $QUBIT held by any address, read from Robinhood Chain, next to the agent’s latest call on each.' },
  alerts: { n: '0', label: 'Alerts', note: 'Ping, RSS, JSON', art: 1, title: 'Alerts', lede: 'Get each new call the moment it opens, filtered the way you want, in the browser, a feed reader or your own code.' },
  settings: { n: '', label: 'Settings', note: 'Time, watchlist', art: 2, title: 'Settings', lede: 'Preferences for this browser. Nothing here leaves your device.' },
};
const ART = ['/art/w1-sm.webp', '/art/w2-sm.webp', '/art/w3-sm.webp', '/art/w4-sm.webp'];

let S = null; // last state
let route = 'desk';
let P = {}; // page params from the hash
let lastErr = null;

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [name, qs] = raw.split('?');
  const legacy = { wire: 'wire', calls: 'calls', score: 'score', alerts: 'alerts' };
  route = PAGES[name] ? name : legacy[name] ?? (PAGES[cfg.home] ? cfg.home : 'desk');
  P = Object.fromEntries(new URLSearchParams(qs ?? ''));
}
function link(name, params = {}) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
  return `#/${name}${q ? `?${q}` : ''}`;
}
function setParam(k, v) {
  if (v === '' || v == null) delete P[k];
  else P[k] = String(v);
  history.replaceState(null, '', link(route, P));
}

const focusT = () => (S?.tickers.some((t) => t.t === cfg.focus) ? cfg.focus : 'IONQ');
const TICKER_VIEWS = ['wire', 'calls', 'score', 'market'];
function setFocus(t) {
  cfg.focus = t;
  saveCfg();
  if (TICKER_VIEWS.includes(route)) setParam('t', t);
  render(true);
}

function watchlist() {
  const order = [...S.tickers].sort((a, b) => (cfg.watch.includes(b.t) - cfg.watch.includes(a.t)));
  const f = focusT();
  $('#wlList').innerHTML = order.map((t) => {
    const c = change(t);
    const lc = lastCall(t.t);
    return `<li><button type="button" class="wl-r ${t.t === f ? 'on' : ''}" data-focus="${t.t}" title="${esc(t.name)} · ${usd(t.price)}">
      <i class="dot ${tone(c)}"></i><b>${t.t}</b><span class="wl-n">${esc(t.name)}</span><em>${usd(t.price)}</em><small class="${tone(c)}">${pct(c)}</small>${spark(t.history, 64, 18)}
      ${lc && S.now - lc.at < 24 * 3600e3 ? `<i class="wl-c ${lc.side.toLowerCase()}">${lc.side}</i>` : ''}</button>
      <button type="button" class="star" data-star="${t.t}" aria-pressed="${cfg.watch.includes(t.t)}" aria-label="Watch ${t.t}">${cfg.watch.includes(t.t) ? '★' : '☆'}</button></li>`;
  }).join('');
}

// ---------------------------------------------------------------- small UI pieces
const tip = (t) => `<i class="tip" tabindex="0" data-tip="${esc(t)}" aria-label="${esc(t)}">i</i>`;
const kpi = (label, value, sub, source) => `<div class="kpi"><dt>${label}${source ? tip(source) : ''}</dt><dd>${value}</dd><dd class="sub">${sub ?? ''}</dd></div>`;
const seg = (name, value, opts) => `<div class="seg" role="group">${opts.map(([v, l]) => `<button type="button" data-set="${name}" data-v="${esc(v)}" aria-pressed="${String(value) === String(v)}">${l}</button>`).join('')}</div>`;
const tickerSelect = (name, value, all = 'All tickers') => `<select data-input="${name}" aria-label="Ticker">${all ? `<option value="">${all}</option>` : ''}${(S?.tickers ?? []).map((t) => `<option value="${t.t}" ${value === t.t ? 'selected' : ''}>${t.t} · ${esc(t.name)}</option>`).join('')}</select>`;
const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');
const EXPLORER = 'https://robinhoodchain.blockscout.com';
const num = (v, d = 2) => (v == null || Number.isNaN(v) ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: d }));
const big = (v) => (v == null ? '—' : v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : usd(v));
const empty = (title, body, extra = '') => `<div class="empty"><strong>${title}</strong><p>${body}</p>${extra}</div>`;
const sideHead = (t, sub) => `<h2 class="ps-t">${t}</h2>${sub ? `<p class="ps-s">${sub}</p>` : ''}`;

function toast(msg, kind = '', html = false) {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  if (html) el.innerHTML = msg;
  else el.textContent = msg;
  $('#toasts').append(el);
  const ms = html ? 9000 : 2600;
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 500);
}

// sortable table; columns: { k, label, num, val(row), html(row) }
function table(id, cols, rows, def) {
  const [sk, sd] = (P[`${id}s`] ?? def).split(':');
  const col = cols.find((c) => c.k === sk) ?? cols[0];
  const sorted = [...rows].sort((a, b) => {
    const x = col.val(a), y = col.val(b);
    const r = x == null ? 1 : y == null ? -1 : typeof x === 'string' ? x.localeCompare(y) : x - y;
    return sd === 'asc' ? r : -r;
  });
  const th = (c) => (c.val ? `<th class="${c.num ? 'n' : ''}" aria-sort="${c.k === col.k ? (sd === 'asc' ? 'ascending' : 'descending') : 'none'}"><button type="button" data-sort="${id}" data-k="${c.k}">${c.label}<i>${c.k === col.k ? (sd === 'asc' ? '↑' : '↓') : ''}</i></button></th>` : `<th class="${c.num ? 'n' : ''}">${c.label}</th>`);
  // on phones the header row is hidden (rows become cards), so sorting moves into a select
  const opts = cols.filter((c) => c.val).flatMap((c) => [['desc', c.num ? 'high to low' : 'Z to A'], ['asc', c.num ? 'low to high' : 'A to Z']].map(([d, l]) => `<option value="${c.k}:${d}" ${c.k === col.k && d === sd ? 'selected' : ''}>${esc(c.label)}, ${l}</option>`)).join('');
  return `<label class="tsort">Sort <select data-tsort="${id}">${opts}</select></label><div class="tw"><table class="t"><thead><tr>${cols.map(th).join('')}</tr></thead><tbody>${sorted.map((r) => `<tr ${r._attr ?? ''}>${cols.map((c) => `<td class="${c.num ? 'n' : ''}" data-l="${esc(c.label)}">${c.html(r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

// ---------------------------------------------------------------- derived data
const lastCall = (t) => S.calls.find((c) => c.ticker === t);
const decided = (c, k) => {
  const v = c[k === 'h1' ? 'm1' : 'm24'];
  return v == null || Math.abs(v) < S.flatPct ? null : v;
};
function tickerStats(t, k) {
  const cs = S.calls.filter((c) => c.ticker === t);
  const d = cs.map((c) => decided(c, k)).filter((v) => v != null);
  const right = d.filter((v) => v > 0).length;
  return { calls: cs.length, right, wrong: d.length - right, hit: d.length ? right / d.length : null, avg: d.length ? d.reduce((a, b) => a + b, 0) / d.length : null };
}
const hitTxt = (s) => (s.right + s.wrong ? `${Math.round(s.hit * 100)}%` : '—');
const signalWeight = (id) => SIGNALS.find((s) => s.id === id)?.weight ?? 0;
const nowFresh = (t) => t.price && S.now - t.at < 3 * 60e3;
// price history covers at most 24h; until it does, say how much it covers
const chgSpan = () => {
  const h = (S.now - S.since.prices) / 3600e3;
  return h >= 23 ? '24h' : `${Math.max(1, Math.floor(h))}h`;
};

// ---------------------------------------------------------------- page: wire
const wire = {
  bar: () => `<div class="fbar"><input type="search" data-input="q" value="${esc(P.q ?? '')}" placeholder="Filter headlines" aria-label="Filter headlines" />${tickerSelect('t', P.t ?? '')}${seg('f', P.f ?? 'all', [['all', 'All'], ['counted', 'Counted'], ['noise', 'No weight'], ['sector', 'Sector']])}</div>`,
  kpis: () => {
    const n = S.news;
    return kpi('Headlines read', S.newsTotal ?? n.length, S.now - S.since.news < 47 * 3600e3 ? `since ${tfmt(S.since.news)}` : 'last 48 hours', 'Google News RSS, 11 queries, checked every 5 minutes. The list shows the newest 300.') +
      kpi('Count toward a call', n.filter((x) => x.signals.length && x.tickers.length === 1).length, 'one company, a signal, not noise', 'Same rules as /api/rules') +
      kpi('Given no weight', n.filter((x) => x.noise).length, 'recaps, opinion, lists, law-firm ads', 'Noise patterns in /api/rules') +
      kpi('Last news check', S.health.newsAt ? `${ago(S.health.newsAt)}<small> ago</small>` : '—', S.health.errors.includes('feed') ? '<span class="down">last check failed</span>' : 'every 5 minutes', 'Server poll time');
  },
  main: () => {
    const q = (P.q ?? '').toLowerCase();
    const list = S.news.filter((n) => (!P.t || n.tickers.includes(P.t)) && (!q || n.title.toLowerCase().includes(q) || n.source.toLowerCase().includes(q)) &&
      ({ all: true, counted: n.signals.length > 0 && !n.noise, noise: !!n.noise, sector: !n.tickers.length }[P.f ?? 'all']));
    return `<p class="count">${list.length} of ${S.news.length} headlines</p>` + (list.length ? `<ul class="feed">${list.map(newsRow).join('')}</ul>` : empty('Nothing matches.', 'Clear the filters, or wait for the next check in a few minutes.'));
  },
  side: () => `${sideHead('Score a headline', 'Paste any headline. The same rules the agent runs read it in your browser.')}
    <textarea id="hl" rows="4" placeholder="e.g. IonQ wins $54.5 million Air Force Research Lab contract">${esc(P.h ?? '')}</textarea>
    <div class="row"><button class="btn sm" type="button" id="hlGo">Read it</button><button class="btn sm ghost" type="button" id="hlEx">Try a real one</button></div>
    <div id="hlOut" class="out" aria-live="polite"></div>`,
  mount() {
    const go = () => {
      const t = $('#hl').value.trim();
      if (!t) return ($('#hlOut').innerHTML = '<p class="dim">Paste a headline first.</p>');
      const r = read(t);
      const w = r.signals.reduce((a, id) => a + signalWeight(id), 0);
      const names = r.signals.map((id) => SIGNALS.find((s) => s.id === id));
      $('#hlOut').innerHTML = `<dl class="kv">
        <dt>Company</dt><dd>${r.tickers.length ? r.tickers.map((x) => `<b class="tk">${x}</b>`).join(' ') : '<span class="dim">none of the ten</span>'}</dd>
        <dt>Noise</dt><dd>${r.noise ? `<span class="down">${esc(r.noise)}</span>` : 'no'}</dd>
        <dt>Signals</dt><dd>${names.length ? names.map((s) => `<i class="chip ${s.weight < 0 ? 'neg' : 'pos'}">${esc(s.label)} ${s.weight > 0 ? '+' : ''}${s.weight}</i>`).join(' ') : '<span class="dim">none</span>'}</dd>
        <dt>Weight</dt><dd class="big ${w > 0 ? 'up' : w < 0 ? 'down' : ''}">${w > 0 ? '+' : ''}${w}</dd></dl>
        <p class="note">${r.tickers.length > 1 ? 'Names more than one company, so it would not count.' : !r.tickers.length ? 'Not about one of the ten names, so it would not count.' : r.noise ? 'Marked as noise, so it would not count.' : w ? `Counts toward ${r.tickers[0]}. A call needs ${w >= LIMITS.threshold || w <= -LIMITS.threshold ? 'nothing more: this alone reaches' : 'more fresh news to reach'} ±${LIMITS.threshold} within ${LIMITS.freshHours} hours.` : 'No signal pattern matched, so it adds nothing.'}</p>`;
    };
    $('#hlGo').onclick = go;
    $('#hlEx').onclick = () => {
      const pool = S.news.filter((n) => n.signals.length && n.tickers.length === 1);
      const n = (pool.length ? pool : S.news)[Math.floor(Math.random() * Math.min(12, (pool.length ? pool : S.news).length))];
      if (!n) return toast('No headline loaded yet');
      $('#hl').value = n.title;
      go();
    };
    if (P.h) go();
  },
};

// ---------------------------------------------------------------- page: calls
const callStatus = (c) => (c.h24 ? 'scored' : 'open');
const calls = {
  bar: () => `<div class="fbar">${tickerSelect('t', P.t ?? '')}${seg('side', P.side ?? 'all', [['all', 'Both'], ['BUY', 'BUY'], ['SELL', 'SELL']])}${seg('st', P.st ?? 'all', [['all', 'All'], ['open', 'Open'], ['scored', 'Scored']])}</div>`,
  kpis: () => {
    const c = S.calls;
    const open = c.filter((x) => !x.h24).length;
    return kpi('Calls on record', S.score.calls, S.restart ? `none deleted since ${tfmt(S.restart.at)}` : 'none ever deleted', S.restart ? 'One pre-launch restart: 3 calls on stale news discarded. See Docs, Scoring.' : 'Server record; on-chain once WireLog is live') +
      kpi('Waiting for +24h', open, 'still being scored', 'Calls without a 24h reading') +
      kpi('Last call', c[0] ? `${ago(c[0].at)}<small> ago</small>` : '—', c[0] ? `${c[0].side} ${esc(c[0].ticker)} at ${usd(c[0].price)}` : 'most hours, nothing reaches ±3', 'Newest call time') +
      kpi('BUY / SELL', `${c.filter((x) => x.side === 'BUY').length}<small> / ${c.filter((x) => x.side === 'SELL').length}</small>`, 'all time', 'Count by side');
  },
  main: () => {
    const list = S.calls.filter((c) => (!P.t || c.ticker === P.t) && (!P.side || P.side === 'all' || c.side === P.side) && (!P.st || P.st === 'all' || callStatus(c) === P.st));
    if (!S.calls.length) return NO_CALL;
    return `<p class="count">${list.length} of ${S.calls.length} calls</p>` + (list.length ? `<div class="cards grid">${list.map(callCard).join('')}</div>` : empty('No call matches.', 'Change the filters above.'));
  },
  side: () => `${sideHead('Follow a call', 'What a position taken at the call price would be worth now. A simulation: nothing is signed or sent.')}
    <label class="f">Call<select id="fcId">${S.calls.map((c) => `<option value="${c.id}" ${String(c.id) === P.id ? 'selected' : ''}>#${c.id} ${c.side} ${esc(c.ticker)} · ${tfmt(c.at)}</option>`).join('') || '<option value="">No call yet</option>'}</select></label>
    <label class="f">Amount in USD<input id="fcAmt" type="number" min="1" step="1" value="${esc(P.amt ?? '100')}" inputmode="decimal" /></label>
    <div id="fcOut" class="out" aria-live="polite"></div>`,
  live() {
    const out = $('#fcOut');
    if (!out) return;
    const c = S.calls.find((x) => String(x.id) === $('#fcId').value);
    const amt = Number($('#fcAmt').value);
    if (!c) return (out.innerHTML = '<p class="dim">This opens with the first call. Until then the agent is reading, and nothing has reached ±3.</p>');
    if (!(amt > 0)) return (out.innerHTML = '<p class="dim">Enter an amount above zero.</p>');
    const t = S.tickers.find((x) => x.t === c.ticker);
    const now = t?.price;
    const units = amt / c.price;
    const move = now ? ((now / c.price - 1) * 100) * (c.side === 'BUY' ? 1 : -1) : null;
    const pnl = move == null ? null : (amt * move) / 100;
    const cost = c.spread ? (amt * c.spread) : null;
    out.innerHTML = `<dl class="kv">
      <dt>Tokens at the call</dt><dd>${num(units, 4)} ${esc(c.ticker)}</dd>
      <dt>Call price</dt><dd>${usd(c.price)}</dd>
      <dt>Price now</dt><dd>${usd(now)} ${t && !nowFresh(t) ? '<span class="dim">(stale)</span>' : ''}</dd>
      <dt>${c.side === 'BUY' ? 'Result if bought' : 'Result if sold'}</dt><dd class="big ${tone(move)}">${pnl == null ? '—' : `${pnl >= 0 ? '+' : '−'}$${Math.abs(pnl).toFixed(2)}`} <small>${pct(move)}</small></dd>
      <dt>Spread at the call</dt><dd>${cost == null ? '—' : `≈ $${cost.toFixed(2)} (${(c.spread * 100).toFixed(2)}%)`}</dd></dl>
      <p class="note">Mid prices from the Robinhood token price API. A real fill pays half the spread each way. ${c.side === 'SELL' ? 'A SELL result shows what selling held tokens at the call would have saved.' : ''}</p>`;
  },
  mount() {
    $('#fcId').onchange = (e) => (setParam('id', e.target.value), this.live());
    $('#fcAmt').oninput = (e) => (setParam('amt', e.target.value), this.live());
  },
};

// ---------------------------------------------------------------- page: scorecard
function chart() {
  const rows = [...S.calls].reverse().map((c) => ({ c, v: c.m24 ?? c.m1, k: c.m24 != null ? '24h' : '1h' })).filter((r) => r.v != null);
  if (!rows.length) return '';
  const W = 640, H = 150, m = Math.max(1, ...rows.map((r) => Math.abs(r.v)));
  const bw = Math.min(28, (W - 10) / rows.length - 4);
  const bars = rows.map((r, i) => {
    const h = (Math.abs(r.v) / m) * (H / 2 - 12);
    const x = 5 + i * (bw + 4);
    const y = r.v >= 0 ? H / 2 - h : H / 2;
    return `<rect class="${tone(r.v)}" x="${x}" y="${y}" width="${bw}" height="${Math.max(1, h)}" rx="3"><title>#${r.c.id} ${r.c.side} ${r.c.ticker}: ${pct(r.v)} at ${r.k}</title></rect>`;
  }).join('');
  return `<figure class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Signed move of each call, oldest to newest"><line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}"/>${bars}</svg><figcaption>Each bar is one call, oldest left: above the line it was right, below it was wrong (24h reading, else 1h).</figcaption></figure>`;
}
const score = {
  bar: () => `<div class="fbar">${tickerSelect('t', P.t ?? '')}</div>`,
  kpis: () => {
    const c = (k) => S.score[k];
    const r = (v) => (v.right + v.wrong ? `${v.right}<small>/${v.right + v.wrong}</small>` : '—');
    return kpi('Right at +1h', r(c('h1')), c('h1').right + c('h1').wrong ? `avg ${pct(c('h1').avg)} on decided` : 'no decided result yet', 'Token price 1h after the call, ±10 min') +
      kpi('Right at +24h', r(c('h24')), c('h24').right + c('h24').wrong ? `avg ${pct(c('h24').avg)} on decided` : 'no decided result yet', 'Token price 24h after the call, ±1h') +
      kpi('Flat', c('h1').flat + c('h24').flat, `moves under ${S.flatPct}%`, 'Flat band from /api/state') +
      kpi('Closed or missed', c('h1').closed + c('h24').closed + c('h1').missed + c('h24').missed, 'market shut, or no price in time', 'Horizon states');
  },
  main: () => {
    if (!S.calls.length) return NO_CALL;
    const list = S.calls.filter((c) => !P.t || c.ticker === P.t);
    return chart() + table('sc', [
      { k: 'at', label: 'Time', val: (c) => c.at, html: (c) => tfmt(c.at) },
      { k: 'tk', label: 'Call', val: (c) => c.ticker, html: (c) => `<b class="side ${c.side.toLowerCase()}">${c.side}</b> ${esc(c.ticker)}` },
      { k: 'p', label: 'Price then', num: true, val: (c) => c.price, html: (c) => usd(c.price) },
      { k: 'm1', label: '+1h', num: true, val: (c) => c.m1, html: (c) => mark(c, 'h1') },
      { k: 'm24', label: '+24h', num: true, val: (c) => c.m24, html: (c) => mark(c, 'h24') },
      { k: 's', label: 'Score', num: true, val: (c) => c.score, html: (c) => `${c.score > 0 ? '+' : ''}${c.score}` },
      { k: 'r', label: 'Record', html: (c) => (c.tx ? `<a href="${EXPLORER}/tx/${esc(c.tx)}" target="_blank" rel="noopener">tx ↗</a>` : `<a href="${link('score', { ...P, v: c.id })}">#${esc(c.hash.slice(2, 10))}</a>`) },
    ], list, 'at:desc');
  },
  side: () => `${sideHead('Verify a call', 'Recompute a call’s fingerprint in your browser and compare it with the record.')}
    <label class="f">Call<select id="vId">${S.calls.map((c) => `<option value="${c.id}" ${String(c.id) === P.v ? 'selected' : ''}>#${c.id} ${c.side} ${esc(c.ticker)} · ${tfmt(c.at)}</option>`).join('') || '<option value="">No call yet</option>'}</select></label>
    <button class="btn sm" type="button" id="vGo">Check it</button>
    <div id="vOut" class="out" aria-live="polite"></div>`,
  mount() {
    const go = () => {
      const c = S.calls.find((x) => String(x.id) === $('#vId').value);
      if (!c) return ($('#vOut').innerHTML = '<p class="dim">Opens with the first call.</p>');
      setParam('v', c.id);
      const pre = preimage(c);
      const h = keccak256(toHex(pre));
      const ok = h === c.hash;
      $('#vOut').innerHTML = `<p class="verdict ${ok ? 'up' : 'down'}">${ok ? '✓ Matches the record' : '✗ Does not match'}</p>
        <dl class="kv"><dt>Computed</dt><dd><code>${h.slice(0, 18)}…</code></dd><dt>On record</dt><dd><code>${esc(c.hash.slice(0, 18))}…</code></dd>
        <dt>On-chain</dt><dd>${c.tx ? `<a href="${EXPLORER}/tx/${esc(c.tx)}" target="_blank" rel="noopener">block ${c.block} ↗</a>` : S.log.address ? 'queued for the log' : '<span class="dim">log contract not live yet</span>'}</dd></dl>
        <details><summary>Preimage</summary><pre>${esc(pre)}</pre></details>
        <p class="note">keccak256 of ticker, side, price, time and evidence. Change one character and the hash changes.</p>`;
    };
    $('#vGo').onclick = go;
    if (P.v) go();
  },
};

// ---------------------------------------------------------------- page: activity
const KINDS = [['all', 'All'], ['agent', 'Agent'], ['news', 'Headlines'], ['poll', 'Checks'], ['call', 'Calls'], ['score', 'Scores'], ['chain', 'On-chain'], ['market', 'Session']];
let paused = null;
const activity = {
  bar: () => `<div class="fbar">${seg('k', P.k ?? 'all', KINDS)}<button class="btn sm ghost" type="button" id="pause">${paused ? 'Resume' : 'Pause'}</button></div>`,
  kpis: () => {
    const ev = S.events, day = S.now - 24 * 3600e3;
    const d = ev.filter((e) => e.at > day);
    return kpi('Events, 24h', d.length >= 150 ? '150+' : d.length, 'newest 150 shown here, all in /api/events', 'Server activity log') +
      kpi('Headlines tagged', d.filter((e) => e.kind === 'news').length, 'last 24 hours', 'News events') +
      kpi('News checks', d.filter((e) => e.kind === 'poll').length, 'one every 5 minutes', 'Poll events') +
      kpi('Last event', ev[0] ? `${ago(ev[0].at)}<small> ago</small>` : '—', `running since ${tfmt(Math.min(S.since.news, S.since.prices))}`, 'Newest event time; the server keeps its data since it first started');
  },
  main: () => {
    const src = paused ?? S.events;
    const list = src.filter((e) => !P.k || P.k === 'all' || e.kind === P.k);
    if (!list.length) return empty('No events yet.', 'The first news check runs within five minutes of a restart.');
    const ref = (e) => (e.kind === 'chain' ? `<a href="${EXPLORER}/tx/${esc(e.ref)}" target="_blank" rel="noopener">tx ↗</a>` : e.kind === 'call' || e.kind === 'score' ? `<a href="${link('calls', { id: e.ref })}">#${esc(e.ref)}</a>` : e.kind === 'news' ? `<i class="chip ${e.ref === 'noise' ? '' : Number(e.ref) > 0 ? 'pos' : Number(e.ref) < 0 ? 'neg' : ''}">${esc(e.ref)}</i>` : '');
    return `<ol class="log">${list.map((e) => `<li class="k-${esc(e.kind)}"><time title="${tfmt(e.at)}">${tfmt(e.at, false)}</time><b>${esc(KINDS.find(([k]) => k === e.kind)?.[1] ?? e.kind)}</b><span>${esc(e.text)}</span>${ref(e)}</li>`).join('')}</ol>`;
  },
  side: () => `${sideHead('Take the log with you', 'The full activity log is open. Download it, or point a reader or script at it.')}
    <div class="row"><button class="btn sm" type="button" id="dlJson">Download JSON</button><button class="btn sm ghost" type="button" id="dlCsv">Download CSV</button></div>
    <label class="f">Calls as RSS<div class="ca mini"><code>${esc(location.origin)}/feed.xml</code><button type="button" class="ca-b" data-copy="${esc(location.origin)}/feed.xml">Copy</button></div></label>
    <label class="f">Everything as JSON<div class="ca mini"><code>${esc(location.origin)}/api/state</code><button type="button" class="ca-b" data-copy="${esc(location.origin)}/api/state">Copy</button></div></label>
    <p class="note">The log holds the latest 800 events.</p>`,
  mount() {
    const dl = async (kind) => {
      try {
        const ev = await (await fetch('/api/events')).json();
        const body = kind === 'json' ? JSON.stringify(ev, null, 1) : 'time_utc,kind,text,ref\n' + ev.map((e) => [new Date(e.at).toISOString(), e.kind, e.text, e.ref ?? ''].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([body], { type: kind === 'json' ? 'application/json' : 'text/csv' })), download: `qubitwire-activity.${kind}` });
        a.click();
        toast(`Saved ${ev.length} events`);
      } catch {
        toast('Could not reach the server', 'bad');
      }
    };
    $('#dlJson').onclick = () => dl('json');
    $('#dlCsv').onclick = () => dl('csv');
  },
};

// ---------------------------------------------------------------- page: market
const market = {
  bar: () => `<div class="fbar">${seg('pool', P.pool ?? 'all', [['all', 'All ten'], ['pure', 'Pure quantum'], ['big', 'Big tech']])}</div>`,
  kpis: () => {
    const ts = S.tickers;
    const spreads = ts.filter((t) => t.spread).map((t) => t.spread).sort((a, b) => a - b);
    const mover = [...ts].filter((t) => change(t) != null).sort((a, b) => Math.abs(change(b)) - Math.abs(change(a)))[0];
    return kpi('Session', S.market.open ? '<span class="up">Open</span>' : '<span class="flat">Closed</span>', 'Sun 20:00 to Fri 20:00 New York', 'Robinhood stock token 24/5 hours') +
      kpi('Tokens priced', `${ts.filter(nowFresh).length}<small>/${ts.length}</small>`, `last read ${S.health.pricesAt ? ago(S.health.pricesAt) + ' ago' : '—'}`, 'api.robinhood.com/rhj/prices, every minute') +
      kpi('Median spread', spreads.length ? `${(spreads[spreads.length >> 1] * 100).toFixed(2)}%` : '—', 'ask minus bid, over mid', 'Same price API') +
      kpi(`Top mover, ${chgSpan()}`, mover ? `${esc(mover.t)} <small class="${tone(change(mover))}">${pct(change(mover))}</small>` : '—', mover ? esc(mover.name) : 'needs more price history', 'Server price history');
  },
  main: () => {
    const ts = S.tickers.filter((t) => !P.pool || P.pool === 'all' || (P.pool === 'pure' ? t.pure : !t.pure)).map((t) => ({ ...t, chg: change(t), st: tickerStats(t.t, 'h24'), _attr: `data-focus="${t.t}" class="${focusT() === t.t ? 'on' : ''}"` }));
    return table('mk', [
      { k: 't', label: 'Token', val: (t) => t.t, html: (t) => `<b class="tk">${t.t}</b> <span class="nm">${esc(t.name)}</span>` },
      { k: 'p', label: 'Price', num: true, val: (t) => t.price, html: (t) => `${usd(t.price)}${t.halted ? ' <i class="chip neg">halted</i>' : ''}` },
      { k: 'c', label: chgSpan(), num: true, val: (t) => t.chg, html: (t) => `<span class="${tone(t.chg)}">${pct(t.chg)}</span>` },
      { k: 'g', label: 'Chart', html: (t) => spark(t.history, 90, 24) },
      { k: 's', label: 'Spread', num: true, val: (t) => t.spread, html: (t) => (t.spread ? `${(t.spread * 100).toFixed(2)}%` : '—') },
      { k: 'n', label: 'News 24h', num: true, val: (t) => t.headlines, html: (t) => t.headlines },
      { k: 'k', label: 'Calls', num: true, val: (t) => t.st.calls, html: (t) => t.st.calls },
      { k: 'h', label: 'Right 24h', num: true, val: (t) => t.st.hit, html: (t) => hitTxt(t.st) },
    ], ts, 'n:desc');
  },
  side: () => tradeSide(),
  live: () => tradeLive(),
  mount: () => tradeMount(),
};

// ---------------------------------------------------------------- trade: Uniswap v3 swap, signed in the user's own wallet
const CHAIN_HEX = '0x1237'; // 4663
const SLIPS = [['50', '0.5%'], ['100', '1%'], ['300', '3%']];
const MAX_GAP = 0.1; // refuse a fill more than 10% worse than Robinhood's own price
const Q = { key: '', data: null, err: '', loading: false, at: 0, busy: '' };
const tradeT = () => (route === 'desk' ? focusT() : P.t ?? focusT());
const tradeArgs = () => {
  const t = tradeT(), side = P.ts ?? 'buy', pay = P.pay ?? 'usdg', amt = Number(P.amt ?? (side === 'sell' ? '0.1' : pay === 'eth' ? '0.02' : '25'));
  return { t, side, pay, amt, cash: pay === 'eth' ? 'ETH' : 'USDG' };
};
const SWAP_T = ['QUBT', 'IBM', 'GOOGL', 'MSFT', 'NVDA']; // tokens with a Uniswap v3 pool; the quote decides the rest
function tradeSide() {
  const a = tradeArgs();
  const inUnit = a.side === 'buy' ? a.cash : a.t;
  return `${sideHead('Trade', 'Swap on Uniswap v3 from your own wallet. You sign every step; Qubitwire adds no fee and never holds funds.')}
    <label class="f">Token${tickerSelect('t', a.t, '')}</label>
    <div class="f">Side${seg('ts', a.side, [['buy', 'Buy'], ['sell', 'Sell']])}</div>
    <div class="f"><span id="tpPayL">${a.side === 'buy' ? 'Pay with' : 'Receive'}</span>${seg('pay', a.pay, [['usdg', 'USDG'], ['eth', 'ETH']])}</div>
    <label class="f"><span id="tpAmtL">${a.side === 'buy' ? 'You pay' : 'You sell'}</span> <span class="dim" id="tpUnit">${esc(inUnit)}</span><input id="tpAmt" type="number" min="0" step="any" value="${esc(String(a.amt))}" inputmode="decimal" /></label>
    <div class="f">Max slippage${seg('slip', P.slip ?? '50', SLIPS)}</div>
    <div id="tpOut" class="out" aria-live="polite"></div>
    <p class="note">Stock tokens track a share price but are not shares. Thin pools move fast. Not financial advice.</p>`;
}
async function fetchQuote(force) {
  const a = tradeArgs();
  const from = wallet.connected ? wallet.addr : '';
  const key = `${a.t}|${a.side}|${a.pay}|${a.amt}|${from}`;
  if (!(a.amt > 0)) return;
  if (!force && Q.key === key && (Q.loading || Date.now() - Q.at < 15e3)) return;
  Q.key = key;
  Q.loading = true;
  try {
    const r = await fetch(`/api/quote?${new URLSearchParams({ t: a.t, side: a.side, pay: a.pay, amt: String(a.amt), ...(from ? { from } : {}) })}`, { cache: 'no-store' });
    const d = await r.json();
    if (Q.key !== key) return;
    if (!r.ok) throw new Error(d.error);
    Object.assign(Q, { data: d, err: '', at: Date.now() });
  } catch (e) {
    if (Q.key === key) Object.assign(Q, { data: null, err: e.message, at: Date.now() });
  }
  if (Q.key === key) Q.loading = false;
  if (Q.key === key) tradeLive(true);
}
function tradeLive(fromFetch) {
  const out = $('#tpOut');
  if (!out) return;
  const a = tradeArgs();
  const unit = $('#tpUnit');
  if (unit) unit.textContent = a.side === 'buy' ? a.cash : a.t;
  if ($('#tpPayL')) $('#tpPayL').textContent = a.side === 'buy' ? 'Pay with' : 'Receive';
  if ($('#tpAmtL')) $('#tpAmtL').textContent = a.side === 'buy' ? 'You pay' : 'You sell';
  const slip = Number(P.slip ?? 50);
  const lc = lastCall(a.t);
  const ln = S.news.find((n) => n.tickers.includes(a.t));
  const extra = `<dl class="kv"><dt>Agent’s last call</dt><dd>${lc ? `<a href="${link('calls', { t: a.t })}">${lc.side} ${ago(lc.at)} ago</a> · 24h ${mark(lc, 'h24')}` : '<span class="dim">none on this token</span>'}</dd></dl>
    ${ln ? `<p class="note">Latest: <a href="${href(ln.url)}" target="_blank" rel="noopener nofollow">${esc(ln.title)}</a></p>` : ''}`;
  if (!(a.amt > 0)) return (out.innerHTML = `<p class="dim">Enter an amount above zero.</p>${extra}`);
  if (!fromFetch) fetchQuote();
  const d = Q.data && Q.key.startsWith(`${a.t}|${a.side}|${a.pay}|${a.amt}|`) ? Q.data : null;
  if (!d) {
    if (Q.err && !Q.loading) return (out.innerHTML = `<p class="dim">Could not get a quote: ${esc(Q.err)}</p><button class="btn sm ghost" type="button" data-act="requote">Try again</button>${extra}`);
    return (out.innerHTML = `<div class="skeleton"></div><p class="dim">Asking the pools…</p>${extra}`);
  }
  if (!d.route) {
    return (out.innerHTML = `<p class="dim">No Uniswap v3 pool can fill this for ${esc(a.t)}${SWAP_T.includes(a.t) ? ' at this size' : ''}. ${SWAP_T.includes(a.t) ? 'Try a smaller amount.' : `Its on-chain pools hold under a few hundred dollars, so trade ${esc(a.t)} in the Robinhood app.`}</p>
      <a class="btn sm ghost" href="https://dexscreener.com/robinhood/${esc(S.tickers.find((x) => x.t === a.t)?.address ?? '')}" target="_blank" rel="noopener">${esc(a.t)} pools on DEX Screener ↗</a>${extra}`);
  }
  const outUnit = a.side === 'buy' ? a.t : a.cash;
  const min = d.out * (1 - slip / 1e4);
  const hops = d.route.tokens.length - 1;
  const via = hops > 1 ? ' via USDG' : '';
  const gap = d.vsRef;
  const tooFar = gap != null && gap < -MAX_GAP;
  const w = d.wallet;
  let btn;
  if (Q.busy) btn = `<button class="btn wide" type="button" disabled>${esc(Q.busy)}</button>`;
  else if (!wallet.connected) btn = `<button class="btn wide" type="button" data-act="tradeConnect">Connect wallet to trade</button>`;
  else if (tooFar) btn = `<button class="btn wide" type="button" disabled>Fill too far from Robinhood price</button>`;
  else if (w && !w.enough) btn = `<button class="btn wide" type="button" disabled>Not enough ${esc(a.side === 'buy' ? a.cash : a.t)}</button>`;
  else if (w && !w.approved) btn = `<button class="btn wide" type="button" data-act="approve">Approve ${esc(a.side === 'buy' ? a.cash : a.t)}, then swap</button>`;
  else btn = `<button class="btn wide" type="button" data-act="swap">${a.side === 'buy' ? 'Buy' : 'Sell'} ${esc(a.t)}</button>`;
  out.innerHTML = `<dl class="kv">
      <dt>You get about</dt><dd class="big">${num(d.out, d.out < 1 ? 6 : 4)} <small>${esc(outUnit)}</small></dd>
      <dt>At least</dt><dd>${num(min, min < 1 ? 6 : 4)} <small class="dim">after ${slip / 100}% slippage</small></dd>
      <dt>Price per share</dt><dd>${a.side === 'buy' ? usd((a.amt * (a.pay === 'eth' ? d.ethUsd ?? NaN : 1)) / d.out) : usd((d.out * (a.pay === 'eth' ? d.ethUsd ?? NaN : 1)) / a.amt)}${d.refPrice ? ` <small class="dim">Robinhood ${usd(d.refPrice)}</small>` : ''}</dd>
      <dt>Vs Robinhood price</dt><dd>${gap == null ? '<span class="dim">no live price to compare</span>' : `<span class="${gap < -0.02 ? 'neg' : ''}">${gap >= 0 ? '+' : ''}${(gap * 100).toFixed(2)}%</span>`}</dd>
      <dt>Route</dt><dd>Uniswap v3${via} · ${d.route.fees.map((f) => `${f / 1e4}%`).join(' + ')} pool${hops > 1 ? 's' : ''}</dd>
      ${w ? `<dt>Your balance</dt><dd>${num(w.balance, 6)} ${esc(a.side === 'buy' ? a.cash : a.t)} · ${num(w.eth, 5)} ETH for gas</dd>` : ''}
      <dt>Quoted at</dt><dd>block #${num(d.block, 0)} · ${ago(d.at)} ago</dd></dl>
    ${tooFar ? `<p class="note neg">This pool would fill ${(gap * -100).toFixed(1)}% below Robinhood's own price. That is a thin pool, not a bargain, so the button is off. Try a smaller amount.</p>` : gap != null && gap < -0.02 ? `<p class="note">Fill is ${(gap * -100).toFixed(1)}% worse than Robinhood's price: the pool is thin at this size.</p>` : ''}
    ${btn}${extra}`;
}
let tradeTimer;
function tradeMount() {
  $('#tpAmt').oninput = (e) => {
    setParam('amt', e.target.value);
    clearTimeout(tradeTimer);
    tradeTimer = setTimeout(() => tradeLive(), 350);
  };
}
async function ensureWallet() {
  if (!window.ethereum) throw new Error('No wallet extension found in this browser');
  const [acc] = await window.ethereum.request({ method: 'eth_requestAccounts' });
  if (!acc) throw new Error('No account selected');
  if (acc.toLowerCase() !== wallet.addr || !wallet.connected) setWallet(acc, true);
  const id = await window.ethereum.request({ method: 'eth_chainId' });
  if (id !== CHAIN_HEX) {
    try {
      await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN_HEX }] });
    } catch (e) {
      if (e.code !== 4902) throw new Error('Switch your wallet to Robinhood Chain to trade');
      await window.ethereum.request({ method: 'wallet_addEthereumChain', params: [{ chainId: CHAIN_HEX, chainName: 'Robinhood Chain', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: ['https://robinhood-rpc.publicnode.com'], blockExplorerUrls: [EXPLORER] }] });
    }
  }
  return acc.toLowerCase();
}
async function sendTx(from, tx) {
  const hash = await window.ethereum.request({ method: 'eth_sendTransaction', params: [{ from, ...tx }] });
  for (let i = 0; i < 120; i++) {
    const r = await window.ethereum.request({ method: 'eth_getTransactionReceipt', params: [hash] });
    if (r) {
      if (r.status !== '0x1') throw Object.assign(new Error('The transaction reverted on chain'), { hash });
      return hash;
    }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  throw Object.assign(new Error('Still pending after 3 minutes; check your wallet'), { hash });
}
const txLink = (h) => `<a href="${EXPLORER}/tx/${esc(h)}" target="_blank" rel="noopener">view on Blockscout ↗</a>`;
async function trade(kind) {
  const a = tradeArgs();
  try {
    Q.busy = 'Waiting for your wallet…';
    tradeLive(true);
    const user = await ensureWallet();
    await fetchQuote(true);
    if (kind === 'connect') {
      toast('Wallet connected. Nothing is signed until you press Buy, Sell or Approve.');
      Q.busy = '';
      return tradeLive(true);
    }
    let d = Q.data;
    if (!d?.route) throw new Error('No route for this trade right now');
    if (d.vsRef != null && d.vsRef < -MAX_GAP) throw new Error('Fill too far from Robinhood price');
    if (d.wallet && !d.wallet.enough) throw new Error(`Not enough ${a.side === 'buy' ? a.cash : a.t}`);
    if (kind === 'approve' && d.wallet && !d.wallet.approved) {
      Q.busy = 'Approve in your wallet…';
      tradeLive(true);
      const h = await sendTx(user, approveCall(d.route.tokens[0], d.route.router, d.route.amountIn));
      toast(`Approved ${a.side === 'buy' ? a.cash : a.t} for this amount · ${txLink(h)}`, '', true);
      await fetchQuote(true);
      d = Q.data;
    }
    Q.busy = 'Confirm the swap in your wallet…';
    tradeLive(true);
    const h = await sendTx(user, swapCall(d, user, Number(P.slip ?? 50)));
    toast(`${a.side === 'buy' ? 'Bought' : 'Sold'} ${a.t} · ${txLink(h)}`, '', true);
    loadWallet();
  } catch (e) {
    const msg = e.code === 4001 ? 'Cancelled in your wallet' : e.shortMessage ?? e.message;
    toast(`${msg}${e.hash ? ` · ${txLink(e.hash)}` : ''}`, 'bad', true);
  }
  Q.busy = '';
  await fetchQuote(true);
}

// ---------------------------------------------------------------- page: token + holders
let HOLD = null;
async function loadHolders() {
  if (!S?.token.ca) return;
  try {
    HOLD = await (await fetch('/api/holders', { cache: 'no-store' })).json();
  } catch {
    HOLD = HOLD ?? null;
  }
  if (route === 'token') paintMain();
}
const countdown = () => {
  const ms = S.token.launchAt - Date.now();
  if (ms <= 0) return 'any minute';
  const h = Math.floor(ms / 3600e3), m = Math.floor((ms % 3600e3) / 60e3), s = Math.floor((ms % 60e3) / 1e3);
  return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
};
const token = {
  kpis: () => {
    const m = S.token.market;
    if (!S.token.ca) {
      const when = S.token.launchAt ? new Date(S.token.launchAt).toUTCString().slice(5, 22) + ' UTC' : 'at launch';
      return kpi('Status', 'Not live', `opens ${when}`, 'Launch time set on the server') + kpi('Price', '—', 'read from Pons after launch', 'ponsfamily.com/api/launches') + kpi('Market cap', '—', 'read from Pons after launch', 'ponsfamily.com/api/launches') + kpi('Holders', '—', 'rebuilt from Transfer events', 'Robinhood Chain logs');
    }
    return kpi('Price', m?.priceUsd ? `$${m.priceUsd.toPrecision(4)}` : '—', m ? `${esc(m.stage)} on Pons` : 'loading', 'ponsfamily.com/api/launches') +
      kpi('Market cap', big(m?.marketCapUsd), `${num(m?.trades, 0)} trades`, 'Pons') +
      kpi('Volume', big(m?.volumeUsd), 'since launch', 'Pons') +
      kpi('Holders', HOLD ? num(HOLD.count, 0) : '—', HOLD ? `read at block #${num(HOLD.block, 0)}` : 'scanning logs', 'Transfer events since the launch block');
  },
  main: () => {
    if (!S.token.ca) return empty('$QUBIT opens at launch.', 'From that minute this page lists every holder, rebuilt from on-chain Transfer events, plus price, market cap and volume from Pons. Nothing is shown before it exists.', `<p class="count-big" id="cd">${countdown()}</p>`);
    if (!HOLD) return '<div class="skeleton tall"></div>';
    if (!HOLD.top.length) return empty('No holders yet.', `Scanned to block #${num(HOLD.block, 0)}.`);
    return table('hd', [
      { k: 'r', label: '#', num: true, val: (h) => h.i, html: (h) => h.i },
      { k: 'a', label: 'Wallet', val: (h) => h.address, html: (h) => `<a href="${EXPLORER}/address/${esc(h.address)}" target="_blank" rel="noopener"><code>${short(h.address)}</code></a> ${h.label ? `<i class="chip">${esc(h.label)}</i>` : ''}` },
      { k: 'n', label: 'Amount', num: true, val: (h) => h.amount, html: (h) => num(h.amount, 0) },
      { k: 's', label: 'Share', num: true, val: (h) => h.share, html: (h) => `<span class="sbar"><i style="width:${Math.min(100, h.share * 100 * 4).toFixed(1)}%"></i></span>${(h.share * 100).toFixed(2)}%` },
    ], HOLD.top.map((h, i) => ({ ...h, i: i + 1 })), 'n:desc') + `<p class="note">Top 100 wallets. ${num(HOLD.transfers, 0)} transfers read.</p>`;
  },
  side: () => (S.token.ca
    ? `${sideHead('Check a wallet', `How much $${S.token.symbol} an address holds and its share of supply.`)}
      <label class="f">Address<input id="twA" placeholder="0x…" value="${esc(P.a ?? wallet.addr ?? '')}" spellcheck="false" autocomplete="off" /></label>
      <button class="btn sm" type="button" id="twGo">Check</button><div id="twOut" class="out" aria-live="polite"></div>
      <a class="btn ghost wide" href="${href(buyUrl(S.token.ca))}" target="_blank" rel="noopener">Buy $${S.token.symbol} on Pons ↗</a>`
    : `${sideHead('Launch', '$QUBIT opens on Pons, Robinhood Chain.')}<p class="count-big" id="cd2">${countdown()}</p><p class="note">The contract address appears here, in the footer bar and on the home page at the same minute. No address is shared before then.</p><a class="btn sm ghost" href="${link('alerts')}">Set up alerts</a>`),
  mount() {
    const b = $('#twGo');
    if (!b) return;
    b.onclick = async () => {
      const a = $('#twA').value.trim();
      if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return toast('That is not an address', 'bad');
      setParam('a', a);
      $('#twOut').innerHTML = '<div class="skeleton"></div>';
      try {
        const r = await fetch(`/api/wallet/${a}`);
        const w = await r.json();
        if (!r.ok) throw new Error(w.error);
        const h = w.holdings.find((x) => x.address.toLowerCase() === S.token.ca.toLowerCase());
        const sup = S.token.market?.supply;
        $('#twOut').innerHTML = `<dl class="kv"><dt>$${S.token.symbol}</dt><dd class="big">${num(h?.amount ?? 0, 0)}</dd><dt>Share</dt><dd>${h && sup ? `${((h.amount / sup) * 100).toFixed(3)}%` : '—'}</dd><dt>Value</dt><dd>${h?.value ? usd(h.value) : '—'}</dd><dt>Read at</dt><dd>block #${num(w.block, 0)}</dd></dl>`;
      } catch (e) {
        $('#twOut').innerHTML = `<p class="down">Could not read the chain: ${esc(e.message)}</p>`;
      }
    };
    if (P.a) b.click();
  },
};

// ---------------------------------------------------------------- page: leaderboard
const board = {
  bar: () => `<div class="fbar">${seg('lb', P.lb ?? 'tickers', [['tickers', 'Tickers'], ['signals', 'Signals'], ['sources', 'News sources']])}${seg('hz', P.hz ?? 'h24', [['h1', '+1h'], ['h24', '+24h']])}</div>`,
  kpis: () => {
    const hz = P.hz ?? 'h24';
    const best = S.tickers.map((t) => ({ t: t.t, ...tickerStats(t.t, hz) })).filter((x) => x.right + x.wrong).sort((a, b) => b.hit - a.hit || b.right - a.right)[0];
    const busy = [...S.tickers].sort((a, b) => b.headlines - a.headlines)[0];
    const src = Object.entries(S.news.reduce((m, n) => ((m[n.source] = (m[n.source] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1])[0];
    const sig = new Set(S.calls.flatMap((c) => c.evidence.map((e) => e.label)));
    return kpi('Best read ticker', best ? `${best.t} <small>${hitTxt(best)}</small>` : '—', best ? `${best.right} of ${best.right + best.wrong} right` : 'needs a decided call', `Calls scored at ${hz === 'h1' ? '+1h' : '+24h'}`) +
      kpi('Most news, 24h', busy?.headlines ? `${busy.t} <small>${busy.headlines}</small>` : '—', busy ? esc(busy.name) : '', 'Tagged headlines') +
      kpi('Top source', src ? `<span class="trunc">${esc(src[0])}</span>` : '—', src ? `${src[1]} headlines in 48h` : '', 'Google News source field') +
      kpi('Signal types used', sig.size, `of ${SIGNALS.length} in the rulebook`, 'Evidence on calls');
  },
  main: () => {
    const hz = P.hz ?? 'h24', lb = P.lb ?? 'tickers';
    if (lb === 'tickers') {
      const rows = S.tickers.map((t) => ({ t: t.t, name: t.name, news: t.headlines, ...tickerStats(t.t, hz) }));
      return table('lt', [
        { k: 't', label: 'Ticker', val: (r) => r.t, html: (r) => `<b class="tk">${r.t}</b> <span class="nm">${esc(r.name)}</span>` },
        { k: 'c', label: 'Calls', num: true, val: (r) => r.calls, html: (r) => r.calls },
        { k: 'r', label: 'Right', num: true, val: (r) => r.right, html: (r) => r.right },
        { k: 'w', label: 'Wrong', num: true, val: (r) => r.wrong, html: (r) => r.wrong },
        { k: 'h', label: 'Hit rate', num: true, val: (r) => r.hit, html: (r) => hitTxt(r) },
        { k: 'a', label: 'Avg move', num: true, val: (r) => r.avg, html: (r) => `<span class="${tone(r.avg)}">${pct(r.avg)}</span>` },
        { k: 'n', label: 'News 24h', num: true, val: (r) => r.news, html: (r) => r.news },
      ], rows, 'c:desc');
    }
    if (lb === 'signals') {
      const m = {};
      for (const c of S.calls) {
        const v = decided(c, hz);
        for (const e of c.evidence) {
          const x = (m[e.label] ??= { label: e.label, weight: e.weight, n: 0, right: 0, wrong: 0 });
          x.n++;
          if (v != null) v > 0 ? x.right++ : x.wrong++;
        }
      }
      const rows = SIGNALS.map((s) => m[s.label] ?? { label: s.label, weight: s.weight, n: 0, right: 0, wrong: 0 }).map((x) => ({ ...x, hit: x.right + x.wrong ? x.right / (x.right + x.wrong) : null }));
      return table('ls', [
        { k: 'l', label: 'Signal', val: (r) => r.label, html: (r) => esc(r.label) },
        { k: 'w', label: 'Weight', num: true, val: (r) => r.weight, html: (r) => `<span class="${r.weight > 0 ? 'up' : 'down'}">${r.weight > 0 ? '+' : ''}${r.weight}</span>` },
        { k: 'n', label: 'In calls', num: true, val: (r) => r.n, html: (r) => r.n },
        { k: 'r', label: 'Right', num: true, val: (r) => r.right, html: (r) => r.right },
        { k: 'x', label: 'Wrong', num: true, val: (r) => r.wrong, html: (r) => r.wrong },
        { k: 'h', label: 'Hit rate', num: true, val: (r) => r.hit, html: (r) => (r.hit == null ? '—' : `${Math.round(r.hit * 100)}%`) },
      ], rows, 'n:desc');
    }
    const m = {};
    for (const n of S.news) {
      const x = (m[n.source] ??= { src: n.source, n: 0, counted: 0, noise: 0 });
      x.n++;
      if (n.noise) x.noise++;
      else if (n.signals.length && n.tickers.length === 1) x.counted++;
    }
    return table('lo', [
      { k: 's', label: 'Source', val: (r) => r.src, html: (r) => esc(r.src) },
      { k: 'n', label: 'Headlines', num: true, val: (r) => r.n, html: (r) => r.n },
      { k: 'c', label: 'Counted', num: true, val: (r) => r.counted, html: (r) => r.counted },
      { k: 'x', label: 'No weight', num: true, val: (r) => r.noise, html: (r) => r.noise },
    ], Object.values(m), 'n:desc');
  },
  side: () => `${sideHead('How ranks are made', 'All from the public record, recomputed on every refresh.')}
    <ul class="ticks"><li>A call is right when the token moved its way by at least ${S.flatPct}% at the chosen horizon.</li><li>Flat, closed and missed readings are left out of hit rates.</li><li>Signals are credited once per call they appear in.</li><li>Sources count headlines from the last 48 hours.</li></ul>
    <a class="btn sm ghost" href="/docs/#rules">Read the rulebook</a>`,
};

// ---------------------------------------------------------------- page: portfolio
const wallet = { addr: localStorage.getItem('qw-addr') || '', data: null, err: '', loading: false, connected: false };
async function loadWallet() {
  if (!wallet.addr) return;
  wallet.loading = true;
  try {
    const r = await fetch(`/api/wallet/${wallet.addr}`);
    const w = await r.json();
    if (!r.ok) throw new Error(w.error);
    wallet.data = w;
    wallet.err = '';
  } catch (e) {
    wallet.err = e.message;
  }
  wallet.loading = false;
  if (route === 'portfolio') paint();
}
function setWallet(a, connected = false) {
  wallet.addr = a ? a.toLowerCase() : '';
  wallet.connected = connected && !!a;
  wallet.data = null;
  if (a) localStorage.setItem('qw-addr', wallet.addr);
  else localStorage.removeItem('qw-addr');
  connectBtn();
  if (a) loadWallet();
  if (route === 'portfolio') render(true);
}
function connectBtn() {
  const b = $('#connect');
  b.textContent = wallet.addr ? short(wallet.addr) : 'Connect wallet';
  b.classList.toggle('on', !!wallet.addr);
}
async function connect() {
  if (wallet.addr) return (location.hash = link('portfolio'));
  if (!window.ethereum) {
    toast('No wallet extension found. Paste an address on Portfolio instead.');
    return (location.hash = link('portfolio'));
  }
  try {
    const [a] = await window.ethereum.request({ method: 'eth_requestAccounts' });
    setWallet(a, true);
    toast('Wallet connected. Nothing is signed unless you press a trade button.');
    location.hash = link('portfolio');
  } catch {
    toast('Connection was cancelled', 'bad');
  }
}
window.ethereum?.on?.('accountsChanged', (a) => wallet.connected && setWallet(a[0] ?? '', true));

const portfolio = {
  kpis: () => {
    const w = wallet.data;
    const own = w?.holdings.find((h) => h.address.toLowerCase() === S.token.ca);
    const stocks = w?.holdings.filter((h) => h.address.toLowerCase() !== S.token.ca) ?? [];
    const val = stocks.reduce((a, h) => a + (h.value ?? 0), 0);
    return kpi('Quantum tokens', w ? (val ? usd(val) : '$0.00') : '—', w ? `${stocks.length} of ${S.tickers.length} held` : 'no address yet', 'balanceOf on each token, valued at mid') +
      kpi('ETH', w ? num(w.eth, 4) : '—', 'for gas', 'eth_getBalance') +
      kpi(`$${S.token.symbol || 'QUBIT'}`, !S.token.ca ? '—' : w ? num(own?.amount ?? 0, 0) : '—', S.token.ca ? (own?.value ? usd(own.value) : 'balanceOf') : 'opens at launch', 'balanceOf on the token') +
      kpi('Read at', w ? `#${num(w.block, 0)}` : '—', w ? `${ago(w.at)} ago` : '', 'Robinhood Chain block');
  },
  main: () => {
    if (!wallet.addr) return empty('No wallet yet.', 'Connect a wallet or paste any address on the right. Reading a balance needs no signature.');
    if (wallet.err) return empty('Could not read this wallet.', esc(wallet.err), '<button class="btn sm" type="button" data-act="reload">Try again</button>');
    if (!wallet.data) return '<div class="skeleton tall"></div>';
    const rows = wallet.data.holdings.map((h) => {
      const t = S.tickers.find((x) => x.t === h.t);
      return { ...h, chg: t ? change(t) : null, lc: lastCall(h.t) };
    });
    if (!rows.length) return empty('Nothing quantum in this wallet.', `Checked ${wallet.data.checked} tokens at block #${num(wallet.data.block, 0)}.`, `<a class="btn sm ghost" href="${link('market')}">See the ten tokens</a>`);
    return table('pf', [
      { k: 't', label: 'Token', val: (r) => r.t, html: (r) => `<b class="tk">${esc(r.t)}</b> <span class="nm">${esc(r.name)}</span>` },
      { k: 'a', label: 'Amount', num: true, val: (r) => r.amount, html: (r) => num(r.amount, 4) },
      { k: 'p', label: 'Price', num: true, val: (r) => r.price, html: (r) => (r.price ? (r.price < 1 ? `$${r.price.toPrecision(3)}` : usd(r.price)) : '—') },
      { k: 'v', label: 'Value', num: true, val: (r) => r.value, html: (r) => (r.value ? usd(r.value) : '—') },
      { k: 'c', label: chgSpan(), num: true, val: (r) => r.chg, html: (r) => `<span class="${tone(r.chg)}">${pct(r.chg)}</span>` },
      { k: 'l', label: 'Agent’s last call', html: (r) => (r.lc ? `<a href="${link('calls', { t: r.t })}"><b class="side ${r.lc.side.toLowerCase()}">${r.lc.side}</b></a> ${ago(r.lc.at)} ago · ${mark(r.lc, 'h24')}` : '<span class="dim">none</span>') },
    ], rows, 'v:desc');
  },
  side: () => `${sideHead('Wallet', 'Reading a balance needs no signature. Trades are signed in your wallet, one by one.')}
    ${wallet.addr ? `<p class="addr"><code>${esc(wallet.addr)}</code></p><p class="note">${wallet.connected ? 'Connected through your wallet.' : 'Pasted address.'}</p>
      <div class="row"><button class="btn sm" type="button" data-act="watchHeld">Watch these tokens</button><button class="btn sm ghost" type="button" data-act="forget">Forget</button></div>`
    : `<button class="btn wide" type="button" data-act="connect">Connect wallet</button><p class="or">or paste any address</p>
      <label class="f"><input id="pfA" placeholder="0x…" spellcheck="false" autocomplete="off" /></label><button class="btn sm ghost" type="button" data-act="paste">Read it</button>`}`,
};

// ---------------------------------------------------------------- page: alerts
const canPing = () => 'Notification' in window;
const pingOn = () => cfg.notify && canPing() && Notification.permission === 'granted';
const passes = (c) => (cfg.alertSide === 'all' || c.side === cfg.alertSide) && Math.abs(c.score) >= cfg.alertMin && (!cfg.alertWatch || cfg.watch.includes(c.ticker));
const alerts = {
  kpis: () => {
    const wk = S.calls.filter((c) => S.now - c.at < 7 * 24 * 3600e3);
    return kpi('Calls, 7 days', wk.length, `${wk.filter(passes).length} pass your filter`, 'Server record') +
      kpi('Browser ping', pingOn() ? '<span class="up">On</span>' : 'Off', canPing() ? (Notification.permission === 'denied' ? 'blocked in browser settings' : 'while a Qubitwire tab is open') : 'not supported here', 'Notification API') +
      kpi('Watchlist', cfg.watch.length, cfg.watch.join(', ') || 'set it in Settings', 'This browser') +
      kpi('Feed items', Math.min(50, S.score.calls), 'latest 50 calls in RSS', '/feed.xml');
  },
  main: () => `<div class="alerts">
      <div><h3>Browser ping</h3><p>A notification the moment a call that passes your filter opens.</p>${!canPing() ? '<p class="dim">This browser has no notification support.</p>' : Notification.permission === 'denied' ? '<p class="dim">Blocked for this site. Allow notifications in your browser settings.</p>' : `<div class="row"><button class="btn sm" type="button" data-act="ping">${pingOn() ? 'Turn off' : 'Turn on'}</button>${pingOn() ? '<button class="btn sm ghost" type="button" data-act="testPing">Send a test</button>' : ''}</div>`}</div>
      <div><h3>RSS feed</h3><p>Every call, in any reader or automation.</p><div class="ca mini"><code>${esc(location.origin)}/feed.xml</code><button type="button" class="ca-b" data-copy="${esc(location.origin)}/feed.xml">Copy</button></div></div>
      <div><h3>JSON</h3><p>Headlines, prices, calls, scores and the activity log in one open endpoint.</p><a class="btn sm ghost" href="/api/state" target="_blank" rel="noopener">Open /api/state ↗</a></div>
      ${S.links.telegram ? `<div><h3>Telegram</h3><p>Calls posted with their headlines.</p><a class="btn sm" href="${href(S.links.telegram)}" target="_blank" rel="noopener">Join the channel ↗</a></div>` : ''}
    </div>`,
  side: () => `${sideHead('Alert filter', 'Applies to browser pings in this browser.')}
    <div class="f">Side${seg('aS', cfg.alertSide, [['all', 'Both'], ['BUY', 'BUY'], ['SELL', 'SELL']])}</div>
    <label class="f">Minimum score <output id="aMinV">±${cfg.alertMin}</output><input id="aMin" type="range" min="3" max="8" step="1" value="${cfg.alertMin}" /></label>
    <label class="chk"><input type="checkbox" id="aW" ${cfg.alertWatch ? 'checked' : ''} /> Only tokens on my watchlist</label>
    <button class="btn sm" type="button" data-act="saveAlerts">Save filter</button>`,
  mount() {
    $('#aMin').oninput = (e) => ($('#aMinV').textContent = `±${e.target.value}`);
  },
};

// ---------------------------------------------------------------- page: settings
const settings = {
  kpis: () => kpi('Server', S.health.errors.length ? `<span class="down">${S.health.errors.length} issue${S.health.errors.length > 1 ? 's' : ''}</span>` : '<span class="up">Healthy</span>', S.health.errors.join(', ') || 'all sources answering', '/api/state health') +
    kpi('Data age', `${ago(S.now)}<small> ago</small>`, 'refreshes every 30 seconds', 'Last poll') +
    kpi('Watchlist', cfg.watch.length, 'tokens', 'This browser') +
    kpi('Times shown in', cfg.time === 'utc' ? 'UTC' : 'Local', cfg.time === 'utc' ? 'same for everyone' : Intl.DateTimeFormat().resolvedOptions().timeZone, 'This browser'),
  main: () => `<form class="form" id="setForm">
      <fieldset><legend>Times</legend>${seg('time', cfg.time, [['utc', 'UTC'], ['local', 'My time zone']])}</fieldset>
      <fieldset><legend>Watchlist</legend><div class="checks">${S.tickers.map((t) => `<label class="chk"><input type="checkbox" name="w" value="${t.t}" ${cfg.watch.includes(t.t) ? 'checked' : ''}/> <b>${t.t}</b> ${esc(t.name)}</label>`).join('')}</div></fieldset>
      <fieldset><legend>Open the app on</legend><select name="home">${Object.entries(PAGES).map(([k, p]) => `<option value="${k}" ${cfg.home === k ? 'selected' : ''}>${p.label}</option>`).join('')}</select></fieldset>
      <fieldset><legend>Density</legend><label class="chk"><input type="checkbox" name="compact" ${cfg.compact ? 'checked' : ''}/> Compact rows</label></fieldset>
      <button class="btn" type="submit">Save settings</button>
    </form>`,
  side: () => `${sideHead('Your data', 'Settings, watchlist and a pasted address live in this browser’s storage only. There is no account.')}
    <button class="btn sm ghost" type="button" data-act="reset">Reset everything</button>`,
};

// ---------------------------------------------------------------- page: desk
const STATE_TXT = {
  quiet: 'No fresh single-company signal in the last 6 hours. Nothing to act on.',
  short: 'Signals are adding up but have not reached ±3. No call.',
  stale: 'The total reaches ±3, but no new headline arrived in the last 15 minutes to trigger it. No call.',
  cooldown: 'Would call, but the last call on this ticker is too recent (24h same side, 6h to flip).',
  used: 'Would call, but on the same evidence as the last call. No call.',
  ready: 'Reaches ±3 on fresh news: a call opens at the next minute tick.',
};
const STATE_SHORT = { quiet: 'quiet', short: 'below ±3', stale: 'no trigger', cooldown: 'cooldown', used: 'same news', ready: 'calling' };
const readOf = (t) => explain(t, S.news, S.now, lastCall(t));

function priceChart(t, hours) {
  const h = (t.history ?? []).filter(([at]) => S.now - at <= hours * 3600e3);
  if (h.length < 2) return empty('Not enough prices yet.', 'The chart fills in as prices are read every minute (kept every 5 minutes).');
  const W = 640, H = 230, pad = 8;
  const ys = h.map((p) => p[1]), min = Math.min(...ys), max = Math.max(...ys), span = max - min || max * 0.001 || 1;
  const t0 = h[0][0], t1 = h.at(-1)[0], dt = t1 - t0 || 1;
  const X = (at) => pad + ((at - t0) / dt) * (W - pad * 2), Y = (v) => pad + (1 - (v - min) / span) * (H - pad * 2 - 18);
  const line = h.map(([at, v], i) => `${i ? 'L' : 'M'}${X(at).toFixed(1)} ${Y(v).toFixed(1)}`).join('');
  const area = `${line}L${X(t1).toFixed(1)} ${H - 18}L${X(t0).toFixed(1)} ${H - 18}Z`;
  const marks = S.calls.filter((c) => c.ticker === t.t && c.at >= t0 && c.at <= t1).map((c) => `<g class="mk ${c.side.toLowerCase()}"><line x1="${X(c.at)}" x2="${X(c.at)}" y1="${pad}" y2="${H - 18}"/><circle cx="${X(c.at)}" cy="${Y(c.price)}" r="5"/><title>#${c.id} ${c.side} at ${usd(c.price)}</title></g>`).join('');
  const up = ys.at(-1) >= ys[0];
  return `<figure class="pc ${up ? 'up' : 'down'}"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t.t} price, last ${hours} hours">
    <defs><linearGradient id="pcg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".22"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
    <path class="pc-a" d="${area}"/><path class="pc-l" d="${line}"/>${marks}
    <text x="${W - pad}" y="${Y(max) + 4}" text-anchor="end">${usd(max)}</text><text x="${W - pad}" y="${Y(min) - 4}" text-anchor="end">${usd(min)}</text>
    <text x="${pad}" y="${H - 4}">${tfmt(t0, false)}</text><text x="${W - pad}" y="${H - 4}" text-anchor="end">${tfmt(t1, false)}</text></svg></figure>`;
}

const desk = {
  kpis: () => {
    const t = S.tickers.find((x) => x.t === focusT());
    const r = readOf(t.t);
    const lc = lastCall(t.t);
    return kpi(`${t.t} price`, usd(t.price), `<span class="${tone(change(t))}">${pct(change(t))}</span> over ${chgSpan()}`, 'Robinhood token price API, mid of bid and ask') +
      (S.agent?.engine && S.agent.engine !== 'rules' ? kpi('Agent reads today', S.agent.today.n, `$${S.agent.today.usd.toFixed(2)} model spend · limit ${S.agent.limit}`, `Each read is one ${S.agent.engine} decision, PASS included`) : '') +
      kpi('Keyword tally', `<span class="${r.score > 0 ? 'up' : r.score < 0 ? 'down' : ''}">${r.score > 0 ? '+' : ''}${r.score}</span><small> of ±${LIMITS.threshold}</small>`, STATE_SHORT[r.state], 'Fresh single-company signals, last 6 hours') +
      kpi('Headlines, 24h', t.headlines, esc(t.name), 'Tagged Google News headlines') +
      kpi('Last call', lc ? `<b class="side ${lc.side.toLowerCase()}">${lc.side}</b> <small>${ago(lc.at)} ago</small>` : '—', lc ? `24h ${mark(lc, 'h24')}` : 'none on this ticker yet', 'Server record');
  },
  panes: () => {
    const f = focusT();
    const t = S.tickers.find((x) => x.t === f);
    const r = readOf(f);
    const pos = Math.max(-6, Math.min(6, r.score));
    const decision = `<div class="dec"><p class="dec-s"><b class="st st-${r.state}">${STATE_SHORT[r.state]}</b>${S.market.open ? '' : ' <span class="dim">· market closed, no call can open</span>'}</p>
      <p class="dec-t">${S.agent?.engine && S.agent.engine !== 'rules' ? 'A rough second opinion the agent sees. Its guardrails still hold: fresh news on one company only, 24h before the same side again, 6h before a flip.' : STATE_TXT[r.state]}</p>
      <div class="meter" role="img" aria-label="Tally ${r.score} on a scale from −6 to +6"><i class="th l"></i><i class="th r"></i><b style="left:${((pos + 6) / 12) * 100}%"></b></div>
      <p class="meter-l"><span>SELL −${LIMITS.threshold}</span><span>0</span><span>BUY +${LIMITS.threshold}</span></p>
      ${r.parts.length ? `<ul class="why">${r.parts.map((p) => `<li><i class="chip ${p.weight < 0 ? 'neg' : 'pos'}">${p.weight > 0 ? '+' : ''}${p.weight}</i><div><span>${esc(SIGNALS.find((x) => x.id === p.id).label)} · ${ago(p.news.at)} ago</span><a href="${href(p.news.url)}" target="_blank" rel="noopener nofollow">${esc(p.news.title)}</a></div></li>`).join('')}</ul>` : ''}</div>`;
    const all = S.tickers.map((x) => ({ t: x.t, ...readOf(x.t) }));
    const board = `<table class="t mini"><thead><tr><th>Ticker</th><th class="n">Tally</th><th>State</th></tr></thead><tbody>${all.map((x) => `<tr data-focus="${x.t}" class="${x.t === f ? 'on' : ''}"><td><b class="tk">${x.t}</b></td><td class="n ${x.score > 0 ? 'up' : x.score < 0 ? 'down' : ''}">${x.score > 0 ? '+' : ''}${x.score}</td><td><b class="st st-${x.state}">${STATE_SHORT[x.state]}</b></td></tr>`).join('')}</tbody></table>`;
    const recent = S.events.filter((e) => e.kind === 'call' || e.kind === 'score').slice(0, 6);
    const ai = S.agent?.engine && S.agent.engine !== 'rules';
    const th = (S.thoughts ?? []).find((x) => x.ticker === f);
    const thought = (x, full) => `<li class="th ${x.called ? x.decision.toLowerCase() : 'pass'}"><p><b class="side ${x.called ? x.decision.toLowerCase() : 'pass'}">${x.called ? x.decision : 'PASS'}</b>${x.decision !== 'PASS' ? ` <small>${x.called ? '' : `leaned ${x.decision}${x.why ? ` (${esc(x.why)})` : ''} · `}conviction ${x.conviction}/5</small>` : ''} <b class="tk">${esc(x.ticker)}</b> <time>${ago(x.at)} ago</time></p><p class="th-t">${esc(x.thesis)}</p>${full && x.risks ? `<p class="th-r">Risk: ${esc(x.risks)}</p>` : ''}${full ? `<ul class="th-h">${(x.headlines.length ? x.headlines : x.read.map((title) => ({ title }))).map((h) => `<li>${h.url ? `<a href="${href(h.url)}" target="_blank" rel="noopener nofollow">${esc(h.title)}</a>` : esc(h.title)}</li>`).join('')}</ul>` : ''}</li>`;
    const mind = ai ? `<h3 class="pane-h">${f}: the agent's last read</h3>${th ? `<ol class="thoughts">${thought(th, true)}</ol>` : `<p class="dim">No new ${f} headline since the agent came online. It reads each one within a minute of arrival.</p>`}${(S.thoughts ?? []).length ? `<h3 class="pane-h">Its reasoning, all ten</h3><ol class="thoughts">${S.thoughts.slice(0, 8).map((x) => thought(x, false)).join('')}</ol>` : ''}` : '';
    const tapeAll = (P.tp ?? 'focus') === 'all';
    const news = S.news.filter((n) => tapeAll || n.tickers.includes(f)).slice(0, 40);
    return {
      pChart: priceChart(t, Number(P.rg ?? 24)),
      pLog: `${mind}<h3 class="pane-h">${ai ? `Keyword guardrail on ${f}` : `${f} right now`}</h3>${decision}<h3 class="pane-h">All ten</h3>${board}${recent.length ? `<h3 class="pane-h">Latest decisions</h3><ol class="log">${recent.map((e) => `<li class="k-${e.kind}"><time>${tfmt(e.at, false)}</time><b>${e.kind}</b><span>${esc(e.text)}</span></li>`).join('')}</ol>` : ''}`,
      pTape: news.length ? `<ul class="feed">${news.map(newsRow).join('')}</ul>` : empty(`No ${f} headline in 48 hours.`, 'Switch the tape to all names, or pick another ticker.'),
    };
  },
  side: () => market.side(),
  live: () => market.live(),
  mount: () => market.mount(),
};

const VIEWS = { desk, wire, calls, score, activity, market, token, board, portfolio, alerts, settings };

// ---------------------------------------------------------------- render
let drawn = {};
function paintMain() {
  const v = VIEWS[route];
  const set = (id, html) => {
    const el = $(`#${id}`);
    if (el && drawn[id] !== html) el.innerHTML = drawn[id] = html;
  };
  set('kpis', v.kpis());
  if (v.panes) for (const [id, html] of Object.entries(v.panes())) set(id, html);
  else set('pmain', v.main());
  const eng = $('#eng');
  if (eng) {
    const a = S.agent ?? { engine: 'rules' };
    eng.className = `eng ${a.engine !== 'rules' && a.online ? 'on' : 'off'}`;
    eng.textContent = a.engine === 'rules' ? 'Keyword rules · model offline' : a.online ? `${a.engine} · reading` : `${a.engine} · ${a.error ? 'error, rules stand in' : 'idle'}`;
    eng.title = a.error || '';
  }
  $('#readAt').textContent = S.chain?.block ? `Read at block #${S.chain.block.toLocaleString('en-US')} · ${tfmt(S.now)}` : tfmt(S.now);
}
function paint() {
  paintMain();
  VIEWS[route].live?.();
}
const gut = (dir) => `<div class="gut" role="separator" aria-orientation="${dir === 'h' ? 'vertical' : 'horizontal'}" aria-label="Resize panels" tabindex="0"></div>`;
const split = (dir, key, a, b) => `<div class="split ${dir}" data-key="${key}"><div class="pane">${a}</div>${gut(dir)}<div class="pane">${b}</div></div>`;
function head(p) {
  return `<header class="ph" style="--art:url(${ART[p.art]})"><div><p class="ph-k">${p.n ? `<kbd>${p.n}</kbd>` : ''} ${p.label}</p><h1>${p.title}</h1><p class="ph-l">${p.lede}</p></div><p class="ph-src" id="readAt"></p></header><dl class="kpis" id="kpis"></dl>`;
}
function render(full) {
  if (!S) return;
  watchlist();
  const p = PAGES[route], v = VIEWS[route];
  $('#crumb').textContent = p.label;
  document.title = `${p.label} · Qubitwire Terminal`;
  if (full) {
    drawn = {};
    if (route === 'desk') {
      const f = focusT();
      const chartPane = `<section class="pn"><div class="pn-h"><h2>Desk · ${f} · ${esc(S.tickers.find((x) => x.t === f)?.name ?? '')}</h2><span class="ph-src" id="readAt"></span>${seg('rg', P.rg ?? '24', [['6', '6h'], ['24', '24h']])}</div><p class="desk-l">${p.lede}</p><dl class="kpis" id="kpis"></dl><div id="pChart"></div></section>`;
      const logPane = `<section class="pn"><div class="pn-h"><h2>Agent decisions</h2><span class="eng" id="eng"></span><a class="pn-a" href="${link('activity', { k: 'call' })}">Full log</a></div><div id="pLog"></div></section>`;
      const tapePane = `<section class="pn"><div class="pn-h"><h2>News tape</h2>${seg('tp', P.tp ?? 'focus', [['focus', f], ['all', 'All ten']])}</div><div id="pTape"></div></section>`;
      const sidePane = `<aside class="pn ps">${v.side()}</aside>`;
      $('#view').innerHTML = split('h', 'desk', split('v', 'desk-l', chartPane, logPane), split('v', 'desk-r', tapePane, sidePane));
    } else {
      $('#view').innerHTML = split('h', 'page', `<section class="pn">${head(p)}${v.bar ? v.bar() : ''}<div id="pmain"></div></section>`, `<aside class="pn ps">${v.side()}</aside>`);
    }
    restoreSplits();
    v.mount?.();
  }
  paint();
}

// resizable splits: drag, arrow keys, double-click to reset; sizes kept per layout
function restoreSplits() {
  for (const sp of $$('.split')) {
    const v = localStorage.getItem(`qw-split-${sp.dataset.key}`);
    if (v) sp.style.setProperty('--s', v);
  }
}
function setSplit(sp, pct) {
  const v = `${Math.max(22, Math.min(78, pct)).toFixed(1)}%`;
  sp.style.setProperty('--s', v);
  localStorage.setItem(`qw-split-${sp.dataset.key}`, v);
}
addEventListener('pointerdown', (e) => {
  const g = e.target.closest('.gut');
  if (!g) return;
  const sp = g.parentElement, h = sp.classList.contains('h');
  const box = sp.getBoundingClientRect();
  g.setPointerCapture(e.pointerId);
  document.body.classList.add('dragging');
  const move = (ev) => setSplit(sp, h ? ((ev.clientX - box.left) / box.width) * 100 : ((ev.clientY - box.top) / box.height) * 100);
  const up = () => {
    g.removeEventListener('pointermove', move);
    document.body.classList.remove('dragging');
  };
  g.addEventListener('pointermove', move);
  g.addEventListener('pointerup', up, { once: true });
});
addEventListener('dblclick', (e) => {
  const g = e.target.closest('.gut');
  if (!g) return;
  g.parentElement.style.removeProperty('--s');
  localStorage.removeItem(`qw-split-${g.parentElement.dataset.key}`);
});
addEventListener('keydown', (e) => {
  const g = e.target.closest?.('.gut');
  if (!g || !/Arrow/.test(e.key)) return;
  const sp = g.parentElement;
  const cur = parseFloat(getComputedStyle(sp).getPropertyValue('--s')) || (sp.classList.contains('h') ? 64 : 58);
  setSplit(sp, cur + (/Right|Down/.test(e.key) ? 4 : -4));
  e.preventDefault();
});

// footer status bar, tape, launch pill, banner
function chromeLive() {
  const c = S.chain ?? {};
  const age = c.at ? Math.round((Date.now() - c.at) / 1e3) : null;
  const rpcOk = c.block && age < 60 && !S.health.errors.includes('rpc');
  const cell = (k, v, ok = true, t = '') => `<span class="${ok ? '' : 'bad'}" ${t ? `title="${esc(t)}"` : ''}><i>${k}</i>${v}</span>`;
  $('#fbLive').innerHTML = [
    cell('', `<i class="led ${rpcOk ? '' : 'bad'}"></i>Robinhood Chain ${c.id || '—'}`, rpcOk, 'Chain id read from the RPC'),
    cell('Block', c.block ? `#${c.block.toLocaleString('en-US')}` : '—', true, 'Latest block, read every 15 seconds'),
    cell('RPC', c.ms ? `${c.ms}ms` : '—', rpcOk, 'robinhood-rpc.publicnode.com round trip'),
    cell('Prices', S.health.pricesAt ? `${ago(S.health.pricesAt)} ago` : '—', !S.health.errors.includes('prices'), 'Robinhood token price API, every minute'),
    cell('News', S.health.newsAt ? `${ago(S.health.newsAt)} ago` : '—', !S.health.errors.includes('feed'), 'Google News RSS, every 5 minutes'),
    cell('Session', S.market.open ? 'open 24/5' : 'closed', true, 'Sunday 20:00 to Friday 20:00 New York'),
    cell('WireLog', S.log.address ? `<a href="${EXPLORER}/address/${esc(S.log.address)}" target="_blank" rel="noopener">${short(S.log.address)}</a>` : 'not live yet', true, 'On-chain record of calls'),
  ].join('');
  const op = $('#opens');
  op.hidden = !!S.token.ca || !S.token.launchAt;
  if (!op.hidden) op.textContent = `$${S.token.symbol || 'QUBIT'} opens ${new Date(S.token.launchAt).toISOString().slice(11, 16)} UTC`;
  // build the tape once and update numbers in place, so the scroll never jumps back to the start
  const tape = $('#strip');
  const sig = S.tickers.map((t) => t.t).join();
  if (tape.dataset.sig !== sig) {
    tape.innerHTML = `<div class="strip-in">${[...S.tickers, ...S.tickers].map((t, i) => `<button type="button" data-focus="${t.t}" ${i >= S.tickers.length ? 'aria-hidden="true" tabindex="-1"' : ''}><b>${t.t}</b><span></span><em></em></button>`).join('')}</div>`;
    tape.dataset.sig = sig;
  }
  for (const btn of $$('button', tape)) {
    const t = S.tickers.find((x) => x.t === btn.dataset.focus);
    btn.children[1].textContent = usd(t.price);
    btn.children[2].textContent = pct(change(t));
    btn.children[2].className = tone(change(t));
  }
  const stale = S.health.newsAt && (Date.now() - S.health.newsAt > 20 * 60e3 || Date.now() - S.health.pricesAt > 10 * 60e3);
  const b = $('#banner');
  b.hidden = !lastErr && !stale && S.market.open;
  b.className = `banner ${lastErr || stale ? 'bad' : ''}`;
  b.textContent = lastErr ? 'Cannot reach the server. Showing the last data received; retrying every 30 seconds.' : stale ? 'A data source is delayed. Showing the last data received.' : 'Market closed: stock token prices are paused and no new call opens until Sunday 20:00 New York time.';
}

// ---------------------------------------------------------------- events
addEventListener('click', async (e) => {
  const s = e.target.closest('[data-set]');
  if (s) {
    const { set: k, v } = s.dataset;
    for (const b of $$(`[data-set="${k}"]`)) b.setAttribute('aria-pressed', b === s);
    if (k === 'time') return (cfg.time = v);
    if (k === 'aS') return (cfg.alertSide = v);
    setParam(k, v);
    if ((k === 'pay' || k === 'ts') && $('#tpAmt')) {
      setParam('amt', '');
      $('#tpAmt').value = tradeArgs().amt;
    }
    return paint();
  }
  const so = e.target.closest('[data-sort]');
  if (so) {
    const id = so.dataset.sort, k = so.dataset.k;
    const [ck, cd] = (P[`${id}s`] ?? '').split(':');
    setParam(`${id}s`, `${k}:${ck === k && cd === 'desc' ? 'asc' : 'desc'}`);
    return paint();
  }
  const st = e.target.closest('[data-star]');
  if (st) {
    const t = st.dataset.star;
    cfg.watch = cfg.watch.includes(t) ? cfg.watch.filter((x) => x !== t) : [...cfg.watch, t];
    saveCfg();
    toast(cfg.watch.includes(t) ? `${t} added to the watchlist` : `${t} removed from the watchlist`);
    return watchlist();
  }
  const fo = e.target.closest('[data-focus]');
  if (fo && !e.target.closest('a')) return setFocus(fo.dataset.focus);
  const pick = e.target.closest('[data-pick]');
  if (pick && !e.target.closest('a')) {
    setParam('t', pick.dataset.pick);
    const sel = $('#pside [data-input="t"]');
    if (sel) sel.value = pick.dataset.pick;
    return paint();
  }
  if (e.target.closest('[data-palette]')) return openPal();
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (!a) return;
  if (a === 'connect') return connect();
  if (a === 'tradeConnect') return trade('connect');
  if (a === 'approve') return trade('approve');
  if (a === 'swap') return trade('swap');
  if (a === 'requote') return fetchQuote(true);
  if (a === 'reload') return loadWallet();
  if (a === 'forget') return setWallet('');
  if (a === 'paste') {
    const v = $('#pfA').value.trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(v)) return toast('That is not an address', 'bad');
    return setWallet(v);
  }
  if (a === 'watchHeld') {
    const held = (wallet.data?.holdings ?? []).map((h) => h.t).filter((t) => S.tickers.some((x) => x.t === t));
    if (!held.length) return toast('No quantum tokens to watch in this wallet');
    cfg.watch = [...new Set([...cfg.watch, ...held])];
    saveCfg();
    return toast(`Watching ${held.join(', ')}`);
  }
  if (a === 'ping') {
    if (pingOn()) cfg.notify = false;
    else cfg.notify = (await Notification.requestPermission()) === 'granted';
    saveCfg();
    toast(cfg.notify ? 'Browser pings on' : 'Browser pings off');
    return render(true);
  }
  if (a === 'testPing') return new Notification('Qubitwire test ping', { body: 'This is how a new call will look.', icon: '/mark.svg' });
  if (a === 'saveAlerts') {
    cfg.alertMin = Number($('#aMin').value);
    cfg.alertWatch = $('#aW').checked;
    saveCfg();
    toast('Alert filter saved');
    return paint();
  }
  if (a === 'reset') {
    localStorage.removeItem(SET_KEY);
    localStorage.removeItem('qw-addr');
    cfg = { ...DEFAULTS };
    setWallet('');
    document.body.classList.remove('compact');
    toast('Everything reset');
    return render(true);
  }
});
addEventListener('change', (e) => {
  const id = e.target.dataset?.tsort;
  if (!id) return;
  setParam(`${id}s`, e.target.value);
  paint();
});
addEventListener('input', (e) => {
  const k = e.target.dataset?.input;
  if (!k) return;
  if (k === 't' && e.target.closest('.ps') && (route === 'desk' || route === 'market')) return setFocus(e.target.value);
  setParam(k, e.target.value);
  paint();
});
addEventListener('submit', (e) => {
  if (e.target.id !== 'setForm') return;
  e.preventDefault();
  const f = new FormData(e.target);
  cfg.watch = f.getAll('w');
  cfg.home = f.get('home');
  cfg.compact = f.get('compact') === 'on';
  saveCfg();
  document.body.classList.toggle('compact', cfg.compact);
  toast('Settings saved');
  render(true);
});
addEventListener('hashchange', () => {
  parseHash();
  render(true);
  $('#view').focus({ preventScroll: true });
  scrollTo(0, 0);
  if (route === 'token') loadHolders();
  if (route === 'portfolio' && wallet.addr && !wallet.data) loadWallet();
});
$('#connect').onclick = connect;

// watchlist: full list or icon rail
function setMini(on) {
  cfg.mini = on;
  saveCfg();
  document.body.classList.toggle('wl-mini', on);
  $('#wlToggle').setAttribute('aria-expanded', String(!on));
  $('#wlToggle').textContent = on ? '›' : '‹';
  $('#wlToggle').setAttribute('aria-label', on ? 'Expand watchlist' : 'Collapse watchlist');
}
$('#wlToggle').onclick = () => setMini(!cfg.mini);
setMini(cfg.mini);

// ---------------------------------------------------------------- command palette
let palItems = [], palI = 0;
function palSearch(q) {
  q = q.trim().toLowerCase();
  const out = [];
  for (const t of S?.tickers ?? []) if (q && (t.t.toLowerCase().includes(q) || t.name.toLowerCase().includes(q))) out.push({ g: 'Focus', l: `${t.t} · ${t.name}`, s: usd(t.price), focus: t.t });
  for (const [k, p] of Object.entries(PAGES)) if (!q || p.label.toLowerCase().includes(q) || p.note.toLowerCase().includes(q)) out.push({ g: 'View', l: p.label, s: p.n ? `key ${p.n}` : p.note, go: link(k) });
  if (!q || 'docs proof rules'.includes(q)) out.push({ g: 'Docs', l: 'Docs & proof', s: 'rules, record, checks', url: '/docs/' });
  for (const c of S?.calls ?? []) if (q && (`#${c.id}` === q || `${c.side} ${c.ticker}`.toLowerCase().includes(q))) out.push({ g: 'Call', l: `#${c.id} ${c.side} ${c.ticker}`, s: tfmt(c.at), go: link('calls', { id: c.id, t: c.ticker }) });
  if (q.length > 2) for (const n of (S?.news ?? []).filter((n) => n.title.toLowerCase().includes(q)).slice(0, 6)) out.push({ g: 'Headline', l: n.title, s: n.source, go: link('wire', { q }) });
  if (/^0x[0-9a-f]{40}$/.test(q)) out.unshift({ g: 'Wallet', l: short(q), s: 'Open in Portfolio', addr: q });
  palItems = out.slice(0, 16);
  palI = 0;
  drawPal();
}
function drawPal() {
  $('#palList').innerHTML = palItems.length ? palItems.map((x, i) => `<li role="option" aria-selected="${i === palI}" data-i="${i}"><em>${x.g}</em><b>${esc(x.l)}</b><span>${esc(x.s ?? '')}</span></li>`).join('') : '<li class="dim">No match</li>';
}
function palGo(i) {
  const x = palItems[i];
  if (!x) return;
  $('#pal').close();
  if (x.addr) return setWallet(x.addr), (location.hash = link('portfolio'));
  if (x.url) return (location.href = x.url);
  if (x.focus) return route === 'desk' || TICKER_VIEWS.includes(route) ? setFocus(x.focus) : (cfg.focus = x.focus, saveCfg(), (location.hash = link('desk')));
  location.hash = x.go;
}
function openPal() {
  $('#palQ').value = '';
  palSearch('');
  $('#pal').showModal();
  $('#palQ').focus();
}
$('#palQ').oninput = (e) => palSearch(e.target.value);
$('#palQ').onkeydown = (e) => {
  if (e.key === 'ArrowDown') (palI = Math.min(palItems.length - 1, palI + 1)), drawPal(), e.preventDefault();
  if (e.key === 'ArrowUp') (palI = Math.max(0, palI - 1)), drawPal(), e.preventDefault();
  // stop the same Enter from pressing the command button that regains focus when the dialog closes
  if (e.key === 'Enter') e.preventDefault(), palGo(palI);
};
$('#palList').onclick = (e) => palGo(Number(e.target.closest('[data-i]')?.dataset.i));
$('#pal').onclick = (e) => e.target === $('#pal') && $('#pal').close();
addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openPal();
  } else if (!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !e.metaKey && !e.ctrlKey && !e.altKey && !$('#pal').open) {
    if (e.key === '/') (e.preventDefault(), openPal());
    else if (e.key === '[') setMini(!cfg.mini);
    else {
      const k = Object.entries(PAGES).find(([, p]) => p.n && p.n === e.key)?.[0];
      if (k) location.hash = link(k);
    }
  }
});

// ---------------------------------------------------------------- tick + poll
setInterval(() => {
  const c = $('#clock');
  if (c) c.textContent = `${new Date().toISOString().slice(11, 19)} UTC`;
  for (const id of ['cd', 'cd2']) if ($(`#${id}`)) $(`#${id}`).textContent = countdown();
}, 1000);
addEventListener('click', (e) => {
  if (e.target.id !== 'pause') return;
  paused = paused ? null : [...S.events];
  e.target.textContent = paused ? 'Resume' : 'Pause';
  paint();
});

let seen = 0;
parseHash();
connectBtn();
watch((s, err) => {
  lastErr = err;
  if (!s) {
    $('#view').innerHTML = empty('Cannot load the wire.', 'The server did not answer. This page retries every 30 seconds.');
    return;
  }
  const first = !S;
  const newest = s.calls[0];
  if (newest && seen && newest.id > seen) {
    toast(`New call: ${newest.side} ${newest.ticker} at ${usd(newest.price)}`, 'hot');
    if (pingOn() && passes(newest)) new Notification(`${newest.side} ${newest.ticker} at ${usd(newest.price)}`, { body: newest.evidence[0].title, icon: '/mark.svg' });
  }
  seen = newest?.id ?? -1;
  S = s;
  chromeLive();
  render(first);
  if (first && route === 'token') loadHolders();
  if (first && wallet.addr) loadWallet();
});
setInterval(() => route === 'token' && loadHolders(), 60e3);
setInterval(() => route === 'portfolio' && wallet.addr && loadWallet(), 60e3);
