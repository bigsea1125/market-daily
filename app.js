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
const taipei = t => new Date(t * 1000).toLocaleString('sv-SE', { timeZone: 'Asia/Taipei' }).slice(0, 16);
function stamp(s) {
  const flag = s.demo ? '（模擬資料，非實際交易日）' : s.stale ? '（沿用快取）' : '';
  if (!s.is24h) return '收盤日 ' + s.dates.at(-1) + flag;
  return '24H 即時（UTC 日線）' + (s.quote ? '，最新報價 ' + taipei(s.quote.time) + '（台灣時間）' : '，日線 ' + s.dates.at(-1) + flag);
}

// 成對過濾無效資料，單一標的壞掉不影響其他
function prepare(raw, sharedDates) {
  const dates = raw?.dates ?? sharedDates ?? [], close = [], days = [];
  (raw?.close ?? []).forEach((c, i) => {
    if (Number.isFinite(c) && c > 0 && dates[i]) { close.push(c); days.push(dates[i]); }
  });
  return close.length ? { dates: days, close, stale: raw.stale, quote: raw.quote } : null;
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

// 追加觀察股
const STORE = 'market-daily:custom';
const PROXY = u => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u);
const BUILTIN = ['0050.TW', 'VOO', 'QQQM', 'BTC-USD', '^TWII', '^GSPC', '^IXIC'];
const series = {}, results = {}, errors = {};
let custom = [];

function normalize(text) {
  const s = String(text).trim().toUpperCase();
  if (!/^[A-Z0-9^][A-Z0-9.\-]{0,14}$/.test(s)) return null;
  return /^\d{4,6}[A-Z]?$/.test(s) ? s + '.TW' : s;
}
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(custom)); } catch (e) { console.warn(e); } };
const restore = () => { try { return JSON.parse(localStorage.getItem(STORE) || '[]').map(normalize).filter(Boolean); } catch { return []; } };

async function fetchRemote(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=2y&interval=1d`;
  const res = await fetch(PROXY(url), { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const r = (await res.json())?.chart?.result?.[0];
  if (!r) throw new Error('查無資料');
  const is24h = r.meta.instrumentType === 'CRYPTOCURRENCY';
  const h = MT.clean(r.timestamp ?? [], r.indicators?.quote?.[0]?.close ?? [], is24h ? 'UTC' : r.meta.exchangeTimezoneName, new Date());
  if (!h.close.length) throw new Error('查無資料');
  return { ...h, is24h, quote: is24h ? MT.quoteOf(r.meta) : null };
}

// 指標用完整日線；24H 標的的現價與漲跌改用最新報價
function compute(key) {
  const s = series[key], t = TA.analyze(s.close);
  if (s.is24h && s.quote) {
    const prev = s.close.at(-1);
    Object.assign(t, { price: s.quote.price, points: s.quote.price - prev, change: (s.quote.price / prev - 1) * 100 });
  }
  results[key] = t;
}

function paint(selected = $('symbol').value) {
  $('overview').innerHTML = INDEXES.map(k => {
    const t = results[k], [name, market] = META[k];
    if (!t) return `<article class="card"><h2>${name}</h2><p>暫無資料</p></article>`;
    return `<article class="card"><h2>${name}</h2><strong>${fmt(t.price)}</strong>
      <p class="${color(t.change, market)}">${t.points > 0 ? '+' : ''}${fmt(t.points)}（${pct(t.change)}）</p>
      <span class="badge">${t.rating}</span> <small>${stamp(series[k])}</small></article>`;
  }).join('');
  $('watch').innerHTML = [...WATCH, ...custom].map(k => {
    const t = results[k], del = custom.includes(k) ? ` <button type="button" class="del" data-del="${k}">刪除</button>` : '';
    if (!t) return `<tr><td>${k}${del}</td><td colspan="7">${errors[k] ?? (custom.includes(k) ? '載入中' : '暫無資料')}</td></tr>`;
    return `<tr><td>${k}${del}<small>${stamp(series[k])}</small></td><td class="${color(t.change, META[k][1])}">${fmt(t.price)}</td><td>${t.order}</td><td>${pct(t.bias)}</td>
      <td>${rsiText(t.rsiNow)}</td><td>${t.macd}</td><td>${fmt(t.support)}</td><td>${fmt(t.resistance)}</td></tr>`;
  }).join('');
  $('symbol').innerHTML = Object.keys(META).map(k => `<option value="${k}">${META[k][0]}</option>`).join('');
  if (META[selected]) $('symbol').value = selected;
  const k = $('symbol').value;
  render(k, series[k], results[k]);
}

function put(symbol, data) {
  META[symbol] = [symbol, /\.TWO?$/.test(symbol) ? 'TW' : 'US'];
  series[symbol] = data;
  delete errors[symbol];
  compute(symbol);
}

async function add(text) {
  let symbol = normalize(text);
  if (!symbol) return '代號格式不正確';
  if (BUILTIN.includes(symbol) || custom.includes(symbol)) return symbol + ' 已在清單中';
  let data;
  try { data = await fetchRemote(symbol); }
  catch (e) {
    // 台股代號在上市查不到時，改查上櫃
    if (!(/^\d/.test(symbol) && symbol.endsWith('.TW') && e.message === 'HTTP 404')) return `${symbol} 抓取失敗（${e.message}）`;
    symbol += 'O';
    try { data = await fetchRemote(symbol); } catch (e2) { return `${symbol} 抓取失敗（${e2.message}）`; }
  }
  if (custom.includes(symbol)) return symbol + ' 已在清單中';
  custom.push(symbol); save(); put(symbol, data); paint(symbol);
  return '已新增 ' + symbol;
}

$('add').onsubmit = async e => {
  e.preventDefault();
  const button = e.target.querySelector('button');
  button.disabled = true;
  $('message').textContent = '抓取中';
  $('message').textContent = await add($('code').value);
  button.disabled = false;
};
$('watch').onclick = e => {
  const k = e.target.dataset.del;
  if (!k) return;
  custom = custom.filter(x => x !== k);
  delete META[k]; delete series[k]; delete results[k]; delete errors[k];
  save(); paint();
};
$('symbol').onchange = () => { const k = $('symbol').value; render(k, series[k], results[k]); };

loadData().then(data => {
  const demo = data.source.includes('模擬');
  for (const k of Object.keys(META)) {
    try {
      const s = prepare(data.symbols?.[k], data.dates);
      if (s) { series[k] = { ...s, demo, is24h: k === 'BTC' }; compute(k); }
    } catch (e) { console.warn(k, e); }
  }
  $('source').textContent = '資料來源：' + data.source + (data.updatedAt ? '，資料查詢時間 ' + new Date(data.updatedAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' }) : '');
  custom = restore();
  custom.forEach(k => (META[k] = [k, /\.TWO?$/.test(k) ? 'TW' : 'US']));
  paint();
  // BTC 開啟網頁時再抓一次最新報價；失敗就維持檔案資料
  fetchRemote('BTC-USD').then(d => { series.BTC = d; compute('BTC'); paint(); }).catch(e => console.warn('BTC', e));
  custom.forEach(async k => {
    try {
      const d = await fetchRemote(k);
      if (custom.includes(k)) put(k, d);
    } catch (e) { if (custom.includes(k)) errors[k] = `抓取失敗（${e.message}），請稍後重新整理`; }
    paint();
  });
}).catch(e => { $('source').textContent = '資料讀取失敗：' + e.message; });
