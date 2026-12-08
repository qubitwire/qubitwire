import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './style.css';

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];

// Headlines come from outside sources: everything interpolated into HTML goes through this.
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const href = (u) => (/^https:\/\//.test(u) ? esc(u) : '#');

export const usd = (v) => (v > 0 ? '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—');
export const pct = (v) => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`);
export let FLAT = 0.25;
export const tone = (v) => (v === null || v === undefined ? 'flat' : v >= FLAT ? 'up' : v <= -FLAT ? 'down' : 'flat');
export const utc = (t) => new Date(t).toISOString().slice(5, 16).replace('T', ' ') + ' UTC';
export const mins = (ms) => {
  const m = Math.max(0, Math.round(ms / 60e3));
  return m < 60 ? `${m}m` : m < 48 * 60 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
};
export const ago = (t) => mins(Date.now() - t);

export function spark(history, w = 96, h = 28) {
  if (!history || history.length < 2) return `<svg class="spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="M0 ${h / 2}H${w}" stroke-dasharray="2 4"/></svg>`;
  const ys = history.map((p) => p[1]);
  const min = Math.min(...ys), max = Math.max(...ys), span = max - min || 1;
  const t0 = history[0][0], dt = history.at(-1)[0] - t0 || 1;
  const d = history.map(([t, y], i) => `${i ? 'L' : 'M'}${(((t - t0) / dt) * w).toFixed(1)} ${(h - 3 - ((y - min) / span) * (h - 6)).toFixed(1)}`).join('');
  return `<svg class="spark ${tone((ys.at(-1) / ys[0] - 1) * 100)}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${d}"/></svg>`;
}
export const change = (t) => (t.history?.length > 1 ? (t.history.at(-1)[1] / t.history[0][1] - 1) * 100 : null);

/** Poll the server. `render(state, error)` gets the last good state even while failing. */
export function watch(render, every = 30e3) {
  let last = null;
  const run = async () => {
    try {
      const r = await fetch('/api/state', { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      last = await r.json();
      FLAT = last.flatPct ?? FLAT;
      chrome(last);
      render(last, null);
    } catch (e) {
      render(last, e);
    }
    setTimeout(run, every);
  };
  run();
}

export const buyUrl = (ca) => `https://www.ponsfamily.com/launchpad/${ca}`;

/** Header and token bar shared by all pages. The symbol ($QUBIT) comes from the server and is public before launch (user, 8 Dec 2026). */
function chrome(s) {
  const { ca, symbol, launchAt } = s.token;
  // once the time has passed without a CA, fall back so a stale schedule is never shown
  const when = launchAt > s.now ? `Opens ${new Date(launchAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC` : 'Opens at launch';
  for (const el of $$('[data-buy]')) {
    el.hidden = !ca;
    if (!ca) continue;
    el.href = buyUrl(ca);
    el.textContent = `Buy $${symbol}`;
  }
  for (const el of $$('[data-ca]')) {
    const html = ca
      ? `<span class="ca-k">CA</span><code class="ca-v">${esc(ca)}</code><button type="button" class="ca-b" data-copy="${esc(ca)}">Copy</button><a class="ca-buy" href="${href(buyUrl(ca))}" target="_blank" rel="noopener">Buy $${esc(symbol)}</a>`
      : `<span class="ca-k">${symbol ? `$${esc(symbol)}` : 'Token'}</span><span class="ca-v">${when} on Pons</span>`;
    if (el.dataset.ca !== (ca || when)) {
      el.innerHTML = html;
      el.dataset.ca = ca || when;
    }
  }
  for (const [k, url] of Object.entries(s.links)) {
    for (const el of $$(`[data-link="${k}"]`)) {
      el.hidden = !url;
      if (url) el.href = url;
    }
  }
  for (const el of $$('[data-market]')) {
    el.textContent = s.market.open ? 'Market open · 24/5' : 'Market closed · no new calls';
    el.classList.toggle('closed', !s.market.open);
  }
}

addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy]');
  if (!b) return;
  try {
    await navigator.clipboard.writeText(b.dataset.copy);
    b.textContent = 'Copied';
  } catch {
    b.textContent = 'Select it';
  }
  setTimeout(() => (b.textContent = 'Copy'), 1500);
});

