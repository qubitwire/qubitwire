// Qubitwire server: collects headlines and official prices, runs the rules, keeps the record,
// serves the API and the built site. State is one JSON file.
import http from 'node:http';
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync, createReadStream, statSync, copyFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join, extname, normalize } from 'node:path';
import { createPublicClient, createWalletClient, http as viemHttp, keccak256, toHex, stringToHex, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { TICKERS, SIGNALS, NOISE, NEGATION, LIMITS, read, decide, tally, sameStory } from './rules.mjs';
import { makeAgent, MODEL } from './agent.mjs';
import { preimage, FLAT_PCT, signedMove } from './record.mjs';

const exec = promisify(execFile);
const E = process.env;
const PORT = Number(E.PORT ?? 4298);
const SITE = E.SITE_URL ?? 'https://qubitwire.xyz';
const ROOT = join(import.meta.dirname, '..', 'dist');
const DATA = E.DATA_DIR ?? join(import.meta.dirname, 'data');
const FILE = join(DATA, 'state.json');
const RPC = E.RPC_URL ?? 'https://robinhood-rpc.publicnode.com';
const LOG_ADDRESS = E.LOG_ADDRESS || '';
const H = 3600e3;
const live = { prices: {}, newsAt: 0, pricesAt: 0, errors: {}, chain: { id: 0, block: 0, at: 0, ms: 0 }, token: null };

mkdirSync(DATA, { recursive: true });
function load() {
  const empty = { news: [], calls: [], history: {}, events: [], holders: null };
  if (!existsSync(FILE)) return empty;
  try {
    return { ...empty, ...JSON.parse(readFileSync(FILE, 'utf8')) };
  } catch (e) {
    // keep the broken file for inspection and start clean rather than crash-looping
    copyFileSync(FILE, `${FILE}.broken-${Date.now()}`);
    console.error('state unreadable, kept a copy:', e.message);
    return empty;
  }
}
const db = load();
// re-read stored headlines so a rule change applies to them too (calls already made never change)
for (const n of db.news) Object.assign(n, read(n.title));
// what the agent did, newest last; the app's activity log reads this
function event(kind, text, ref) {
  db.events.push({ at: Date.now(), kind, text, ...(ref ? { ref } : {}) });
  if (db.events.length > 800) db.events.splice(0, db.events.length - 800);
}
function save() {
  writeFileSync(FILE + '.tmp', JSON.stringify(db));
  renameSync(FILE + '.tmp', FILE);
}

// ---------- market hours ----------
// Robinhood stock tokens follow the 24/5 session: Sunday 20:00 to Friday 20:00, New York time.
const nyParts = (t) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(t).map((p) => [p.type, p.value]));
export function marketOpen(t) {
  const { weekday, hour } = nyParts(t);
  const h = Number(hour);
  if (weekday === 'Sat') return false;
  if (weekday === 'Sun') return h >= 20;
  if (weekday === 'Fri') return h < 20;
  return true;
}

// ---------- prices (official Robinhood stock token API) ----------
const PRICE_URL = 'https://api.robinhood.com/rhj/prices';
const MAX_SPREAD = 0.03;
async function fetchPrices() {
  let body;
  if (E.PRICES_SSH) {
    // local development only: the endpoint is unreachable from some networks
    body = (await exec('ssh', [E.PRICES_SSH, `curl -s -m 20 ${PRICE_URL}`], { maxBuffer: 8e6 })).stdout;
  } else {
    const r = await fetch(PRICE_URL, { signal: AbortSignal.timeout(20e3) });
    if (!r.ok) throw new Error(`prices ${r.status}`);
    body = await r.text();
  }
  const now = Date.now();
  let got = 0;
  for (const q of JSON.parse(body).quotes ?? []) {
    const x = TICKERS.find((k) => k.t === q.tokenSymbol);
    // match on the canonical contract too, a symbol alone is not identity
    if (!x || !q.deployments?.some((d) => d.contractAddress?.toLowerCase() === x.address.toLowerCase())) continue;
    const bid = Number(q.tokenBid), ask = Number(q.tokenAsk);
    // a missing side or a wide spread is not a price
    if (!(bid > 0 && ask >= bid && (ask - bid) / ask <= MAX_SPREAD)) continue;
    const price = (bid + ask) / 2;
    const prev = live.prices[x.t];
    live.prices[x.t] = { price, spread: (ask - bid) / price, at: now, moved: prev && prev.price !== price ? now : prev?.moved ?? now, halted: !!q.isTradingHalt };
    const h = (db.history[x.t] ??= []);
    if (!h.length || now - h.at(-1)[0] >= 5 * 60e3) h.push([now, +price.toFixed(4)]);
    while (h.length && now - h[0][0] > 72 * H) h.shift();
    got++;
  }
  if (!got) throw new Error('no usable quotes');
  live.pricesAt = now;
}

