// Shared by the server and the browser, so Docs can rebuild a call's hash from the fields it shows.

/** What gets hashed and written on-chain. */
// Version 2 calls are made by the model and also commit to its written reasoning and the model id.
export const preimage = (c) => (c.v === 2
  ? JSON.stringify([2, c.ticker, c.side, c.price, c.at, c.evidence.map((e) => [e.title, e.url]), c.thesis, c.engine])
  : JSON.stringify([c.ticker, c.side, c.price, c.at, c.evidence.map((e) => [e.title, e.url])]));

/** Moves smaller than this (percent) are counted as flat, not as right or wrong. */
export const FLAT_PCT = 0.25;

/** Signed move after the call, in percent: positive means the call was right. */
export const signedMove = (c, k) => (c[k]?.price ? (c[k].price / c.price - 1) * 100 * (c.side === 'BUY' ? 1 : -1) : null);
