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
// GitHub Pages 直接使用 HTTPS 代理。每個標的依序請求，成功即停止。
const PROXY_TIMEOUT_MS = 6000;
const PROXY_ROUTES = [
  { name: 'AllOrigins', prefix: 'https://api.allorigins.win/get?url=', wrapped: true },
  { name: 'CorsProxy.io', prefix: 'https://corsproxy.io?' },
  { name: 'CORS.dev', prefix: 'https://proxy.cors.dev/?url=' }
];
const BUILTIN = ['0050.TW', 'VOO', 'QQQM', 'BTC-USD', '^TWII', '^GSPC', '^IXIC'];
const series = {}, results = {}, errors = {};
let custom = [];

function normalize(text) {
  const s = String(text).trim().toUpperCase();
  if (!/^[A-Z0-9^][A-Z0-9.\-]{0,14}$/.test(s)) return null;
  return /^\d+$/.test(s) || /^\d{4,6}[A-Z]$/.test(s) ? s + '.TW' : s;
}
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(custom)); } catch (e) { console.warn(e); } };
const restore = () => { try { return JSON.parse(localStorage.getItem(STORE) || '[]').map(normalize).filter(Boolean); } catch { return []; } };

// 只顯示程式產生的錯誤訊息。代理回傳的 HTML、診斷文字都不放進頁面。
class QuoteError extends Error {
  constructor(message, kind = 'proxy') {
    super(message);
    this.kind = kind;
  }
}

function decodeChart(payload, symbol) {
  const chart = payload?.chart;
  if (!chart || typeof chart !== 'object') throw new QuoteError('回應格式不符');
  if (chart.error) {
    const reason = String(chart.error.code || '') + ' ' + String(chart.error.description || '');
    if (/not found|no data found|no data available|symbol may be delisted/i.test(reason))
      throw new QuoteError('查無行情', 'missing');
    throw new QuoteError('Yahoo 回應錯誤');
  }
  if (chart.result === null || (Array.isArray(chart.result) && !chart.result.length))
    throw new QuoteError('查無行情', 'missing');
  const r = chart.result?.[0];
  if (!r || typeof r !== 'object') throw new QuoteError('行情格式不符');
  const meta = r.meta || {};
  if (meta.symbol && String(meta.symbol).toUpperCase() !== symbol)
    throw new QuoteError('回傳代號不符');

  const timestamps = r.timestamp, closes = r.indicators?.quote?.[0]?.close;
  if ((Array.isArray(timestamps) && !timestamps.length) ||
      (Array.isArray(closes) && !closes.length) ||
      (meta.symbol && timestamps == null && closes == null))
    throw new QuoteError('查無日線', 'missing');
  if (!Array.isArray(timestamps) || !Array.isArray(closes) || timestamps.length !== closes.length)
    throw new QuoteError('日期與收盤價不完整');
  if (!closes.some(c => Number.isFinite(c) && c > 0))
    throw new QuoteError('查無有效收盤價', 'missing');

  // 維持原本 market-time.js 的去重、日期、時區與收盤判斷。
  const is24h = meta.instrumentType === 'CRYPTOCURRENCY' || (!meta.instrumentType && /-USD$/.test(symbol));
  const tz = is24h ? 'UTC' : meta.exchangeTimezoneName || (/\.TWO?$/.test(symbol) ? 'Asia/Taipei' : 'America/New_York');
  const validCloses = closes.map((c, i) =>
    Number.isFinite(timestamps[i]) && timestamps[i] > 0 && timestamps[i] < 8640000000000 ? c : null);
  const h = MT.clean(timestamps, validCloses, tz, new Date());
  if (!h.close.length) throw new QuoteError('尚無已收盤日線');
  return { ...h, is24h, quote: is24h ? MT.quoteOf(meta) : null };
}