// ---------- headlines (Google News RSS) ----------
const QUERIES = ['IonQ', 'Rigetti', '"D-Wave"', '"Quantum Computing Inc" OR QUBT', 'Infleqtion', 'Xanadu quantum', 'IBM quantum', 'Google quantum', 'Microsoft quantum', 'Nvidia quantum', '"quantum computing"'];
const codepoint = (n) => (n > 31 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : '');
const unescape = (s) =>
  s.replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, n) => codepoint(parseInt(n, 16)))
    .replace(/&#(\d{1,7});/g, (_, n) => codepoint(+n))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ');
const tag = (xml, name) => unescape(xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1] ?? '').trim();
const key = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

async function fetchNews() {
  const now = Date.now();
  const have = new Set(db.news.map((n) => key(n.title)));
  let ok = 0, items = 0;
  const fresh = [];
  for (const q of QUERIES) {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:1d')}&hl=en-US&gl=US&ceid=US:en`;
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(20e3) });
      if (!r.ok) throw new Error(`news ${r.status}`);
      const xml = await r.text();
      if (!xml.includes('<rss')) throw new Error('news: not a feed');
      for (const [, it] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
        items++;
        const source = tag(it, 'source');
        let title = tag(it, 'title');
        if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -source.length - 3);
        const at = Date.parse(tag(it, 'pubDate'));
        const link = tag(it, 'link');
        if (!title || !at || now - at > 48 * H || !link.startsWith('https://') || have.has(key(title))) continue;
        const info = read(title);
        if (!info.tickers.length && !info.quantum) continue;
        have.add(key(title));
        db.news.push({ title, source, url: link, at, seen: now, ...info });
        fresh.push({ title, info });
      }
      ok++;
    } catch (e) {
      live.errors.news = e.message;
    }
  }
  db.news = db.news.filter((n) => now - n.at < 48 * H).sort((a, b) => b.at - a.at).slice(0, 600);
  if (ok && items) live.newsAt = now;
  for (const f of fresh.reverse()) {
    const w = f.info.signals.reduce((a, id) => a + SIGNALS.find((x) => x.id === id).weight, 0);
    event('news', `${f.info.tickers.join(', ') || 'Sector'}: ${f.title}`, f.info.noise ? 'noise' : w ? `${w > 0 ? '+' : ''}${w}` : '0');
  }
  event('poll', `Checked ${ok} of ${QUERIES.length} news queries: ${fresh.length} new headline${fresh.length === 1 ? '' : 's'}`);
  if (!items) live.errors.news = 'every news query came back empty';
  else if (ok === QUERIES.length) delete live.errors.news;
}

// ---------- the record on chain (optional until the log contract is deployed) ----------
const ABI = parseAbi(['function record(bytes8 ticker, bool buy, uint64 priceE8, bytes32 evidence) returns (uint256)', 'function count() view returns (uint256)']);
const chain = { id: 4663, name: 'Robinhood Chain', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } };
function loadAccount() {
  // systemd LoadCredential= puts the key here; AGENT_KEY_FILE is for local runs
  const file = E.CREDENTIALS_DIRECTORY ? join(E.CREDENTIALS_DIRECTORY, 'agent-key') : E.AGENT_KEY_FILE;
  if (!LOG_ADDRESS || !file || !existsSync(file)) return null;
  try {
    const k = readFileSync(file, 'utf8').trim();
    return privateKeyToAccount(k.startsWith('0x') ? k : `0x${k}`);
  } catch (e) {
    live.errors.chain = `agent key unreadable: ${e.message}`;
    return null;
  }
}
const account = loadAccount();
const wallet = account && createWalletClient({ account, chain, transport: viemHttp(RPC) });
const pub = createPublicClient({ chain, transport: viemHttp(RPC) });
// Calls made before the log went live are never written later: a late timestamp proves nothing.
if (wallet && !db.logSince) db.logSince = Date.now();

async function writeOnChain() {
  if (!wallet) return;
  for (const c of db.calls.filter((c) => !c.tx && c.at >= db.logSince)) {
    try {
      if (!c.txPending) {
        c.txPending = await wallet.writeContract({ address: LOG_ADDRESS, abi: ABI, functionName: 'record', args: [stringToHex(c.ticker, { size: 8 }), c.side === 'BUY', BigInt(Math.round(c.price * 1e8)), c.hash] });
        save(); // remember the hash before waiting, so a timeout never leads to a second send
      }
      const rc = await pub.waitForTransactionReceipt({ hash: c.txPending, timeout: 60e3 });
      if (rc.status !== 'success') {
        delete c.txPending;
        throw new Error('record reverted');
      }
      c.tx = c.txPending;
      c.block = Number(rc.blockNumber);
      delete c.txPending;
      event('chain', `Call #${c.id} written to WireLog at block ${c.block}`, c.tx);
      save();
      delete live.errors.chain;
    } catch (e) {
      live.errors.chain = e.shortMessage ?? e.message;
      return; // keep order; retried next tick
    }
  }
}

