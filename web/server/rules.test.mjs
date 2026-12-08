import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, decide, sameStory } from './rules.mjs';

const now = Date.parse('2026-12-08T12:00:00Z');
// published ageH hours ago, first seen seenMin minutes ago (default: seen 2 minutes after publication)
const item = (title, ageH = 0.1, url = title, seenMin) => {
  const at = now - ageH * 3600e3;
  return { title, url, at, seen: seenMin === undefined ? at + 2 * 60e3 : now - seenMin * 60e3, ...read(title) };
};
const sig = (t) => read(t).signals;

test('big caps need the word quantum', () => {
  assert.deepEqual(read('IBM wins cloud contract').tickers, []);
  assert.deepEqual(read('IBM wins quantum computing contract').tickers, ['IBM']);
});

test('price recaps, opinions, lists and law notices carry no signal', () => {
  for (const t of [
    'IonQ stock soars after breakthrough',
    'Should you buy IonQ after its partnership?',
    'Rigetti lawsuit: Rosen law firm reminds investors',
    'QBTS Investors Have Opportunity to Lead D-Wave Securities Fraud Lawsuit',
    'IonQ, Quantinuum and Rigetti Among 11 Firms Selected for UK ProQure Program',
  ]) assert.deepEqual(sig(t), [], t);
  assert.deepEqual(sig('D-Wave Advantage2 vs. classical solvers: new benchmark milestone'), ['milestone']);
});

test('everyday quantum words are not bad news', () => {
  for (const t of [
    'Bluefors ships dilution refrigerator to IonQ',
    'D-Wave annealer used to investigate magnetic materials',
    'Rigetti researchers probe qubit coherence',
    'IonQ reduces delay in quantum networking',
  ]) assert.deepEqual(sig(t), [], t);
  assert.deepEqual(sig('Quantum error cancellation demonstrated on IBM'), ['milestone']);
});

test('negated good news is not good news', () => {
  for (const t of ["IonQ won't get the DARPA contract", 'IonQ ends partnership with KISTI', 'IonQ CEO achieves recognition', 'IBM wins Quantum Award', 'IonQ upgrades its Forte system'])
    assert.ok(!sig(t).some((s) => ['contract', 'partner', 'milestone', 'upgrade'].includes(s)), t);
  assert.deepEqual(sig('IonQ misses key milestone'), ['miss']);
});

test('real offerings and probes are caught', () => {
  assert.deepEqual(sig('IonQ Announces Pricing of $500M Offering'), ['dilution']);
  assert.deepEqual(sig('Rigetti announces $350M registered direct offering'), ['dilution']);
  assert.deepEqual(sig('SEC opens probe into D-Wave accounting'), ['attack']);
});

test('one story from many outlets counts once', () => {
  assert.ok(sameStory('IonQ partners with C-DAC on Qniverse', 'IonQ launches Qniverse with C-DAC partnership'));
  const news = [item('IonQ partners with C-DAC on Qniverse', 0.3, 'a'), item('IonQ launches Qniverse with C-DAC partnership', 0.1, 'b')];
  assert.equal(decide('IONQ', news, now), null);
});

test('a contract opens BUY, an offering opens SELL', () => {
  assert.equal(decide('IONQ', [item('IonQ awarded $12.9M contract')], now).side, 'BUY');
  assert.equal(decide('RGTI', [item('Rigetti announces public offering of common stock')], now).side, 'SELL');
});

test('two-company headlines open nothing', () => {
  assert.equal(decide('IONQ', [item('IonQ sues Rigetti over patents')], now), null);
});

test('old news never opens a call, including after a restart', () => {
  // published 5h ago, first seen just now (server was down): arrived too late
  assert.equal(decide('IONQ', [item('IonQ awarded $12.9M contract', 5, 'x', 1)], now), null);
  // published and seen 3h ago: nothing new to trigger on
  assert.equal(decide('IONQ', [item('IonQ awarded $12.9M contract', 3)], now), null);
});

test('cooldown and reused stories open nothing', () => {
  const n = item('IonQ awarded $12.9M contract');
  assert.equal(decide('IONQ', [n], now, { side: 'BUY', at: now - 3600e3, evidence: [] }), null);
  assert.equal(decide('IONQ', [n], now, { side: 'SELL', at: now - 8 * 3600e3, evidence: [{ url: 'y', title: 'IonQ awarded $12.9M contract by UK' }] }), null);
});

test('option quote pages carry no weight', () => {
  assert.equal(read('IONQ Dec 2026 51.000 put (IONQ261211P00051000) Stock Price, News, Quote & History').noise, 'quote page');
  assert.equal(read('IONQ Jan 2029 20.000 call (IONQ290119C00020000) Interactive Stock Chart').noise, 'quote page');
  assert.equal(read('IONQ wins $54.5 million Air Force contract').noise, null);
});
