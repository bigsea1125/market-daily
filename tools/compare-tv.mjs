// 用法：node tools/compare-tv.mjs 匯出檔.csv
import { readFileSync } from 'node:fs';
import '../indicators.js';
const [head, ...rows] = readFileSync(process.argv[2], 'utf8').trim().split(/\r?\n/).map(l => l.split(','));
const col = name => {
  const i = head.indexOf(name);
  if (i < 0) throw new Error('缺少欄位 ' + name);
  return rows.map(r => r[i] === '' || r[i] === 'NaN' ? null : Number(r[i]));
};
const close = col('close'), m = TA.macd(close);
const ours = { RSI: TA.rsi(close), EMA12: m.ema12, EMA26: m.ema26, DIF: m.dif, DEA: m.dea, HIST: m.hist };
console.log('K 棒數', rows.length);
for (const [name, a] of Object.entries(ours)) {
  const d = col('TV_' + name).map((v, i) => v == null || a[i] == null ? null : Math.abs(v - a[i]));
  const max = x => { const n = x.filter(v => v != null); return n.length ? Math.max(...n) : NaN; };
  console.log(name, '全期最大誤差', max(d), '最後50根', max(d.slice(-50)), max(d.slice(-50)) < 1e-8 ? '通過' : '未通過');
}