// ---------- chain head, the token, holders, wallets ----------
const ERC20 = parseAbi(['function balanceOf(address) view returns (uint256)', 'function decimals() view returns (uint8)', 'event Transfer(address indexed from, address indexed to, uint256 value)']);
const ZERO = '0x0000000000000000000000000000000000000000';
const isAddr = (a) => /^0x[0-9a-fA-F]{40}$/.test(a ?? '');
const TOKEN_CA = isAddr(E.TOKEN_CA) ? E.TOKEN_CA.toLowerCase() : '';
// the ticker is public before launch (user 8 Dec 2026)
const SYMBOL = /^[A-Z0-9]{2,10}$/.test(E.TOKEN_SYMBOL || '') ? E.TOKEN_SYMBOL : 'QUBIT';
// wallets that are never listed (team, deployer): set in the server env, never in the repo
const HIDDEN = new Set((E.HIDE_HOLDERS ?? '').toLowerCase().split(',').filter(isAddr));

async function readChain() {
  const t = Date.now();
  const [id, block] = await Promise.all([pub.getChainId(), pub.getBlockNumber()]);
  live.chain = { id, block: Number(block), at: Date.now(), ms: Date.now() - t };
}

async function readToken() {
  if (!TOKEN_CA) return;
  const r = await fetch(`https://ponsfamily.com/api/launches/${TOKEN_CA}`, { signal: AbortSignal.timeout(15e3) });
  if (!r.ok) throw new Error(`pons ${r.status}`);
  const t = await r.json();
  if (t.address?.toLowerCase() !== TOKEN_CA) throw new Error('pons: wrong token');
  for (const a of [t.deployer, t.fees?.creatorRecipient]) if (isAddr(a)) HIDDEN.add(a.toLowerCase());
  live.token = {
    name: t.name, symbol: t.symbol, stage: t.stage, priceUsd: t.priceUsd, marketCapUsd: t.marketCapUsd, volumeUsd: t.volumeUsd,
    trades: t.tradeCount, supply: t.totalSupply, decimals: t.decimals ?? 18, launchedBlock: t.launchedBlock, progress: t.progress,
    curve: t.curve?.toLowerCase() ?? '', pool: t.pool?.toLowerCase() ?? '', at: Date.now(),
  };
}

// balances rebuilt from Transfer logs, read forward in chunks from the launch block
async function readHolders() {
  const tk = live.token;
  if (!TOKEN_CA || !tk?.launchedBlock || !live.chain.block) return;
  if (!db.holders || db.holders.ca !== TOKEN_CA) db.holders = { ca: TOKEN_CA, next: tk.launchedBlock, bal: {}, transfers: 0 };
  const h = db.holders;
  for (let i = 0; i < 30 && h.next <= live.chain.block; i++) {
    const to = Math.min(h.next + 4999, live.chain.block);
    const logs = await pub.getLogs({ address: TOKEN_CA, event: ERC20[2], fromBlock: BigInt(h.next), toBlock: BigInt(to) });
    for (const l of logs) {
      const v = l.args.value;
      const f = l.args.from.toLowerCase(), t = l.args.to.toLowerCase();
      if (f !== ZERO) h.bal[f] = (BigInt(h.bal[f] ?? 0) - v).toString();
      if (t !== ZERO) h.bal[t] = (BigInt(h.bal[t] ?? 0) + v).toString();
      h.transfers++;
    }
    h.next = to + 1;
  }
  for (const [a, v] of Object.entries(h.bal)) if (BigInt(v) <= 0n) delete h.bal[a];
  h.block = h.next - 1;
  save();
}

function holders() {
  const h = db.holders, tk = live.token;
  if (!h || !tk) return null;
  const unit = 10 ** tk.decimals;
  const all = Object.entries(h.bal).map(([a, v]) => ({ a, n: Number(BigInt(v)) / unit }));
  const label = (a) => (a === tk.curve ? 'Pons curve' : a === tk.pool ? 'Pool' : '');
  const shown = all.filter((x) => !HIDDEN.has(x.a)).sort((x, y) => y.n - x.n);
  return {
    block: h.block, transfers: h.transfers, count: shown.filter((x) => !label(x.a)).length, supply: tk.supply,
    top: shown.slice(0, 100).map((x) => ({ address: x.a, amount: x.n, share: x.n / tk.supply, label: label(x.a) })),
  };
}

