import { $, $$, esc, utc, watch } from './common.js';
import { keccak256, toHex } from 'viem';
import { preimage } from '../server/record.mjs';

const SCAN = 'https://robinhoodchain.blockscout.com';
let calls = [];
let drawn = '';

fetch('/api/rules')
  .then((r) => r.json())
  .then(({ limits: l, signals, noise, negation, flatPct, queries }) => {
    $('#queries').textContent = queries.join(' · ');
    $('#limitText').textContent = `Guardrails: only headlines from the last ${l.freshHours} hours count. The same side is not repeated on a ticker for ${l.cooldownHours} hours, and the opposite side needs ${l.flipHours} hours. When the model is offline, the keyword weights stand in: +${l.threshold} or more opens a BUY, −${l.threshold} or less a SELL.`;
    for (const el of $$('[data-l]')) el.textContent = l[el.dataset.l];
    $('#negation').textContent = negation;
    $('#flat').textContent = flatPct;
    $('#signals').innerHTML = `<thead><tr><th>Signal</th><th>Weight</th><th>Pattern</th></tr></thead><tbody>${signals.map((s) => `<tr><td>${esc(s.label)}</td><td>${s.weight > 0 ? '+' : ''}${s.weight}</td><td><code>${esc(s.pattern)}</code></td></tr>`).join('')}</tbody>`;
    $('#noise').innerHTML = `<thead><tr><th>Why</th><th>Pattern</th></tr></thead><tbody>${noise.map((n) => `<tr><td>${esc(n.why)}</td><td><code>${esc(n.pattern)}</code></td></tr>`).join('')}</tbody>`;
  })
  .catch(() => ($('#limitText').textContent = 'The rulebook could not be loaded. Reload to try again.'));

watch((s) => {
  if (!s) return;
  calls = s.calls;
  $('#contracts').innerHTML = `<thead><tr><th>Ticker</th><th>Company</th><th>Token contract</th></tr></thead><tbody>${s.tickers.map((t) => `<tr><td><b>${t.t}</b></td><td>${esc(t.name)}</td><td><a href="${SCAN}/token/${t.address}" target="_blank" rel="noopener"><code>${t.address}</code></a></td></tr>`).join('')}</tbody>`;
  $('#logText').innerHTML = s.log.address
    ? `Calls are written to <a href="${SCAN}/address/${esc(s.log.address)}" target="_blank" rel="noopener"><code>${esc(s.log.address)}</code></a> on Robinhood Chain. The contract only appends: one fixed writer, no edit, no delete, no funds.`
    : 'The on-chain log is not live yet. Calls are kept by the server and each already has its hash; calls made after the log goes live are written to it.';
  const html = calls.length
    ? `<thead><tr><th>Call</th><th>Time</th><th>Hash</th><th>Record</th><th></th></tr></thead><tbody>${calls.slice(0, 50).map((c, i) => `<tr><td>${c.side} ${esc(c.ticker)}</td><td>${utc(c.at)}</td><td><code>${esc(c.hash.slice(0, 18))}…</code></td><td>${c.tx ? `<a href="${SCAN}/tx/${esc(c.tx)}" target="_blank" rel="noopener">transaction</a>` : 'server record'}</td><td><button type="button" class="btn sm ghost" data-check="${i}">Check</button></td></tr>`).join('')}</tbody>`
    : '<tbody><tr><td>No call has been made yet. The first one appears here with its hash.</td></tr></tbody>';
  if (html !== drawn) $('#proofs').innerHTML = drawn = html;
});

addEventListener('click', (e) => {
  const b = e.target.closest('[data-check]');
  if (!b) return;
  const c = calls[Number(b.dataset.check)];
  b.textContent = keccak256(toHex(preimage(c))) === c.hash ? 'Match ✓' : 'MISMATCH';
});
