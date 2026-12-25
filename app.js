// 行情檔與內嵌範例只供大盤總覽使用，自選標的由使用者加入。
const META = {
  TAIEX: ['台股加權指數', 'TW', 23000], SPX: ['標普 500', 'US', 6000], NDX: ['那斯達克指數', 'US', 19500]
};
const INDEXES = ['TAIEX', 'SPX', 'NDX'];

function demoData() {
  let seed = 42;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const dates = [];
  for (let d = new Date(Date.UTC(2026, 0, 1)); dates.length < 130; d.setUTCDate(d.getUTCDate() + 1))
    if (d.getUTCDay() % 6) dates.push(d.toISOString().slice(0, 10));
  const symbols = {};
  for (const key of INDEXES) {
    let p = META[key][2];
    symbols[key] = { dates, close: dates.map(() => (p *= 1 + (rand() - 0.48) * 0.02)) };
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
  return '24H 即時（UTC 日線）' + (s.quote ? '，最新報價 ' + taipei(s.quote.time) + '（台灣時間）' : '，暫無即時報價，顯示收盤日 ' + s.dates.at(-1) + flag);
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
const INDEX_CODES = new Set([...INDEXES, '^TWII', '^GSPC', '^IXIC']);
const CRYPTO = new Map([
  ['BTC', 'BTC-USD'], ['ETH', 'ETH-USD'], ['SOL', 'SOL-USD'], ['XRP', 'XRP-USD']
]);
const CRYPTO_PAIRS = new Set(CRYPTO.values());
const series = {}, results = {}, errors = {};
const shortcuts = document.querySelectorAll('#quick button[data-code]');
const pending = new Map();
let custom = [];
let actionId = 0;

// 手動輸入、快捷按鈕及已儲存的代號一律使用相同的 Yahoo 代號。
function normalize(text) {
  if (typeof text !== 'string') return null;
  const s = text.trim().toUpperCase();
  if (!/^[A-Z0-9^][A-Z0-9.\-]{0,14}$/.test(s)) return null;
  if (CRYPTO.has(s)) return CRYPTO.get(s);
  if (/^\d+$/.test(s) || /^\d{4,6}[A-Z]$/.test(s)) return s.length <= 12 ? s + '.TW' : null;
  return s;
}

function candidates(text) {
  const first = normalize(text);
  if (!first) return [];
  // 明確指定 .TW、.TWO 的查詢只使用該後綴。純數字保留前導零。
  return /^\d+$/.test(text.trim()) ? [first, text.trim() + '.TWO'] : [first];
}

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify(custom));
    $('storage-note').hidden = true;
  } catch (e) {
    $('storage-note').hidden = false;
    console.warn('無法儲存自選清單', e);
  }
}

function restore() {
  try {
    const list = JSON.parse(localStorage.getItem(STORE) || '[]');
    if (!Array.isArray(list)) return [];
    return [...new Set(list.map(normalize).filter(k => k && !INDEX_CODES.has(k)))];
  } catch (e) {
    console.warn('無法讀取自選清單', e);
    return [];
  }
}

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
  const is24h = CRYPTO_PAIRS.has(symbol) || meta.instrumentType === 'CRYPTOCURRENCY' ||
    (!meta.instrumentType && /-USD$/.test(symbol));
  const tz = is24h ? 'UTC' : meta.exchangeTimezoneName || (/\.TWO?$/.test(symbol) ? 'Asia/Taipei' : 'America/New_York');
  const validCloses = closes.map((c, i) =>
    Number.isFinite(timestamps[i]) && timestamps[i] > 0 && timestamps[i] < 8640000000000 ? c : null);
  const h = MT.clean(timestamps, validCloses, tz, new Date());
  if (!h.close.length) throw new QuoteError('尚無已收盤日線');
  const latest = MT.quoteOf(meta);
  if (!is24h && latest?.price > 0 && Number.isFinite(latest.time)) {
    const mDay = new Date(latest.time * 1000).toLocaleString('sv-SE', { timeZone: tz }).slice(0, 10);
    const nowStr = new Date().toLocaleString('sv-SE', { timeZone: tz });
    const isClosed = mDay < nowStr.slice(0, 10) || (/\.TWO?$/.test(symbol) ? nowStr.slice(11, 16) >= '13:30' : nowStr.slice(11, 16) >= '16:00');
    if (mDay > h.dates.at(-1) && isClosed) { h.dates.push(mDay); h.close.push(latest.price); }
  }

  const quote = is24h ? latest : null;
  const validQuote = quote && quote.price > 0 && Number.isFinite(quote.time) &&
    quote.time > 0 && quote.time < 8640000000000;
  return { ...h, is24h, quote: validQuote ? quote : null };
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