const decimals = {};
const walletCache = new Map();
async function walletView(addr) {
  const a = addr.toLowerCase();
  const hit = walletCache.get(a);
  if (hit && Date.now() - hit.at < 30e3) return hit.body;
  const list = [...TICKERS.map((k) => ({ t: k.t, name: k.name, address: k.address })), ...(TOKEN_CA ? [{ t: live.token?.symbol || SYMBOL, name: 'Qubitwire', address: TOKEN_CA, own: true }] : [])];
  const [block, eth, ...rows] = await Promise.all([
    pub.getBlockNumber(),
    pub.getBalance({ address: a }),
    ...list.map(async (x) => {
      decimals[x.address] ??= Number(await pub.readContract({ address: x.address, abi: ERC20, functionName: 'decimals' }));
      const raw = await pub.readContract({ address: x.address, abi: ERC20, functionName: 'balanceOf', args: [a] });
      const amount = Number(raw) / 10 ** decimals[x.address];
      const price = x.own ? live.token?.priceUsd ?? null : live.prices[x.t]?.price ?? null;
      return { ...x, amount, price, value: price != null ? amount * price : null };
    }),
  ]);
  const body = { address: a, block: Number(block), eth: Number(eth) / 1e18, holdings: rows.filter((r) => r.amount > 0), checked: rows.length, at: Date.now() };
  walletCache.set(a, { at: Date.now(), body });
  if (walletCache.size > 500) walletCache.delete(walletCache.keys().next().value);
  return body;
}

// ---------- swap quotes (Uniswap v3 on Robinhood Chain; the user signs every trade in their own wallet) ----------
const DEX = {
  router: '0xcaf681a66d020601342297493863e78c959e5cb2', // SwapRouter02
  quoter: '0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7', // QuoterV2
  weth: '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73',
  usdg: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
  fees: [500, 3000, 10000, 100],
};
const QUOTER = parseAbi(['function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96)) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 ticksCrossed, uint256 gasEstimate)']);
const ALLOW = parseAbi(['function allowance(address, address) view returns (uint256)']);
const quoteCache = new Map();
async function bestPool(tokenIn, tokenOut, amountIn) {
  const key = `${tokenIn}:${tokenOut}:${amountIn}`;
  const hit = quoteCache.get(key);
  if (hit && Date.now() - hit.at < 8e3) return hit.v;
  const tries = await Promise.all(DEX.fees.map((fee) => pub.readContract({ address: DEX.quoter, abi: QUOTER, functionName: 'quoteExactInputSingle', args: [{ tokenIn, tokenOut, amountIn, fee, sqrtPriceLimitX96: 0n }] }).then((r) => ({ fee, out: r[0] }), () => null)));
  const v = tries.filter((x) => x && x.out > 0n).sort((a, b) => (b.out > a.out ? 1 : -1))[0] ?? null;
  quoteCache.set(key, { at: Date.now(), v });
  if (quoteCache.size > 2000) quoteCache.delete(quoteCache.keys().next().value);
  return v;
}
// direct pool, or two hops through USDG (each hop quoted on its own pool, so the sum is exact)
async function bestRoute(tokenIn, tokenOut, amountIn) {
  const direct = await bestPool(tokenIn, tokenOut, amountIn);
  const opts = direct ? [{ tokens: [tokenIn, tokenOut], fees: [direct.fee], out: direct.out }] : [];
  if (tokenIn !== DEX.usdg && tokenOut !== DEX.usdg) {
    const a = await bestPool(tokenIn, DEX.usdg, amountIn);
    const b = a && (await bestPool(DEX.usdg, tokenOut, a.out));
    if (b) opts.push({ tokens: [tokenIn, DEX.usdg, tokenOut], fees: [a.fee, b.fee], out: b.out });
  }
  return opts.sort((x, y) => (y.out > x.out ? 1 : -1))[0] ?? null;
}
async function dec(a) {
  decimals[a] ??= Number(await pub.readContract({ address: a, abi: ERC20, functionName: 'decimals' }));
  return decimals[a];
}
let ethUsd = { at: 0, v: null };
async function ethPrice() {
  if (Date.now() - ethUsd.at < 60e3) return ethUsd.v;
  const q = await bestPool(DEX.weth, DEX.usdg, 10n ** 18n);
  ethUsd = { at: Date.now(), v: q ? Number(q.out) / 1e6 : null };
  return ethUsd.v;
}
async function quote(q) {
  const tk = TICKERS.find((x) => x.t === q.get('t'));
  const side = q.get('side'), pay = q.get('pay'), amt = Number(q.get('amt')), from = q.get('from') ?? '';
  if (!tk) throw Object.assign(new Error('unknown token'), { code: 400 });
  if (!['buy', 'sell'].includes(side) || !['usdg', 'eth'].includes(pay)) throw Object.assign(new Error('side must be buy or sell, pay usdg or eth'), { code: 400 });
  if (!(amt > 0 && amt < 1e7)) throw Object.assign(new Error('amount out of range'), { code: 400 });
  if (from && !isAddr(from)) throw Object.assign(new Error('not an address'), { code: 400 });
  const cash = pay === 'eth' ? DEX.weth : DEX.usdg;
  const [tokenIn, tokenOut] = side === 'buy' ? [cash, tk.address] : [tk.address, cash];
  const [dIn, dOut, eth] = await Promise.all([dec(tokenIn), dec(tokenOut), ethPrice()]);
  const amountIn = BigInt(Math.round(amt * 10 ** Math.min(dIn, 9))) * 10n ** BigInt(Math.max(dIn - 9, 0));
  const [best, block, wallet] = await Promise.all([
    bestRoute(tokenIn, tokenOut, amountIn),
    pub.getBlockNumber(),
    from ? Promise.all([
      pay === 'eth' && side === 'buy' ? pub.getBalance({ address: from }) : pub.readContract({ address: tokenIn, abi: ERC20, functionName: 'balanceOf', args: [from] }),
      pay === 'eth' && side === 'buy' ? 2n ** 255n : pub.readContract({ address: tokenIn, abi: ALLOW, functionName: 'allowance', args: [from, DEX.router] }),
      pub.getBalance({ address: from }),
    ]) : null,
  ]);
  const cashUsd = pay === 'eth' ? eth : 1;
  const ref = live.prices[tk.t]?.price ?? null;
  const out = best ? Number(best.out) / 10 ** dOut : 0;
  const inUsd = side === 'buy' ? amt * (cashUsd ?? NaN) : amt * (ref ?? NaN);
  const outUsd = side === 'buy' ? out * (ref ?? NaN) : out * (cashUsd ?? NaN);
  return {
    t: tk.t, side, pay, amount: amt, block: Number(block), at: Date.now(),
    route: best ? { router: DEX.router, tokens: best.tokens, fees: best.fees, amountIn: amountIn.toString(), amountOut: best.out.toString(), unwrap: side === 'sell' && pay === 'eth', payEth: side === 'buy' && pay === 'eth' } : null,
    out, decimalsIn: dIn, decimalsOut: dOut, ethUsd: eth, refPrice: ref,
    // how far the pool's fill is from Robinhood's own price for the same token
    vsRef: Number.isFinite(inUsd) && Number.isFinite(outUsd) && inUsd > 0 ? outUsd / inUsd - 1 : null,
    wallet: wallet ? { balance: (Number(wallet[0]) / 10 ** dIn), enough: wallet[0] >= amountIn, approved: wallet[1] >= amountIn, eth: Number(wallet[2]) / 1e18 } : null,
  };
}