const SIGNAL_NAMES = { contract: 'contract', milestone: 'milestone', partner: 'partner', results: 'results', launch: 'launch', upgrade: 'upgrade', dilution: 'offering', attack: 'probe', miss: 'miss', downgrade: 'downgrade' };
export function newsRow(n) {
  const tags = n.tickers.map((t) => `<b class="tk">${esc(t)}</b>`).join('') || '<b class="tk dim">sector</b>';
  const read = n.noise ? `<i class="chip">no weight · ${esc(n.noise)}</i>` : n.signals.map((id) => `<i class="chip hot ${['dilution', 'attack', 'miss', 'downgrade'].includes(id) ? 'neg' : 'pos'}">${esc(SIGNAL_NAMES[id] ?? id)}</i>`).join('');
  return `<li class="news"><time datetime="${new Date(n.at).toISOString()}" title="${utc(n.at)}">${ago(n.at)}</time><div><a href="${href(n.url)}" target="_blank" rel="noopener nofollow">${esc(n.title)}</a><p>${tags}<span>${esc(n.source)}</span>${read}</p></div></li>`;
}

export function mark(c, k) {
  const h = c[k], v = c[k === 'h1' ? 'm1' : 'm24'];
  if (h?.closed) return '<b class="dim" title="The horizon fell while the market was closed">closed</b>';
  if (h?.missed) return '<b class="dim" title="No fresh price arrived in time">missed</b>';
  if (!h) return '<b class="dim">pending</b>';
  return `<b class="${tone(v)}">${pct(v)}</b>`;
}

export function callCard(c) {
  const side = c.side === 'BUY' ? 'buy' : 'sell';
  return `<article class="call ${side}">
    <header><span class="side">${c.side}</span><h3>${esc(c.ticker)}</h3><span class="at">${usd(c.price)}<small>${utc(c.at)}</small></span></header>
    ${c.thesis ? `<p class="thesis">${esc(c.thesis)}<small>Conviction ${Math.abs(c.score)}/5 · ${esc(c.engine ?? '')}${c.risks ? ` · Risk: ${esc(c.risks)}` : ''}</small></p>` : ''}
    <ul>${c.evidence.map((e) => `<li><b>${c.v === 2 ? '·' : `${e.weight > 0 ? '+' : ''}${e.weight}`}</b><div><span>${esc(e.label)} · ${mins(c.at - e.at)} old at the call</span><a href="${href(e.url)}" target="_blank" rel="noopener nofollow">${esc(e.title)}</a></div></li>`).join('')}</ul>
    <footer><span>+1h ${mark(c, 'h1')}</span><span>+24h ${mark(c, 'h24')}</span>${c.tx ? `<a href="https://robinhoodchain.blockscout.com/tx/${esc(c.tx)}" target="_blank" rel="noopener">on-chain ↗</a>` : `<span class="dim" title="keccak256 of the call">#${esc(c.hash.slice(2, 10))}</span>`}</footer>
  </article>`;
}

export const NO_CALL = `<div class="empty"><strong>No call yet.</strong><p>A call opens only when the agent judges fresh news on one company material enough to move the stock. Most hours, nothing is.</p></div>`;

export function stats(s) {
  const cell = (label, v) => `<div><dt>${label}</dt><dd>${v.right + v.wrong ? `${v.right}<small>/${v.right + v.wrong}</small>` : '—'}</dd><dd class="sub">${v.right + v.wrong ? `avg ${pct(v.avg)} on decided calls` : 'no decided result yet'}${v.flat ? ` · ${v.flat} flat` : ''}${v.closed ? ` · ${v.closed} closed` : ''}${v.missed ? ` · ${v.missed} missed` : ''}</dd></div>`;
  return `<div><dt>Calls on record</dt><dd>${s.score.calls}</dd><dd class="sub">${s.log.address ? 'each one written on-chain' : 'kept by the server until the log contract is live'}</dd></div>${cell('Right at +1h', s.score.h1)}${cell('Right at +24h', s.score.h24)}`;
}
