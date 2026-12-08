// The keyword rules: they tag every headline, guard the model (fresh news only, cooldowns, no repeats)
// and make the calls themselves only when the model is offline. Docs renders these tables from /api/rules.

export const TICKERS = [
  { t: 'IONQ', name: 'IonQ', pure: true, match: /\bionq\b/i, address: '0x558378E000D634A36593E338eBacdd6207640EfE' },
  { t: 'RGTI', name: 'Rigetti', pure: true, match: /\brigetti\b|\bRGTI\b/i, address: '0x284358abc07F9359f19f4b5b4aC91901Be2597Ba' },
  { t: 'QBTS', name: 'D-Wave', pure: true, match: /\bd-wave\b|\bQBTS\b/i, address: '0xC583c60aeF9Dc401Da72cEC1B404743a93cea1Cc' },
  { t: 'QUBT', name: 'Quantum Computing Inc.', pure: true, match: /\bquantum computing,? inc\b|\bQUBT\b/i, address: '0x59818904ab4cE163b3cE4FfB64f2D6Ca02c434B4', pool: true },
  { t: 'INFQ', name: 'Infleqtion', pure: true, match: /\binfleqtion\b|\bINFQ\b/i, address: '0xB853bC83a753342a4f8320ea680b4B1E84118D21' },
  { t: 'XNDU', name: 'Xanadu', pure: true, match: /\bxanadu quantum\b|\bXNDU\b|\bxanadu\b(?=.*quantum)/i, address: '0xA8eB3BCcbf2017eE7CBfb652eB51CF2E1B153289' },
  { t: 'IBM', name: 'IBM', pure: false, match: /\bIBM\b/, address: '0x980dcf6766FA79f5Cf0c4AAdb3ab477ff15a9619', pool: true },
  { t: 'GOOGL', name: 'Google', pure: false, match: /\bgoogle\b|\balphabet\b|\bGOOGL?\b/i, address: '0x2e0847E8910a9732eB3fb1bb4b70a580ADAD4FE3', pool: true },
  { t: 'MSFT', name: 'Microsoft', pure: false, match: /\bmicrosoft\b|\bMSFT\b/i, address: '0xe93237C50D904957Cf27E7B1133b510C669c2e74', pool: true },
  { t: 'NVDA', name: 'Nvidia', pure: false, match: /\bnvidia\b|\bNVDA\b/i, address: '0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC', pool: true },
];

