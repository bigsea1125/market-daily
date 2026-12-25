// 用法：node scripts/fetch-market.mjs （Node.js 18 以上）
// 資料來自 Yahoo Finance 非官方介面
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import '../indicators.js';
import '../market-time.js';

export const SOURCE = 'Yahoo Finance';
const TW = 'Asia/Taipei', NY = 'America/New_York';
export const SYMBOLS = {
  TAIEX: ['^TWII', TW], SPX: ['^GSPC', NY], NDX: ['^IXIC', NY], '0050': ['0050.TW', TW],
  VOO: ['VOO', NY], QQQM: ['QQQM', NY], BTC: ['BTC-USD', 'UTC']
};

export const { local, earlyClose, isClosed, clean, quoteOf } = globalThis.MT;

async function download(symbol, tz, fetcher, now) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=2y&interval=1d`;
  const res = await fetcher(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const r = (await res.json())?.chart?.result?.[0];
  const h = clean(r?.timestamp ?? [], r?.indicators?.quote?.[0]?.close ?? [], tz, now);
  if (h.dates.length < 200) throw new Error(`有效資料僅 ${h.dates.length} 筆`);
  // 加密貨幣另存最新報價（24 小時交易）
  if (tz === 'UTC') h.quote = quoteOf(r.meta);
  return h;
}

export async function run({ dir, fetcher = fetch, now = new Date() }) {
  let old = {};
  try {
    const j = JSON.parse(await readFile(join(dir, 'market-data.json'), 'utf8'));
    if (j.source === SOURCE) old = j; // 模擬範例不可當快取
  } catch {}
  const symbols = {};
  let success = 0;
  for (const [key, [symbol, tz]] of Object.entries(SYMBOLS)) {
    const cache = old.symbols?.[key]?.close?.length ? old.symbols[key] : null;
    try {
      const h = await download(symbol, tz, fetcher, now);
      if (cache && h.dates.at(-1) < cache.dates.at(-1)) throw new Error('新資料比快取舊');
      const { ma5, ma20, ma60, rsi, ema12, ema26, dif, dea, hist, ...latest } = globalThis.TA.analyze(h.close);
      Object.assign(latest, { ma5: ma5.at(-1), ma20: ma20.at(-1), ma60: ma60.at(-1), dif: dif.at(-1), dea: dea.at(-1), hist: hist.at(-1) });
      symbols[key] = { ...h, latest, fetchedAt: now.toISOString(), stale: false };
      success++;
    } catch (e) {
      console.warn(key, e.message);
      symbols[key] = cache ? { ...cache, stale: true, error: e.message } : { dates: [], close: [], stale: true, error: e.message };
    }
  }
  if (!success) return { success, written: false };
  const json = JSON.stringify({ source: SOURCE, updatedAt: now.toISOString(), symbols });
  await mkdir(dir, { recursive: true });
  const files = [['market-data.json', json], ['market-data.js', `window.MARKET_DATA=${json};`]];
  for (const [name, body] of files) await writeFile(join(dir, name + '.tmp'), body);
  for (const [name] of files) await rename(join(dir, name + '.tmp'), join(dir, name));
  return { success, written: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await run({ dir: fileURLToPath(new URL('../data', import.meta.url)) });
  console.log(`成功 ${result.success}/${Object.keys(SYMBOLS).length}`);
  if (!result.success) process.exitCode = 1;
}