// ---------- alerts ----------
async function alert(c) {
  if (!E.TG_TOKEN || !E.TG_CHAT) return;
  const age = (e) => `${Math.round((c.at - e.at) / 60e3)} min old`;
  const text = `${c.side} ${c.ticker} at $${c.price.toFixed(2)}\n\n${c.evidence.map((e) => `• ${e.label} (${e.weight > 0 ? '+' : ''}${e.weight}, ${age(e)}): ${e.title}`).join('\n')}\n\nScored at +1h and +24h on ${SITE}/app/#calls\nNot financial advice.`;
  try {
    const r = await fetch(`https://api.telegram.org/bot${E.TG_TOKEN}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: E.TG_CHAT, text, link_preview_options: { is_disabled: true } }), signal: AbortSignal.timeout(15e3) });
    if (!r.ok) throw new Error(`telegram ${r.status}`);
    delete live.errors.telegram;
  } catch (e) {
    live.errors.telegram = e.message;
  }
}

// ---------- decide and score ----------
// systemd LoadCredential= puts the OpenRouter key here; OPENROUTER_KEY_FILE is for local runs
function openrouterKey() {
  const f = E.CREDENTIALS_DIRECTORY && existsSync(join(E.CREDENTIALS_DIRECTORY, 'openrouter')) ? join(E.CREDENTIALS_DIRECTORY, 'openrouter') : E.OPENROUTER_KEY_FILE;
  try {
    return f ? readFileSync(f, 'utf8').match(/sk-or-[\w-]+/)?.[0] ?? '' : '';
  } catch {
    return '';
  }
}
const agent = makeAgent({ anthropicKey: E.ANTHROPIC_API_KEY || '', openrouterKey: openrouterKey() });
const AGENT_DAILY = Number(E.AGENT_DAILY_LIMIT ?? 100); // most model reads per UTC day
db.thoughts ??= [];
db.asked ??= {};
const evidenceOf = (n) => ({ label: n.signals.length ? n.signals.map((id) => SIGNALS.find((s) => s.id === id).label).join(', ') : 'Headline', weight: n.signals.reduce((a, id) => a + SIGNALS.find((s) => s.id === id).weight, 0), title: n.title, source: n.source, url: n.url, at: n.at });
function ruleCall(t, p, last, now) {
  const d = decide(t, db.news, now, last);
  if (!d) return null;
  return {
    id: db.calls.length + 1, ticker: t, side: d.side, score: d.score, price: +p.price.toFixed(4), spread: +p.spread.toFixed(5), at: now,
    evidence: d.parts.map((x) => ({ label: SIGNALS.find((s) => s.id === x.id).label, weight: x.weight, title: x.news.title, source: x.news.source, url: x.news.url, at: x.news.at })),
    h1: null, h24: null, tx: null,
  };
}
function priceChange(t, now, back) {
  const h = db.history[t] ?? [];
  const old = h.find(([at]) => at >= now - back);
  const cur = live.prices[t]?.price;
  return old && cur ? (cur / old[1] - 1) * 100 : null;
}
const today = () => new Date().toISOString().slice(0, 10);
function spend() {
  const d = today();
  return db.thoughts.filter((x) => new Date(x.at).toISOString().slice(0, 10) === d).reduce((a, x) => ({ n: a.n + 1, usd: a.usd + (x.cost ?? 0) }), { n: 0, usd: 0 });
}
// Guardrails stay in code: only fresh single-company news, read once, with the same cooldowns as the rules.
async function agentCall(t, p, last, now) {
  const tk = TICKERS.find((x) => x.t === t);
  const mine = db.news.filter((n) => n.tickers.length === 1 && n.tickers[0] === t && !n.noise && n.at <= now + 300e3);
  const usable = mine.filter((n) => n.seen - n.at <= LIMITS.arrivalMinutes * 60e3 && now - n.at <= LIMITS.freshHours * H);
  const fresh = usable.filter((n) => now - n.seen <= LIMITS.triggerMinutes * 60e3 && !db.asked[n.url]);
  if (!fresh.length) return null;
  const story = [];
  for (const n of fresh.sort((a, b) => a.at - b.at)) if (!story.some((s) => sameStory(s.title, n.title)) && !(last?.evidence ?? []).some((e) => e.url === n.url || sameStory(e.title, n.title))) story.push(n);
  for (const n of fresh) db.asked[n.url] = now;
  if (!story.length) return null;
  const age = last ? (now - last.at) / H : Infinity;
  if (age < LIMITS.flipHours) return null; // nothing can open this soon after a call
  const only = age < LIMITS.cooldownHours ? (last.side === 'BUY' ? 'SELL' : 'BUY') : null;
  const sp = spend();
  if (sp.n >= AGENT_DAILY) {
    live.errors.agentLimit = `daily limit of ${AGENT_DAILY} reads reached`;
    return null;
  }
  delete live.errors.agentLimit;
  const earlier = mine.filter((n) => !story.includes(n) && now - n.at <= 48 * H).sort((a, b) => b.at - a.at).slice(0, 12);
  const numbered = [...story, ...earlier].map((n, i) => ({ ...n, n: i + 1, minsAgo: (now - n.at) / 60e3 }));
  const spanH = Math.min(24, Math.max(1, Math.floor((now - (db.history[t]?.[0]?.[0] ?? now)) / H)));
  const lastRes = last?.h24?.price ? `${signedMove(last, 'h24') >= 0 ? 'right' : 'wrong'} at +24h` : last?.h1?.price ? `${signedMove(last, 'h1') >= 0 ? 'right' : 'wrong'} at +1h` : last ? 'not graded yet' : '';
  let d;
  try {
    d = await agent({
      ticker: t, name: tk.name, pure: tk.pure, now, price: +p.price.toFixed(4), chg1h: priceChange(t, now, H), chgSpan: priceChange(t, now, spanH * H), spanH,
      last: last ? { side: last.side, hoursAgo: age.toFixed(1), price: last.price, result: lastRes } : null, only,
      rulesScore: tally(t, db.news, now).score,
      fresh: numbered.slice(0, story.length), earlier: numbered.slice(story.length),
    });
    delete live.errors.agent;
  } catch (e) {
    live.errors.agent = e.message;
    for (const n of fresh) delete db.asked[n.url]; // try again next minute
    return null;
  }
  const used = d.evidence.map((i) => numbered[i - 1]).filter(Boolean);
  const isNew = used.some((n) => story.some((x) => x.url === n.url));
  const why = d.decision === 'PASS' ? '' : d.conviction < 3 ? 'conviction under 3' : only && d.decision !== only ? `${last.side} ${age.toFixed(1)}h ago, same side on cooldown` : !isNew ? 'no new headline cited' : '';
  const call = d.decision !== 'PASS' && !why;
  db.thoughts.push({ at: now, ticker: t, decision: d.decision, conviction: d.conviction, called: call, why, thesis: d.thesis, risks: d.risks, model: d.model, cost: d.cost, price: +p.price.toFixed(4), headlines: used.map((n) => ({ title: n.title, url: n.url, source: n.source })), read: story.map((n) => n.title) });
  if (db.thoughts.length > 1000) db.thoughts.splice(0, db.thoughts.length - 1000);
  event('agent', `${t}: ${call ? `${d.decision}, conviction ${d.conviction}/5` : d.decision === 'PASS' ? 'PASS' : `no call, leaned ${d.decision} ${d.conviction}/5 (${why})`} · ${d.thesis}`);
  if (!call) return null;
  return {
    id: db.calls.length + 1, v: 2, engine: d.model, ticker: t, side: d.decision, score: d.decision === 'BUY' ? d.conviction : -d.conviction, conviction: d.conviction,
    price: +p.price.toFixed(4), spread: +p.spread.toFixed(5), at: now, thesis: d.thesis, risks: d.risks,
    evidence: used.map(evidenceOf), h1: null, h24: null, tx: null,
  };
}
const FRESH_PRICE = 3 * 60e3;
const HORIZONS = [['h1', H, 10 * 60e3], ['h24', 24 * H, H]]; // name, span, how late a reading may be
async function tick() {
  const now = Date.now();
  const open = marketOpen(now);
  if (live.wasOpen !== undefined && live.wasOpen !== open) event('market', open ? 'Stock token session opened (24/5)' : 'Stock token session closed until Sunday 20:00 New York');
  live.wasOpen = open;
  for (const [u, at] of Object.entries(db.asked)) if (now - at > 7 * 24 * H) delete db.asked[u];
  const fresh = [];
  for (const { t } of TICKERS) {
    const p = live.prices[t];
    // no call while the market is closed or without a current price to be scored against
    if (!open || !p || p.halted || now - p.at > FRESH_PRICE) continue;
    const last = db.calls.findLast((c) => c.ticker === t);
    const c = agent ? await agentCall(t, p, last, now) : ruleCall(t, p, last, now);
    if (!c) continue;
    c.hash = keccak256(toHex(preimage(c)));
    db.calls.push(c);
    event('call', `${c.side} ${c.ticker} at $${c.price.toFixed(2)}, ${c.v === 2 ? `conviction ${Math.abs(c.score)}/5` : `score ${c.score > 0 ? '+' : ''}${c.score}`}`, String(c.id));
    fresh.push(c);
    save();
  }
  for (const c of db.calls) {
    const p = live.prices[c.ticker];
    for (const [k, span, late] of HORIZONS) {
      if (c[k] || now - c.at < span) continue;
      if (!marketOpen(c.at + span)) c[k] = { closed: true };
      else if (now - c.at > span + late) c[k] = { missed: true };
      else if (p && now - p.at <= FRESH_PRICE) c[k] = { price: +p.price.toFixed(4), at: now };
      else continue;
      const v = signedMove(c, k);
      event('score', `Call #${c.id} ${c.side} ${c.ticker} at ${k === 'h1' ? '1h' : '24h'}: ${v == null ? (c[k].closed ? 'market closed' : 'no price in time') : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%${Math.abs(v) < FLAT_PCT ? ' (flat)' : v > 0 ? ' (right)' : ' (wrong)'}`}`, String(c.id));
    }
  }
  save(); // before alerting, so a crash never re-creates and re-sends a call
  for (const c of fresh) await alert(c);
  await writeOnChain();
}

