const META = {
  TAIEX: ['台股加權指數', 'TW', 23000], SPX: ['標普 500', 'US', 6000], NDX: ['那斯達克指數', 'US', 19500],
  '0050': ['0050', 'TW', 52], VOO: ['VOO', 'US', 550], QQQM: ['QQQM', 'US', 215], BTC: ['BTC', 'US', 90000]
};
const INDEXES = ['TAIEX', 'SPX', 'NDX'], WATCH = ['0050', 'VOO', 'QQQM', 'BTC'];

// 內嵌備援：僅在從未抓到真實資料時使用，固定亂數模擬
function demoData() {
  let seed = 42;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const dates = [];
  for (let d = new Date(Date.UTC(2026, 0, 1)); dates.length < 130; d.setUTCDate(d.getUTCDate() + 1))
    if (d.getUTCDay() % 6) dates.push(d.toISOString().slice(0, 10));
  const symbols = {};
  for (const [key, [, , base]] of Object.entries(META)) {
    let p = base;
    symbols[key] = { dates, close: dates.map(() => (p *= 1 + (rand() - 0.48) * (key === 'BTC' ? 0.05 : 0.02))) };
  }
  return { source: '內嵌模擬資料（非真實行情）', symbols };
}

async function loadData() {
  if (window.MARKET_DATA) return window.MARKET_DATA;
  if (location.protocol !== 'file:') {
    try {
      const res = await fetch('data/market-data.json', { cache: 'no-store' });
      if (res.ok) return await res.json();
    } catch (e) { console.warn(e); }
  }
  return demoData();
}

const $ = id => document.getElementById(id);
const fmt = v => v == null ? '無資料' : v.toLocaleString('zh-TW', { maximumFractionDigits: 2 });
const pct = v => v == null ? '無資料' : (v > 0 ? '+' : '') + v.toFixed(2) + '%';
const color = (v, market) => v == null ? '' : (v >= 0) === (market === 'TW') ? 'red' : 'green';
const rsiText = v => v == null ? '無資料' : v.toFixed(1) + (v > 70 ? ' 超買' : v < 30 ? ' 超賣' : '');
const stamp = (s) => '收盤日 ' + s.dates.at(-1) + (s.stale ? '（沿用快取）' : '');

// 成對過濾無效資料，單一標的壞掉不影響其他
function prepare(raw, sharedDates) {
  const dates = raw?.dates ?? sharedDates ?? [], close = [], days = [];
  (raw?.close ?? []).forEach((c, i) => {
    if (Number.isFinite(c) && c > 0 && dates[i]) { close.push(c); days.push(dates[i]); }
  });
  return close.length ? { dates: days, close, stale: raw.stale } : null;
}

function diagnose(s, t) {
  return `${stamp(s)}。目前評級「${t.rating}」，均線排列為${t.order}。` +
    (t.bias == null ? '' : `距季線 ${pct(t.bias)}${Math.abs(t.bias) > 10 ? '，乖離偏大，追價風險高' : ''}。`) +
    `RSI ${rsiText(t.rsiNow)}，MACD ${t.macd}。近 20 日收盤區間 ${fmt(t.support)} 至 ${fmt(t.resistance)}。`;
}

let charts = [];
function draw(id, labels, datasets, y = {}) {
  charts.push(new Chart($(id), {
    data: { labels, datasets },
    options: {
      maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      elements: { point: { radius: 0 }, line: { borderWidth: 1.8 } },
      scales: { x: { ticks: { maxTicksLimit: 6 } }, y: { ...y, afterFit: s => (s.width = 64) } },
      plugins: { tooltip: { callbacks: { label: c => c.dataset.label + '：' + fmt(c.parsed.y) } } }
    }
  }));
}

function render(key, s, t) {
  charts.forEach(c => c.destroy());
  charts = [];
  if (!s) { $('diagnosis').textContent = '暫無資料'; return; }
  $('diagnosis').textContent = diagnose(s, t);
  if (!window.Chart) { $('diagnosis').textContent += '（圖表套件載入失敗，請確認網路）'; return; }
  const last60 = a => a.slice(-60), labels = last60(s.dates).map(d => d.slice(5));
  const line = (label, data, c) => ({ type: 'line', label, data: last60(data), borderColor: c, backgroundColor: c });
  Chart.defaults.color = '#8d9db5';
  Chart.defaults.borderColor = '#26364d';
  const ma60 = line('MA60', t.ma60, '#c38bff');
  if (ma60.data.filter(v => v != null).length < 2) ma60.pointRadius = 4;
  draw('price', labels, [line('收盤', s.close, '#e4ebf5'), line('MA5', t.ma5, '#f2b84b'), line('MA20', t.ma20, '#4db5ff'), ma60]);
  draw('rsi', labels, [line('RSI(14)', t.rsi, '#4db5ff')], { min: 0, max: 100, ticks: { stepSize: 30 } });
  const up = META[key][1] === 'TW' ? '#ff5d67' : '#2ecc8f', down = up === '#ff5d67' ? '#2ecc8f' : '#ff5d67';
  draw('macd', labels, [
    line('DIF', t.dif, '#f2b84b'), line('Signal', t.dea, '#4db5ff'),
    { type: 'bar', label: 'MACD 柱', data: last60(t.hist), backgroundColor: last60(t.hist).map(v => v >= 0 ? up : down) }
  ]);
}

loadData().then(data => {
  const series = {}, results = {};
  for (const k of Object.keys(META)) {
    try {
      series[k] = prepare(data.symbols?.[k], data.dates);
      if (series[k]) results[k] = TA.analyze(series[k].close);
    } catch (e) { console.warn(k, e); series[k] = null; }
  }
  $('source').textContent = '資料來源：' + data.source + (data.updatedAt ? '，資料查詢時間 ' + new Date(data.updatedAt).toLocaleString('zh-TW') : '');
  $('overview').innerHTML = INDEXES.map(k => {
    const t = results[k], [name, market] = META[k];
    if (!t) return `<article class="card"><h2>${name}</h2><p>暫無資料</p></article>`;
    return `<article class="card"><h2>${name}</h2><strong>${fmt(t.price)}</strong>
      <p class="${color(t.change, market)}">${t.points > 0 ? '+' : ''}${fmt(t.points)}（${pct(t.change)}）</p>
      <span class="badge">${t.rating}</span> <small>${stamp(series[k])}</small></article>`;
  }).join('');
  $('watch').innerHTML = WATCH.map(k => {
    const t = results[k], market = META[k][1];
    if (!t) return `<tr><td>${k}</td><td colspan="7">暫無資料</td></tr>`;
    return `<tr><td>${k}<br><small>${stamp(series[k])}</small></td><td class="${color(t.change, market)}">${fmt(t.price)}</td><td>${t.order}</td><td>${pct(t.bias)}</td>
      <td>${rsiText(t.rsiNow)}</td><td>${t.macd}</td><td>${fmt(t.support)}</td><td>${fmt(t.resistance)}</td></tr>`;
  }).join('');
  $('symbol').innerHTML = Object.keys(META).map(k => `<option value="${k}">${META[k][0]}</option>`).join('');
  const show = () => { const k = $('symbol').value; render(k, series[k], results[k]); };
  $('symbol').onchange = show;
  show();
}).catch(e => { $('source').textContent = '資料讀取失敗：' + e.message; });
