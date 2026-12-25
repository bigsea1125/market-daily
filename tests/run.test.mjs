import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../indicators.js';
import { run, clean, isClosed, earlyClose } from '../scripts/fetch-market.mjs';
const { rsi, macd, signal, analyze } = globalThis.TA;
const ts = s => Date.parse(s) / 1000;
const series = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const reply = (end, n = 260) => async () => ({ ok: true, json: async () => ({ chart: { result: [{
  timestamp: series(n, i => ts(end) - (n - 1 - i) * 86400),
  indicators: { quote: [{ close: series(n, i => 100 + Math.sin(i / 9) * 5 + i / 100) }] } }] } }) });
const fresh = () => mkdtemp(join(tmpdir(), 'm-'));
const load = async d => JSON.parse(await readFile(join(d, 'market-data.json'), 'utf8'));
const now = new Date('2026-12-20T00:00:00Z');

test('RSI 漲、跌、持平與起算位置', () => {
  const up = rsi(series(30, i => 100 + i));
  assert.equal(up[13], null); assert.equal(up[14], 100);
  assert.equal(rsi(series(30, i => 100 - i))[29], 0);
  assert.equal(rsi(series(30, () => 100))[29], 100);
});
test('MACD 起算位置、零值、金叉死叉', () => {
  const m = macd(series(60, () => 100));
  assert.deepEqual([m.dif[24], m.dif[25], m.dea[32], m.dea[33], m.hist[33]], [null, 0, null, 0, 0]);
  assert.equal(analyze(series(33, i => 100 + i)).macd, '資料不足');
  assert.equal(signal(-1, 1), '金叉（最新）'); assert.equal(signal(1, -1), '死叉（最新）');
  assert.equal(signal(null, 1), '金叉'); assert.equal(signal(0, 0), '零值持平');
});
test('春節、感恩節、週末：不補 K 棒，復市直接相接', () => {
  const later = new Date('2027-03-01T00:00:00Z');
  const tw = clean([ts('2027-02-03T01:00Z'), ts('2027-02-04T01:00Z'), ts('2027-02-11T01:00Z')], [1, null, 2], 'Asia/Taipei', later);
  assert.deepEqual(tw, { dates: ['2027-02-03', '2027-02-11'], close: [1, 2] });
  const us = clean([ts('2026-11-25T14:30Z'), ts('2026-11-27T14:30Z'), ts('2026-11-30T14:30Z')], [1, 2, 3], 'America/New_York', later);
  assert.deepEqual(us.dates, ['2026-11-25', '2026-11-27', '2026-11-30']);
  const btc = clean([ts('2026-12-05T00:00Z'), ts('2026-12-06T00:00Z'), ts('2026-12-07T00:00Z')], [1, 2, 3], 'UTC', new Date('2026-12-07T12:00Z'));
  assert.deepEqual(btc.dates, ['2026-12-05', '2026-12-06']);
});
test('重複日期、NaN、負值', () => {
  const t = ts('2026-12-01T14:30Z');
  assert.deepEqual(clean([t, t + 60, t + 86400, t + 172800], [1, 2, NaN, -3], 'America/New_York', now).close, [2]);
});
test('夏令時間與提前收盤', () => {
  const ny = 'America/New_York';
  assert.equal(isClosed('2026-03-06', ny, new Date('2026-03-06T20:30Z')), false); // EST 15:30
  assert.equal(isClosed('2026-03-09', ny, new Date('2026-03-09T20:30Z')), true);  // EDT 16:30
  assert.equal(isClosed('2026-11-02', ny, new Date('2026-11-02T20:30Z')), false);
  assert.equal(earlyClose('2026-11-27'), true); assert.equal(earlyClose('2026-07-03'), false);
  assert.equal(isClosed('2026-11-27', ny, new Date('2026-11-27T18:30Z')), true);
});
test('單檔失敗沿用快取、舊資料不覆蓋、全失敗保留原檔', async () => {
  const dir = await fresh();
  await run({ dir, fetcher: reply('2026-12-10T14:30Z'), now });
  const before = await load(dir);
  const one = async url => url.includes('VOO') ? { ok: false, status: 429 } : reply('2026-12-11T14:30Z')();
  await run({ dir, fetcher: one, now });
  const a = await load(dir);
  assert.equal(a.symbols.VOO.stale, true); assert.deepEqual(a.symbols.VOO.close, before.symbols.VOO.close);
  assert.equal(a.symbols.QQQM.stale, false);
  assert.equal(await readFile(join(dir, 'market-data.js'), 'utf8'), `window.MARKET_DATA=${JSON.stringify(a)};`);
  await run({ dir, fetcher: reply('2026-12-01T14:30Z'), now }).then(r => assert.equal(r.written, false));
  for (const bad of [async () => { throw new Error('timeout'); }, async () => ({ ok: true, json: async () => ({}) })])
    assert.equal((await run({ dir, fetcher: bad, now })).written, false);
  assert.deepEqual(await load(dir), a);
});
test('無快取的失敗標的顯示空資料', async () => {
  const dir = await fresh();
  await run({ dir, fetcher: async u => u.includes('BTC') ? { ok: false, status: 500 } : reply('2026-12-10T14:30Z')(), now });
  assert.deepEqual((await load(dir)).symbols.BTC.close, []);
});