function summary(k) {
  const scored = db.calls.filter((c) => c[k]?.price);
  const m = scored.map((c) => signedMove(c, k));
  const decided = m.filter((v) => Math.abs(v) >= FLAT_PCT);
  return {
    scored: m.length, right: decided.filter((v) => v > 0).length, wrong: decided.filter((v) => v < 0).length, flat: m.length - decided.length,
    closed: db.calls.filter((c) => c[k]?.closed).length, missed: db.calls.filter((c) => c[k]?.missed).length,
    avg: decided.length ? decided.reduce((a, b) => a + b, 0) / decided.length : null,
  };
}

function state() {
  const now = Date.now();
  return {
    now,
    market: { open: marketOpen(now) },
    token: { ca: TOKEN_CA, symbol: SYMBOL, launchAt: Date.parse(E.LAUNCH_AT || '') || 0, market: TOKEN_CA ? live.token : null },
    chain: live.chain,
    links: { x: E.X_URL || '', telegram: /^https:\/\//.test(E.TG_URL || '') ? E.TG_URL : '' },
    log: { address: LOG_ADDRESS, writer: account?.address ?? '', since: db.logSince ?? 0 },
    health: { newsAt: live.newsAt, pricesAt: live.pricesAt, errors: Object.keys(live.errors) },
    flatPct: FLAT_PCT,
    tickers: TICKERS.map(({ t, name, address, pool, pure }) => ({
      t, name, address, pool: !!pool, pure, ...(live.prices[t] ?? {}),
      history: (db.history[t] ?? []).filter(([at]) => now - at < 24 * H),
      headlines: db.news.filter((n) => n.tickers.includes(t) && now - n.at < 24 * H).length,
    })),
    news: db.news.slice(0, 300),
    calls: [...db.calls].reverse().slice(0, 200).map((c) => ({ ...c, m1: signedMove(c, 'h1'), m24: signedMove(c, 'h24') })),
    score: { calls: db.calls.length, h1: summary('h1'), h24: summary('h24') },
    events: db.events.slice(-150).reverse(),
    newsTotal: db.news.length,
    // when this server's data starts, so a 24h or 48h label is never shown on less
    since: { news: db.news.reduce((m, n) => Math.min(m, n.seen), now), prices: Object.values(db.history).reduce((m, h) => Math.min(m, h[0]?.[0] ?? now), now) },
    restart: db.restart ?? null,
    agent: { engine: agent ? MODEL : 'rules', online: !!agent && !live.errors.agent, error: live.errors.agent ?? live.errors.agentLimit ?? '', today: spend(), limit: AGENT_DAILY, reads: db.thoughts.length },
    thoughts: db.thoughts.slice(-120).reverse(),
  };
}

// ---------- http ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp4': 'video/mp4', '.json': 'application/json', '.ico': 'image/x-icon', '.txt': 'text/plain' };
const xml = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
const rules = () => ({
  limits: LIMITS, negation: NEGATION.source, flatPct: FLAT_PCT, queries: QUERIES,
  signals: SIGNALS.map(({ id, label, weight, re }) => ({ id, label, weight, pattern: re.source })),
  noise: NOISE.map(({ why, re }) => ({ why, pattern: re.source })),
});

function send(res, code, type, body, cache = 'no-store') {
  res.writeHead(code, { 'content-type': type, 'cache-control': cache, 'x-content-type-options': 'nosniff' });
  res.end(body);
}

function feed() {
  const items = [...db.calls].reverse().slice(0, 50).map((c) =>
    `<item><title>${xml(`${c.side} ${c.ticker} at $${c.price.toFixed(2)}`)}</title><link>${SITE}/app/#calls</link><guid isPermaLink="false">qubitwire-${c.id}-${c.at}</guid><pubDate>${new Date(c.at).toUTCString()}</pubDate><description>${xml(xml(c.evidence.map((e) => `${e.label}: ${e.title}`).join(' | ')))}</description></item>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Qubitwire calls</title><link>${SITE}/</link><description>Quantum sector calls on Robinhood Chain stock tokens</description>${items}</channel></rss>`;
}

function handle(req, res) {
  let path;
  try {
    path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    return send(res, 400, 'text/plain', 'bad request');
  }
  if (path === '/api/state') return send(res, 200, TYPES['.json'], JSON.stringify(state()));
  if (path === '/api/rules') return send(res, 200, TYPES['.json'], JSON.stringify(rules()));
  if (path === '/api/holders') return send(res, 200, TYPES['.json'], JSON.stringify(holders()));
  if (path === '/api/events') return send(res, 200, TYPES['.json'], JSON.stringify(db.events.slice(-800).reverse()));
  if (path.startsWith('/api/wallet/')) {
    const a = path.slice(12);
    if (!isAddr(a)) return send(res, 400, TYPES['.json'], '{"error":"not an address"}');
    walletView(a).then(
      (b) => send(res, 200, TYPES['.json'], JSON.stringify(b)),
      (e) => send(res, 502, TYPES['.json'], JSON.stringify({ error: e.shortMessage ?? e.message })),
    );
    return;
  }
  if (path === '/api/quote') {
    quote(new URL(req.url, 'http://x').searchParams).then(
      (b) => send(res, 200, TYPES['.json'], JSON.stringify(b)),
      (e) => send(res, e.code ?? 502, TYPES['.json'], JSON.stringify({ error: e.shortMessage ?? e.message })),
    );
    return;
  }
  if (path.startsWith('/api/')) return send(res, 404, TYPES['.json'], '{"error":"no such endpoint"}');
  if (path === '/feed.xml') return send(res, 200, 'application/rss+xml; charset=utf-8', feed());
  let file = normalize(join(ROOT, path));
  if (!file.startsWith(ROOT)) return send(res, 403, 'text/plain', 'no');
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  let code = 200;
  if (!existsSync(file)) [file, code] = [join(ROOT, '404.html'), 404];
  if (!existsSync(file)) return send(res, 404, 'text/plain', 'not found');
  res.writeHead(code, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache', 'x-content-type-options': 'nosniff' });
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

http.createServer((req, res) => {
  try {
    handle(req, res);
  } catch (e) {
    console.error('request', e.message);
    if (!res.headersSent) send(res, 500, 'text/plain', 'error');
  }
}).listen(PORT, '127.0.0.1', () => console.log(`qubitwire on ${PORT}`));

// ---------- loops ----------
function every(ms, name, fn) {
  const run = async () => {
    try {
      await fn();
      if (name !== 'feed') delete live.errors[name];
    } catch (e) {
      live.errors[name] = e.message;
      console.error(name, e.message);
    }
    setTimeout(run, ms);
  };
  return run();
}
await Promise.all([every(60e3, 'prices', fetchPrices), every(5 * 60e3, 'feed', fetchNews), every(15e3, 'rpc', readChain)]);
every(60e3, 'tick', tick);
if (TOKEN_CA) every(60e3, 'token', async () => { await readToken(); await readHolders(); });
