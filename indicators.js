// 指標計算：網頁與 Node 腳本共用；全程不做四捨五入
(() => {
  const sma = (a, n) => a.map((_, i) => i < n - 1 ? null : a.slice(i - n + 1, i + 1).reduce((s, v) => s + v, 0) / n);
  // 前 n 筆有效值的 SMA 作為初始值；略過前段 null
  const smooth = (a, n, k) => {
    let prev = null, sum = 0, count = 0;
    return a.map(v => {
      if (v == null) return null;
      if (prev == null) { sum += v; if (++count < n) return null; return (prev = sum / n); }
      return (prev = prev + (v - prev) * k);
    });
  };
  const ema = (a, n) => smooth(a, n, 2 / (n + 1));
  const rma = (a, n) => smooth(a, n, 1 / n);
  const rsi = (c, n = 14) => {
    const up = rma(c.map((v, i) => i ? Math.max(v - c[i - 1], 0) : null), n);
    const down = rma(c.map((v, i) => i ? Math.max(c[i - 1] - v, 0) : null), n);
    return c.map((_, i) => up[i] == null ? null : down[i] === 0 ? 100 : up[i] === 0 ? 0 : 100 - 100 / (1 + up[i] / down[i]));
  };
  const diff = (a, b) => a.map((v, i) => v == null || b[i] == null ? null : v - b[i]);
  function macd(c) {
    const ema12 = ema(c, 12), ema26 = ema(c, 26), dif = diff(ema12, ema26), dea = ema(dif, 9);
    return { ema12, ema26, dif, dea, hist: diff(dif, dea) };
  }
  // prev、cur 為前後兩根柱值
  function signal(prev, cur) {
    if (cur == null) return '資料不足';
    if (prev != null && prev <= 0 && cur > 0) return '金叉（最新）';
    if (prev != null && prev >= 0 && cur < 0) return '死叉（最新）';
    return cur > 0 ? '金叉' : cur < 0 ? '死叉' : '零值持平';
  }
  function analyze(c) {
    const ma5 = sma(c, 5), ma20 = sma(c, 20), ma60 = sma(c, 60), r = rsi(c), m = macd(c);
    const i = c.length - 1, p = c[i], a = ma5[i], b = ma20[i], q = ma60[i], x = r[i];
    const ok = q != null, bull = ok && a > b && b > q, bear = ok && a < b && b < q;
    const rating = !ok ? '資料不足'
      : (Math.max(a, b, q) - Math.min(a, b, q)) / p < 0.015 ? '均線糾結'
      : bull ? (x > 70 ? '高檔過熱' : p > b ? '強勢多頭' : '多頭拉回')
      : bear ? (x < 30 ? '低檔超賣' : '空頭排列')
      : p > q ? '偏多整理' : '偏空整理';
    const recent = c.slice(-20);
    return {
      ma5, ma20, ma60, rsi: r, ...m, rating, price: p,
      change: i ? (p / c[i - 1] - 1) * 100 : null,
      points: i ? p - c[i - 1] : null,
      order: !ok ? '資料不足' : bull ? '多頭' : bear ? '空頭' : '糾結／整理',
      bias: ok ? (p / q - 1) * 100 : null,
      rsiNow: x,
      macd: signal(m.hist[i - 1], m.hist[i]),
      support: Math.min(...recent), resistance: Math.max(...recent)
    };
  }
  globalThis.TA = { analyze, rsi, ema, macd, signal };
})();