// 相同代號若正在還原或新增，就共用這次請求。不同標的可分別載入。
function requestQuote(symbol, progress) {
  if (pending.has(symbol)) return pending.get(symbol);
  const task = fetchRemote(symbol, progress).finally(() => {
    pending.delete(symbol);
    updateShortcuts();
  });
  pending.set(symbol, task);
  updateShortcuts();
  return task;
}

function updateShortcuts() {
  for (const button of shortcuts) {
    const code = button.dataset.code, choices = candidates(code);
    const key = choices.find(k => custom.includes(k));
    const busy = choices.some(k => pending.has(k));
    const ready = Boolean(key && results[key]);
    button.disabled = busy;
    button.classList.toggle('added', ready);
    button.textContent = (busy ? '… ' : ready ? '✓ ' : '+ ') + code;
    button.title = busy ? '載入中 ' + code : ready ? '查看 ' + key + ' 技術指標圖' :
      key ? '重新抓取 ' + key : '加入 ' + code;
    button.setAttribute('aria-label', button.title);
  }
}

function paint(selected = $('symbol').value) {
  $('overview').innerHTML = INDEXES.map(k => {
    const t = results[k], [name, market] = META[k];
    if (!t) return `<article class="card"><h2>${name}</h2><p>暫無資料</p></article>`;
    return `<article class="card"><h2>${name}</h2><strong>${fmt(t.price)}</strong>
      <p class="${color(t.change, market)}">${t.points > 0 ? '+' : ''}${fmt(t.points)}（${pct(t.change)}）</p>
      <span class="badge">${t.rating}</span> <small>${stamp(series[k])}</small></article>`;
  }).join('');
  $('watch').innerHTML = custom.length === 0
    ? '<tr><td colspan="8" class="watch-empty">尚未加入觀察股，請在上方輸入代號或點選快捷按鈕加入。</td></tr>'
    : custom.map(k => {
      const t = results[k], del = ` <button type="button" class="del" data-del="${k}" aria-label="刪除 ${k}">刪除</button>`;
      if (!t) return `<tr><td>${k}${del}</td><td colspan="7">${errors[k] ?? '載入中'}</td></tr>`;
      return `<tr><td>${k}${del}<small>${stamp(series[k])}</small></td><td class="${color(t.change, META[k][1])}">${fmt(t.price)}</td><td>${t.order}</td><td>${pct(t.bias)}</td>
        <td>${rsiText(t.rsiNow)}</td><td>${t.macd}</td><td>${fmt(t.support)}</td><td>${fmt(t.resistance)}</td></tr>`;
    }).join('');
  updateShortcuts();
  const keys = [...INDEXES, ...custom];
  $('symbol').innerHTML = keys.map(k => `<option value="${k}">${META[k][0]}</option>`).join('');
  const k = keys.includes(selected) ? selected : INDEXES[0];
  $('symbol').value = k;
  render(k, series[k], results[k]);
}

function put(symbol, data) {
  META[symbol] = [symbol, /\.TWO?$/.test(symbol) ? 'TW' : 'US'];
  series[symbol] = data;
  delete errors[symbol];
  compute(symbol);
}

