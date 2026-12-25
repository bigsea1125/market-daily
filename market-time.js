// 交易日判斷：網頁與 Node 腳本共用
(() => {
  const TW = 'Asia/Taipei', NY = 'America/New_York';
  function local(date, tz) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(date).map(x => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, minutes: +p.hour * 60 + +p.minute };
  }
  // 美股提前收盤：感恩節隔天、週一至週四的 12/24 與 7/3
  function earlyClose(date) {
    const d = new Date(date + 'T12:00:00Z'), wd = d.getUTCDay(), md = date.slice(5);
    if (md === '12-24' || md === '07-03') return wd >= 1 && wd <= 4;
    return date.slice(5, 7) === '11' && wd === 5 && d.getUTCDate() >= 23 && d.getUTCDate() <= 29;
  }
  function isClosed(date, tz, now) {
    const n = local(now, tz);
    if (date !== n.date) return date < n.date;
    // 僅台股、美股在當日收盤後採計；加密貨幣與其他市場隔日才採計
    if (tz !== TW && tz !== NY) return false;
    return n.minutes >= (tz === TW ? 840 : earlyClose(date) ? 795 : 975);
  }
  // 日期取交易所當地的交易日（台、美股換算台灣時間的開盤日相同）
  function clean(timestamps, closes, tz, now) {
    const map = new Map();
    timestamps.forEach((t, i) => {
      const c = closes[i];
      if (!Number.isFinite(c) || c <= 0) return;
      const date = local(new Date(t * 1000), tz).date;
      if (isClosed(date, tz, now)) map.set(date, c);
    });
    const dates = [...map.keys()].sort();
    return { dates, close: dates.map(d => map.get(d)) };
  }
  const quoteOf = meta => Number.isFinite(meta?.regularMarketPrice) && meta.regularMarketTime
    ? { price: meta.regularMarketPrice, time: meta.regularMarketTime } : null;
  globalThis.MT = { local, earlyClose, isClosed, clean, quoteOf };
})();