async function readRoute(route, encodedUrl, symbol, signal) {
  const res = await fetch(route.prefix + encodedUrl, {
    signal, mode: 'cors', credentials: 'omit', redirect: 'error',
    referrerPolicy: 'no-referrer', cache: 'no-store'
  });
  if (!res.ok && res.status !== 404) {
    res.body?.cancel().catch(() => {});
    throw new QuoteError('HTTP ' + res.status);
  }

  let data;
  try { data = await res.json(); }
  catch {
    if (res.status === 404) throw new QuoteError('HTTP 404', 'http404');
    throw new QuoteError('非 JSON 回應');
  }
  if (route.wrapped) {
    const code = Number(data?.status?.http_code);
    if (code === 404) throw new QuoteError('Yahoo 查無代號', 'missing');
    if (code >= 400) throw new QuoteError('Yahoo HTTP ' + code);
    if (typeof data?.contents === 'string') {
      try { data = JSON.parse(data.contents); }
      catch { throw new QuoteError('AllOrigins 內容格式錯誤'); }
    }
  }
  if (!res.ok && !data?.chart?.error) throw new QuoteError('HTTP 404', 'http404');
  return decodeChart(data, symbol);
}

// 同一個 6 秒時限涵蓋連線與下載內容。換線前取消上一次請求並清理計時器。
async function tryRoute(route, encodedUrl, symbol) {
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new QuoteError('6 秒逾時'));
      controller.abort();
    }, PROXY_TIMEOUT_MS);
  });
  try {
    return await Promise.race([readRoute(route, encodedUrl, symbol, controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchRemote(symbol, onProgress) {
  const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=2y&interval=1d`;
  const encodedUrl = encodeURIComponent(yahooUrl);
  const attempts = [];
  for (const [index, route] of PROXY_ROUTES.entries()) {
    onProgress?.(symbol, index + 1, route.name);
    try {
      return await tryRoute(route, encodedUrl, symbol);
    } catch (err) {
      const failure = err instanceof QuoteError ? err : new QuoteError('連線失敗或跨域受阻');
      attempts.push(failure);
      console.warn('[行情]', symbol, route.name, failure.message);
    }
  }
  // 先試完同一代號的所有線路。有查無行情或 404 才嘗試上櫃，單純斷線不換後綴。
  if (attempts.some(e => e.kind === 'missing' || e.kind === 'http404'))
    throw new QuoteError('查無行情', 'missing');
  const detail = attempts.map((e, i) => PROXY_ROUTES[i].name + ' ' + e.message).join('、');
  throw new QuoteError('三條線路均失敗，' + detail);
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
  const input = String(text).trim().toUpperCase();
  const first = normalize(input);
  if (!first) return '代號格式不正確';
  // 純數字先查上市。明確輸入後綴時尊重原選擇。
  const numeric = /^\d+$/.test(input);
  const choices = numeric ? [first, input + '.TWO'] : [first];
  const existing = choices.find(k => BUILTIN.includes(k) || INDEXES.includes(k) || WATCH.includes(k) || custom.includes(k));
  if (existing && !errors[existing]) return existing + ' 已在清單中';

  const progress = (key, n, route) => {
    $('message').textContent = `抓取中，${key}（${n}/${PROXY_ROUTES.length} ${route}）`;
  };
  for (const symbol of choices) {
    let data;
    try { data = await fetchRemote(symbol, progress); }
    catch (e) {
      if (e.kind === 'missing' && numeric && symbol === first) continue;
      if (e.kind === 'missing' && numeric) return input + ' 上市與上櫃均查無行情';
      return `${symbol} 抓取失敗（${e.message}）`;
    }
    // 完成資料解析後才記錄查到的實際代號，避免留下失敗或重複的觀察股。
    const known = custom.includes(symbol);
    if (!known) { custom.push(symbol); save(); }
    put(symbol, data);
    paint(symbol);
    return (known ? '已更新 ' : '已新增 ') + symbol;
  }
}

$('add').onsubmit = async e => {
  e.preventDefault();
  const button = e.target.querySelector('button');
  if (button.disabled) return;
  button.disabled = true;
  $('message').textContent = '抓取中';
  try { $('message').textContent = await add($('code').value); }
  catch (err) {
    console.warn('新增觀察股失敗', err);
    $('message').textContent = '新增失敗，請重新整理後再試';
  } finally { button.disabled = false; }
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