// 兩個入口都走這裡。多個查詢先後完成時，只讓最近的操作切換圖表。
async function add(text) {
  const id = ++actionId;
  const tell = message => { if (id === actionId) $('message').textContent = message; };
  const choices = candidates(text);
  if (!choices.length) return tell('代號格式不正確');
  if (INDEX_CODES.has(choices[0])) return tell('此指數已在大盤總覽中');
  const existing = choices.find(k => custom.includes(k));
  if (existing && results[existing]) {
    paint(existing);
    return tell(existing + ' 已在清單中，已切換技術指標圖');
  }

  const progress = (key, n, route) => {
    tell('抓取中，' + key + '（' + n + '/' + PROXY_ROUTES.length + ' ' + route + '）');
  };
  // 已儲存的上櫃標的直接用 .TWO 重試，不必重新猜測市場。
  const targets = existing ? [existing] : choices;
  for (const symbol of targets) {
    let data;
    try {
      data = await requestQuote(symbol, progress);
    } catch (e) {
      if (existing && !custom.includes(existing)) return;
      if (e.kind === 'missing' && targets.length === 2) {
        if (symbol === targets[0]) continue;
        return tell(text.trim() + ' 上市與上櫃均查無行情');
      }
      const detail = e instanceof QuoteError ? e.message : '請稍後再試';
      if (existing) { errors[existing] = '抓取失敗（' + detail + '）'; paint(); }
      return tell(symbol + ' 抓取失敗（' + detail + '）');
    }
    // 還原或重試時使用者若已刪除這一筆，延遲回應不能把它加回去。
    if (existing && !custom.includes(existing)) return;
    put(symbol, data);
    const known = custom.includes(symbol);
    if (!known) { custom.push(symbol); save(); }
    paint(id === actionId ? symbol : undefined);
    return tell((known ? '已更新 ' : '已新增 ') + symbol + '，已切換技術指標圖');
  }
}

async function submitCode(text) {
  try {
    await add(text);
  } catch (e) {
    console.warn('新增觀察股失敗', e);
    $('message').textContent = '新增失敗，請重新整理後再試';
  }
}

$('add').onsubmit = async e => {
  e.preventDefault();
  const button = $('add-button');
  if (button.disabled) return;
  button.disabled = true;
  try { await submitCode($('code').value); }
  finally { button.disabled = false; }
};
for (const button of shortcuts) {
  button.onclick = () => submitCode(button.dataset.code);
}

$('watch').onclick = e => {
  const k = e.target.dataset.del;
  if (!custom.includes(k)) return;
  actionId++;
  custom = custom.filter(x => x !== k);
  delete META[k]; delete series[k]; delete results[k]; delete errors[k];
  save();
  paint();
  $('message').textContent = '已刪除 ' + k;
};
$('symbol').onchange = () => {
  actionId++;
  $('message').textContent = '';
  const k = $('symbol').value;
  render(k, series[k], results[k]);
};

// 不等大盤資料下載。自選只從這個瀏覽器的清單還原，每一筆獨立取得行情。
custom = restore();
for (const k of custom) META[k] = [k, /\.TWO?$/.test(k) ? 'TW' : 'US'];
paint();
custom.forEach(async k => {
  try {
    const data = await requestQuote(k);
    if (custom.includes(k)) put(k, data);
  } catch (e) {
    const detail = e instanceof QuoteError ? e.message : '請稍後再試';
    if (custom.includes(k)) errors[k] = '抓取失敗（' + detail + '），請重新加入以重試';
  }
  if (custom.includes(k)) paint();
});

// 即使行情檔含有舊的自選資料，也只讀取三個大盤指數。
loadData().then(data => {
  const source = data?.source || '本機行情檔';
  const demo = source.includes('模擬');
  for (const k of INDEXES) {
    try {
      const s = prepare(data?.symbols?.[k], data?.dates);
      if (s) { series[k] = { ...s, demo, is24h: false }; compute(k); }
    } catch (e) { console.warn(k, e); }
  }
  $('source').textContent = '大盤資料來源：' + source + (data?.updatedAt ? '，資料查詢時間 ' +
    new Date(data.updatedAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' }) : '');
  paint();
}).catch(e => { $('source').textContent = '大盤資料讀取失敗：' + e.message; });