// Headlines that only describe a price move, give opinion or advertise a lawsuit carry no weight.
export const NOISE = [
  { why: 'quote page', re: /\b[A-Z]{1,5}\d{6}[CP]\d{8}\b|\b(call|put)\b.{0,30}\bstock price, news, quote\b|\bstock price, news, quote\b|\boption chain\b/i },
  { why: 'price recap', re: /\b(stocks?|shares)\b.{0,40}\b(soar|surg|jump|rall|climb|ris|gain|pop|fall|drop|sink|slid|slip|plung|tumbl|crash|mov|trad)\w*|\bwhy\b.{0,60}\b(stocks?|shares)\b|\bstock (today|price|forecast|prediction|analysis)\b/i },
  { why: 'opinion', re: /\b(should you|is it (time|a buy)|better buy|buy or sell|worth buying|top \d+|best .{0,20}stocks?|prediction|could .{0,30}millionaire|here'?s why)\b|\bvs\.?\b.{0,40}\bstocks?\b|\?\s*$/i },
  { why: 'holdings filing', re: /\b(position|stake|holdings?) in\b|\bshares? (of .{0,50} )?(bought|sold|acquired|purchased) by\b|\b(buys|sells) [\d,]+ shares\b|\bshort interest\b/i },
  { why: 'law-firm notice', re: /\b(law (firm|offices)|reminds investors|shareholder alert|investor alert|rosen|pomerantz|lead plaintiff|deadline alert|opportunity to lead|securities (fraud )?(lawsuit|class action)|class action|investors? (who )?(have )?lost)\b/i },
  { why: 'list of companies', re: /\bamong \d+\b|\b\d+ (firms|companies|stocks)\b/i },
];

// A negative word next to good news cancels the good news ("misses milestone", "ends partnership").
export const NEGATION = /\b(miss(es|ed)?|fails?|failed|ends|ended|terminat\w+|won'?t|loses?|lost|scraps?|halts?|denied|rejects?|without|drops? out)\b/i;

export const SIGNALS = [
  { id: 'contract', label: 'Contract or grant', weight: 3, re: /\b(awarded|awards|wins|won(?!')|selected|secures?|lands?)\b.{0,60}\b(contract|grant|deal|order|program(me)?|funding)\b|\b(contract|grant) (award|win)\b/i },
  { id: 'milestone', label: 'Technical milestone', weight: 3, re: /\b(breakthrough|milestone|demonstrat(es|ed)|first[- ]ever|world'?s first|record (fidelity|qubits?)|logical qubits?|fault[- ]tolerant|error[- ]correct\w*)\b/i },
  { id: 'partner', label: 'Partnership', weight: 2, re: /\b(partners with|partnership with|signs? (an? )?(agreement|MoU|memorandum)|agreement with|collaborat(es|ion) with|teams? up with|joint venture)\b/i },
  { id: 'results', label: 'Strong results', weight: 2, re: /\b(raises? (full[- ]year )?(guidance|outlook|forecast)|beats? (estimates|expectations)|record (quarterly )?revenue)\b/i },
  { id: 'launch', label: 'Product launch', weight: 1, re: /\b(launch(es|ed)|unveils?|introduces|now available|general availability)\b/i },
  { id: 'upgrade', label: 'Analyst upgrade', weight: 1, re: /\b(analysts?|rating|price target)\b.{0,40}\b(upgrad\w+|raised|lifted|raises|outperform|overweight)\b|\bupgrad(es|ed)\b.{0,30}\bto (buy|outperform|overweight)\b|\braises? price target\b/i },
  { id: 'dilution', label: 'Share offering', weight: -3, re: /\b((public|secondary|stock|share|equity|registered direct|underwritten|follow-on) offering|offering of (common )?(stock|shares)|pricing of .{0,40}offering|\$[\d.,]+ ?(m|b|mn|bn|million|billion)\b.{0,20}offering|share dilution|dilutive|convertible (senior )?notes|at-the-market)\b/i },
  { id: 'attack', label: 'Short report or probe', weight: -3, re: /\b(short[- ]sellers?|short report|(sec|doj|ftc|regulators?)\b.{0,25}\b(probe|investigat\w+|charges?|subpoena\w*)|investigation into|subpoenaed|accused of fraud|fraud (charges|allegations)|sued by|files? (a )?lawsuit against)\b/i },
  { id: 'miss', label: 'Miss or delay', weight: -3, re: /\b(miss(es|ed)? (estimates|expectations|revenue|.{0,25}(milestone|target|deadline))|cuts? (guidance|outlook|forecast)|wider(-than-expected| than expected)? loss|(delays|delayed|postpones|pushes back) .{0,30}(launch|delivery|roadmap|system|earnings|shipment)|layoffs?|lays off|cancels? .{0,20}(contract|order|program))\b/i },
  { id: 'downgrade', label: 'Analyst downgrade', weight: -2, re: /\b(downgrad(es|ed)|price target (cut|lowered|reduced)|cuts? price target|underperform|sell rating)\b/i },
];

export const LIMITS = {
  freshHours: 6, // evidence older than this cannot count
  arrivalMinutes: 90, // a headline only counts if it reached us this soon after it was published
  triggerMinutes: 15, // a call opens only on a headline first seen this recently
  threshold: 3, // summed weight needed for BUY or SELL
  cooldownHours: 24, // no repeat of the same side inside this window
  flipHours: 6, // earliest an opposite call may replace it
};

/** Tag a headline with the tickers it is about and what it says. */
export function read(title) {
  const quantum = /quantum|qubit/i.test(title);
  const tickers = TICKERS.filter((x) => x.match.test(title) && (x.pure || quantum)).map((x) => x.t);
  const noise = NOISE.find((n) => n.re.test(title));
  let signals = noise ? [] : SIGNALS.filter((s) => s.re.test(title));
  if (NEGATION.test(title)) signals = signals.filter((s) => s.weight < 0);
  return { tickers, quantum, noise: noise?.why ?? null, signals: signals.map((s) => s.id) };
}

// Two headlines are one story if they share an amount or most of their words.
const words = (t) => new Set(t.toLowerCase().match(/[a-z]{4,}/g) ?? []);
const amounts = (t) => t.match(/[$£€]\s?[\d.,]+\s?(m|b|mn|bn|million|billion)?/gi)?.map((a) => a.replace(/\s/g, '').toLowerCase()) ?? [];
export function sameStory(a, b) {
  if (amounts(a).some((x) => amounts(b).includes(x))) return true;
  const A = words(a), B = words(b);
  const common = [...A].filter((w) => B.has(w)).length;
  return common / Math.min(A.size, B.size) >= 0.5;
}

/**
 * Decide for one ticker.
 * - Only headlines about this one ticker, that reached us soon after publication, count.
 * - One story counts once, however many outlets carry it; each signal type counts once.
 * - A call needs at least one headline first seen in the last few minutes, so it is priced
 *   right after the news arrived, never hours later or after a restart.
 */
/** The running tally for one ticker: which fresh, single-company stories count and what they add up to. */
export function tally(ticker, items, now) {
  const usable = items
    .filter((n) => n.tickers.length === 1 && n.tickers[0] === ticker && n.signals.length)
    .filter((n) => n.seen - n.at <= LIMITS.arrivalMinutes * 60e3 && now - n.at <= LIMITS.freshHours * 3600e3 && n.at <= now + 300e3)
    .sort((a, b) => a.at - b.at);
  const stories = [];
  for (const n of usable) if (!stories.some((s) => sameStory(s.title, n.title))) stories.push(n);
  const seen = new Map();
  for (const n of stories) for (const id of n.signals) if (!seen.has(id)) seen.set(id, n);
  const parts = [...seen].map(([id, n]) => ({ id, weight: SIGNALS.find((s) => s.id === id).weight, news: n }));
  return { stories, parts, score: parts.reduce((s, p) => s + p.weight, 0), trigger: stories.some((n) => now - n.seen <= LIMITS.triggerMinutes * 60e3) };
}

/** Why there is, or is not, a call on this ticker right now. Same checks as decide(), in order. */
export function explain(ticker, items, now, last) {
  const t = tally(ticker, items, now);
  const side = t.score >= LIMITS.threshold ? 'BUY' : t.score <= -LIMITS.threshold ? 'SELL' : null;
  let state = 'ready';
  if (!t.parts.length) state = 'quiet';
  else if (!side) state = 'short';
  else if (!t.trigger) state = 'stale';
  else if (last) {
    const age = (now - last.at) / 3600e3;
    if (last.side === side && age < LIMITS.cooldownHours) state = 'cooldown';
    else if (last.side !== side && age < LIMITS.flipHours) state = 'cooldown';
    else if (t.parts.every((p) => last.evidence.some((e) => e.url === p.news.url || sameStory(e.title, p.news.title)))) state = 'used';
  }
  return { ...t, side, state };
}

export function decide(ticker, items, now, last) {
  const x = explain(ticker, items, now, last);
  return x.state === 'ready' ? { ticker, side: x.side, score: x.score, parts: x.parts } : null;
}
