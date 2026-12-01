import { SYMBOLS, BY_ID, TIMEFRAMES, TF, DEFAULT_WATCHLIST } from './symbols.js?v=6';
import { history, older, subscribeBars, subscribeQuote, getTdKey, setTdKey, sourceLabel, bucket } from './data.js?v=6';
import { DrawingLayer, TOOLS } from './drawings.js?v=6';
import { Alerts, CONDS, beep, unlockAudio, askNotify, notify } from './alerts.js?v=6';

const LW = window.LightweightCharts;
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

// ---- state ---------------------------------------------------------------------------------
const state = Object.assign({ sym: 'XAUUSD', tf: '15m', type: 'candle', vol: true, magnet: false }, store.get('pc.state', {}));
if (!BY_ID[state.sym]) state.sym = 'XAUUSD';
if (!TF[state.tf]) state.tf = '15m';
let watchlist = store.get('pc.wl', DEFAULT_WATCHLIST).filter((id) => BY_ID[id]);
const saveState = () => store.set('pc.state', state);
const sym = () => BY_ID[state.sym];
const fmt = (p, dp = sym().dp) => (Number.isFinite(p) ? p.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp }) : '—');
const fmtChg = (c) => (Number.isFinite(c) ? `${c >= 0 ? '+' : ''}${c.toFixed(2)}%` : '—');

// ---- icons ------------------------------------------------------------------------------------
const I = (d, extra = '') => `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const ICON = {
  cursor: I('<path d="M5 3l14 8-6 1.5L10 19z"/>'),
  trend: I('<path d="M4 19L20 5"/><circle cx="4" cy="19" r="1.8" fill="currentColor"/><circle cx="20" cy="5" r="1.8" fill="currentColor"/>'),
  ray: I('<path d="M4 19L21 4"/><circle cx="4" cy="19" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/>'),
  hline: I('<path d="M2 12h20"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/>'),
  hray: I('<path d="M6 12h16"/><circle cx="6" cy="12" r="1.8" fill="currentColor"/>'),
  vline: I('<path d="M12 2v20"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/>'),
  rect: I('<rect x="4" y="6" width="16" height="12" rx="1"/>'),
  fib: I('<path d="M3 5h18M3 10h18M3 14h18M3 19h18" stroke-dasharray="2 2"/><path d="M3 19L21 5"/>'),
  long: I('<path d="M4 4h16v8H4z" fill="rgba(38,166,154,.35)"/><path d="M4 12h16v8H4z" fill="rgba(239,83,80,.3)"/>'),
  short: I('<path d="M4 4h16v8H4z" fill="rgba(239,83,80,.3)"/><path d="M4 12h16v8H4z" fill="rgba(38,166,154,.35)"/>'),
  text: I('<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'),
  measure: I('<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>'),
  magnet: I('<path d="M6 3v8a6 6 0 0 0 12 0V3h-4v8a2 2 0 0 1-4 0V3z"/>'),
  eye: I('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  trash: I('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  star: I('<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>'),
  close: I('<path d="M6 6l12 12M18 6L6 18"/>'),
  bell: I('<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0"/>'),
  candle: I('<path d="M8 3v18M16 3v18"/><rect x="5.5" y="7" width="5" height="9" rx="1" fill="currentColor"/><rect x="13.5" y="6" width="5" height="7" rx="1"/>'),
  hollow: I('<path d="M8 3v18M16 3v18"/><rect x="5.5" y="7" width="5" height="9" rx="1"/><rect x="13.5" y="6" width="5" height="7" rx="1"/>'),
  bar: I('<path d="M8 4v16M5 8h3M8 16h3M16 4v16M13 13h3M16 7h3"/>'),
  line: I('<path d="M3 17l5-6 4 3 4-7 5 5"/>'),
  area: I('<path d="M3 17l5-6 4 3 4-7 5 5v8H3z" fill="rgba(212,167,58,.3)"/>'),
  ha: I('<path d="M8 3v18M16 3v18"/><rect x="5.5" y="5" width="5" height="10" rx="2.5" fill="currentColor"/><rect x="13.5" y="9" width="5" height="9" rx="2.5"/>'),
};
const TYPES = { candle: 'Candle', hollow: 'Candle hollow', bar: 'Bar', ha: 'Heikin Ashi', line: 'Garis', area: 'Area' };

// ---- chart -----------------------------------------------------------------------------------------
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const dtf = (o) => new Intl.DateTimeFormat('id-ID', { timeZone: tz, hour12: false, ...o });
const fDate = dtf({ weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
const fDay = dtf({ day: 'numeric', month: 'short' });
const fMon = dtf({ month: 'short' });
const fYear = dtf({ year: 'numeric' });
const fHM = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false });
const fFull = { format: (d) => `${fDate.format(d)} ${fHM.format(d)}` };

const host = $('#chart');
const chart = LW.createChart(host, {
  autoSize: true,
  layout: { background: { type: 'solid', color: '#0c0a09' }, textColor: '#a8a29e', fontSize: 11, fontFamily: 'system-ui, -apple-system, Roboto, sans-serif' },
  grid: { vertLines: { color: 'rgba(41,37,36,.55)' }, horzLines: { color: 'rgba(41,37,36,.55)' } },
  crosshair: {
    mode: LW.CrosshairMode.Normal,
    vertLine: { color: '#78716c', labelBackgroundColor: '#44403c', style: LW.LineStyle.Dashed },
    horzLine: { color: '#78716c', labelBackgroundColor: '#44403c', style: LW.LineStyle.Dashed },
  },
  rightPriceScale: { borderColor: '#292524', scaleMargins: { top: 0.14, bottom: 0.1 } },
  timeScale: {
    borderColor: '#292524', timeVisible: true, secondsVisible: false, rightOffset: 10, barSpacing: 8, minBarSpacing: 1,
    tickMarkFormatter: (t, type) => {
      const d = new Date(t * 1000);
      return type === 0 ? fYear.format(d) : type === 1 ? fMon.format(d) : type === 2 ? fDay.format(d) : fHM.format(d);
    },
  },
  localization: { locale: 'id-ID', timeFormatter: (t) => (TF[state.tf].sec >= 86400 ? fDate : fFull).format(new Date(t * 1000)) },
  kineticScroll: { touch: true, mouse: false },
});

let series = null;
const volSeries = chart.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.84, bottom: 0 }, visible: false });

let bars = [];
let haBars = [];
let loadToken = 0;
let unsubLive = () => {};
let loadingOlder = false;
let noMore = false;
let hovering = false;
let liveOk = false;

function makeSeries() {
  if (series) chart.removeSeries(series);
  const up = '#26a69a', down = '#ef5350';
  const t = state.type;
  if (t === 'candle' || t === 'ha') series = chart.addCandlestickSeries({ upColor: up, downColor: down, borderVisible: false, wickUpColor: up, wickDownColor: down });
  else if (t === 'hollow') series = chart.addCandlestickSeries({ upColor: 'rgba(0,0,0,0)', downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down });
  else if (t === 'bar') series = chart.addBarSeries({ upColor: up, downColor: down, thinBars: false });
  else if (t === 'line') series = chart.addLineSeries({ color: '#d4a73a', lineWidth: 2 });
  else series = chart.addAreaSeries({ lineColor: '#d4a73a', topColor: 'rgba(212,167,58,.32)', bottomColor: 'rgba(212,167,58,0)', lineWidth: 2 });
  const dp = sym().dp;
  series.applyOptions({ priceFormat: { type: 'price', precision: dp, minMove: 10 ** -dp }, priceLineColor: '#d4a73a', lastValueVisible: true });
  if (layer) layer.series = series;
  alertLines = [];
}

function haOf(b, prev) {
  const close = (b.open + b.high + b.low + b.close) / 4;
  const open = prev ? (prev.open + prev.close) / 2 : (b.open + b.close) / 2;
  return { time: b.time, open, high: Math.max(b.high, open, close), low: Math.min(b.low, open, close), close };
}
function point(b, i) {
  const t = state.type;
  if (t === 'line' || t === 'area') return { time: b.time, value: b.close };
  if (t === 'ha') return haBars[i];
  return { time: b.time, open: b.open, high: b.high, low: b.low, close: b.close };
}
const volPoint = (b) => ({ time: b.time, value: b.volume || 0, color: !b.volume ? 'rgba(0,0,0,0)' : b.close >= b.open ? 'rgba(38,166,154,.45)' : 'rgba(239,83,80,.45)' });

function setAll() {
  if (state.type === 'ha') { haBars = []; bars.forEach((b, i) => haBars.push(haOf(b, haBars[i - 1]))); }
  series.setData(bars.map(point));
  volSeries.setData(state.vol ? bars.map(volPoint) : []);
  layer.render();
}
function pushLast() {
  const i = bars.length - 1;
  const b = bars[i];
  if (state.type === 'ha') { haBars[i] = haOf(b, haBars[i - 1]); haBars.length = i + 1; }
  series.update(point(b, i));
  if (state.vol) volSeries.update(volPoint(b));
  if (!hovering) renderLegend();
  document.title = `${state.sym} ${fmt(b.close)} · Prestige Chart`;
  layer.render();
  paintCountdown();
}

// countdown to the candle close, under the last-price label (like TradingView)
const cd = document.createElement('div');
cd.className = 'countdown';
cd.hidden = true;
$('.chartwrap').appendChild(cd);
const two = (n) => String(n).padStart(2, '0');
function fmtLeft(s) {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (d) return `${d}d ${two(h)}:${two(m)}`;
  if (h) return `${two(h)}:${two(m)}:${two(sec)}`;
  return `${two(m)}:${two(sec)}`;
}
function paintCountdown() {
  const b = bars[bars.length - 1];
  if (!b || !series || !notice.hidden) { cd.hidden = true; return; }
  const sec = TF[state.tf].sec;
  const now = Date.now() / 1000;
  const left = Math.max(0, Math.floor(bucket(now, state.tf) + sec - now));
  const y = series.priceToCoordinate(b.close);
  const w = chart.priceScale('right').width();
  const h = host.clientHeight - chart.timeScale().height();
  if (y == null || w <= 0 || y < 0 || y > h - 20) { cd.hidden = true; return; }
  cd.hidden = false;
  cd.textContent = fmtLeft(left);
  cd.style.width = `${w}px`;
  cd.style.top = `${Math.round(y + 10)}px`;
}
setInterval(paintCountdown, 1000);

function onLive(u, token) {
  if (token !== loadToken || !bars.length) return;
  const last = bars[bars.length - 1];
  if (u.tick) {
    if (u.time > last.time) bars.push({ time: u.time, open: u.price, high: u.price, low: u.price, close: u.price, volume: 0 });
    else if (u.time === last.time) { last.high = Math.max(last.high, u.price); last.low = Math.min(last.low, u.price); last.close = u.price; }
    else return;
  } else if (u.merge) {
    // part of a 2m/3m bar built from 1m bars: widen the bar instead of replacing it
    if (u.time > last.time) bars.push({ time: u.time, open: u.open, high: u.high, low: u.low, close: u.close, volume: u.volume });
    else if (u.time === last.time) { last.high = Math.max(last.high, u.high); last.low = Math.min(last.low, u.low); last.close = u.close; }
    else return;
  } else {
    if (u.time < last.time) return;
    if (u.time === last.time) bars[bars.length - 1] = u; else bars.push(u);
  }
  if (!liveOk) { liveOk = true; renderLegend(); }
  pushLast();
}

// ---- legend -------------------------------------------------------------------------------------------
const legendEl = $('#legend');
const quotes = {};
function barAt(time) {
  let lo = 0, hi = bars.length - 1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (bars[m].time === time) return m; if (bars[m].time < time) lo = m + 1; else hi = m - 1; }
  return -1;
}
function renderLegend(i = bars.length - 1) {
  const s = sym();
  const b = bars[i];
  const prev = bars[i - 1];
  let ohlc = '';
  if (b) {
    const ch = prev ? b.close - prev.close : b.close - b.open;
    const pct = prev ? (ch / prev.close) * 100 : 0;
    const cls = ch >= 0 ? 'up' : 'down';
    ohlc = `<div class="ohlc"><span>O <b class="${cls}">${fmt(b.open)}</b></span><span>H <b class="${cls}">${fmt(b.high)}</b></span><span>L <b class="${cls}">${fmt(b.low)}</b></span><span>C <b class="${cls}">${fmt(b.close)}</b></span><span class="${cls}">${ch >= 0 ? '+' : ''}${fmt(ch)} (${fmtChg(pct)})</span></div>`;
  }
  legendEl.innerHTML = `<div class="t1">${esc(s.id)} <small>· ${TF[state.tf].label} · ${esc(s.name)}</small></div>${ohlc}<div class="src ${liveOk ? 'live' : 'off'}">${esc(sourceLabel(s))}</div>`;
}
chart.subscribeCrosshairMove((p) => {
  if (!p.time || !p.point) { if (hovering) { hovering = false; renderLegend(); } return; }
  const i = barAt(p.time);
  if (i < 0) return;
  hovering = true;
  renderLegend(i);
});

// ---- drawings ---------------------------------------------------------------------------------------------
let layer = null;
let alertLines = [];
layer = new DrawingLayer({
  chart, series: null, host,
  bars: () => bars,
  tfSec: () => TF[state.tf].sec,
  fmt: (p) => fmt(p),
  onChange: () => store.set(`pc.draw.${state.sym}`, layer.items),
  onSelect: (d) => renderSelbar(d),
  onToolEnd: () => renderTools(),
  askText: (initial, cb) => askText(initial, cb),
});
layer.magnet = state.magnet;
layer.onFrame = () => paintCountdown();

// ---- loading ----------------------------------------------------------------------------------------------------
const notice = $('#notice');
function showNotice(html) { notice.innerHTML = `<div class="card">${html}</div>`; notice.hidden = false; }
function hideNotice() { notice.hidden = true; notice.innerHTML = ''; }

async function load() {
  const token = ++loadToken;
  const s = sym();
  unsubLive();
  unsubLive = () => {};
  liveOk = false;
  noMore = false;
  bars = [];
  haBars = [];
  makeSeries();
  volSeries.setData([]);
  layer.load(store.get(`pc.draw.${s.id}`, []));
  renderLegend();
  renderHeader();
  refreshAlertLines();
  showNotice('<div style="display:grid;place-items:center;gap:10px"><div class="spinner"></div><p>Memuat data…</p></div>');
  try {
    const data = await history(s, state.tf);
    if (token !== loadToken) return;
    bars = data;
    makeSeries();
    setAll();
    refreshAlertLines();
    hideNotice();
    chart.timeScale().applyOptions({ rightOffset: 10 });
    const n = bars.length;
    const show = Math.max(40, Math.min(n, Math.round(host.clientWidth / 7)));
    chart.timeScale().setVisibleLogicalRange({ from: n - show, to: n + 8 });
    renderLegend();
    requestAnimationFrame(paintCountdown);
    document.title = `${s.id} ${fmt(bars[n - 1]?.close)} · Prestige Chart`;
    unsubLive = subscribeBars(s, state.tf, (u) => onLive(u, token));
    resubQuote(s.id);
  } catch (e) {
    if (token !== loadToken) return;
    showError(e);
  }
}

function showError(e) {
  if (e.kind === 'key') {
    showNotice(`<h3>API key Twelve Data dibutuhkan</h3>
      <p>Forex, indeks, dan saham memakai data Twelve Data. Daftar gratis (800 permintaan/hari), lalu tempel API key-nya di sini. Gold dan crypto tidak butuh key.</p>
      <input id="nkKey" placeholder="Tempel API key" autocomplete="off" spellcheck="false">
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn gold" id="nkSave">Simpan</button><a class="btn ghost" href="https://twelvedata.com/register" target="_blank" rel="noopener" style="color:inherit;text-decoration:none">Daftar gratis</a></div>`);
    $('#nkSave').onclick = () => { const v = $('#nkKey').value.trim(); if (v) { setTdKey(v); load(); } };
    return;
  }
  const msg = e.kind === 'limit' ? 'Batas Twelve Data tercapai (8 permintaan per menit). Tunggu sebentar lalu coba lagi.'
    : e.kind === 'plan' ? `Twelve Data menolak simbol ini: ${esc(e.message)}`
      : `Gagal memuat data (${esc(e.message || 'koneksi')}). Cek internetmu lalu coba lagi.`;
  showNotice(`<h3>Data belum bisa dimuat</h3><p>${msg}</p><div><button class="btn gold" id="nkRetry">Coba lagi</button></div>`);
  $('#nkRetry').onclick = () => load();
}

chart.timeScale().subscribeVisibleLogicalRangeChange((r) => {
  requestAnimationFrame(paintCountdown);
  if (!r || !bars.length) return;
  $('#toLast').hidden = r.to > bars.length - 2;
  if (r.from < 15 && !loadingOlder && !noMore) loadOlder();
});
async function loadOlder() {
  loadingOlder = true;
  const token = loadToken;
  try {
    const more = await older(sym(), state.tf, bars[0].time);
    if (token !== loadToken) return;
    const fresh = more.filter((b) => b.time < bars[0].time);
    if (!fresh.length) { noMore = true; return; }
    const range = chart.timeScale().getVisibleLogicalRange();
    bars = fresh.concat(bars);
    setAll();
    refreshAlertLines();
    if (range) chart.timeScale().setVisibleLogicalRange({ from: range.from + fresh.length, to: range.to + fresh.length });
  } catch {
    noMore = true;
    setTimeout(() => { noMore = false; }, 20000);
  } finally {
    loadingOlder = false;
  }
}
$('#toLast').onclick = () => chart.timeScale().scrollToRealTime();

// ---- header --------------------------------------------------------------------------------------------------------
function renderHeader() {
  $('#symName').textContent = state.sym;
  $('#tfLabel').textContent = TF[state.tf].label;
  $('#typeIcon').innerHTML = ICON[state.type];
  $('#tfs').innerHTML = TIMEFRAMES.map((t) => `<button data-tf="${t.id}" aria-pressed="${t.id === state.tf}">${t.label}</button>`).join('');
}
$('#tfs').addEventListener('click', (e) => { const b = e.target.closest('[data-tf]'); if (b) setTf(b.dataset.tf); });
function setTf(tf) { if (tf === state.tf) return; state.tf = tf; saveState(); load(); }
function setSym(id) { if (!BY_ID[id]) return; state.sym = id; saveState(); setView('chart'); load(); syncQuotes(); renderSide(); }
$('#symBtn').onclick = () => symbolSheet();
$('#tfBtn').onclick = () => tfSheet();
$('#typeBtn').onclick = () => typeSheet();
$('#alertBtn').onclick = () => alertSheet();
$('#setBtn').onclick = () => settingsSheet();
$('#undoBtn').onclick = () => { if (!layer.undo()) toast('Tidak ada yang bisa dibatalkan'); };

// ---- tools -------------------------------------------------------------------------------------------------------------
const TOOL_ORDER = ['cursor', 'trend', 'ray', 'hline', 'hray', 'vline', 'rect', 'fib', 'long', 'short', 'text', 'measure'];
function renderTools() {
  const t = layer.tool;
  $('#tools').innerHTML = TOOL_ORDER.map((id) => `<button data-tool="${id}" title="${id === 'cursor' ? 'Kursor' : TOOLS[id]}" aria-label="${id === 'cursor' ? 'Kursor' : TOOLS[id]}" aria-pressed="${t === id}">${ICON[id]}</button>`).join('')
    + `<hr><button data-act="magnet" title="Magnet: tempel ke OHLC" aria-label="Magnet" aria-pressed="${layer.magnet}">${ICON.magnet}</button>`
    + `<button data-act="hide" title="Sembunyikan gambar" aria-label="Sembunyikan gambar" aria-pressed="${layer.canvas.hidden}">${ICON.eye}</button>`
    + `<button data-act="clear" title="Hapus semua gambar" aria-label="Hapus semua gambar">${ICON.trash}</button>`;
}
$('#tools').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tool) {
    const id = b.dataset.tool;
    layer.setTool(layer.tool === id && id !== 'cursor' ? 'cursor' : id);
    if (id !== 'cursor' && layer.tool === id) toast(id === 'measure' ? 'Seret di chart untuk mengukur' : ['hline', 'hray', 'vline', 'text'].includes(id) ? 'Ketuk chart untuk menaruh' : 'Ketuk titik awal lalu titik akhir (atau seret)');
    renderTools();
    return;
  }
  if (b.dataset.act === 'magnet') { layer.magnet = !layer.magnet; state.magnet = layer.magnet; saveState(); toast(`Magnet ${layer.magnet ? 'aktif' : 'mati'}`); }
  if (b.dataset.act === 'hide') { layer.canvas.hidden = !layer.canvas.hidden; }
  if (b.dataset.act === 'clear') confirmSheet('Hapus semua gambar?', `Semua gambar di ${state.sym} akan dihapus. Bisa dibatalkan dengan tombol Batalkan.`, 'Hapus', () => layer.clearAll());
  renderTools();
});

// selection bar for the selected drawing
const COLORS = ['#d4a73a', '#e7e5e4', '#ef5350', '#26a69a', '#2196f3', '#ab47bc'];
const selbar = $('#selbar');
function renderSelbar(d) {
  if (!d) { selbar.hidden = true; return; }
  const priceLine = d.type === 'hline' || d.type === 'hray';
  selbar.innerHTML = COLORS.map((c) => `<button class="sw" data-color="${c}" style="background:${c}" aria-label="Warna ${c}" aria-pressed="${d.color === c}"></button>`).join('')
    + '<span class="sep"></span>'
    + `<button class="b" data-act="width" title="Tebal garis">${d.width || 2}px</button>`
    + `<button class="b" data-act="dash" title="Putus-putus" aria-pressed="${!!d.dash}">${d.dash ? '- - -' : '———'}</button>`
    + (d.type === 'text' ? '<button class="b" data-act="edit">Edit</button>' : '')
    + (priceLine ? `<button class="b" data-act="alert" title="Buat alert di harga ini">${ICON.bell}</button>` : '')
    + `<button class="b" data-act="del" title="Hapus" aria-label="Hapus">${ICON.trash}</button>`;
  selbar.hidden = false;
}
selbar.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  const d = layer.selectedItem();
  if (!b || !d) return;
  if (b.dataset.color) layer.styleSelected({ color: b.dataset.color });
  else if (b.dataset.act === 'width') layer.styleSelected({ width: ((d.width || 2) % 4) + 1 });
  else if (b.dataset.act === 'dash') layer.styleSelected({ dash: !d.dash });
  else if (b.dataset.act === 'edit') layer.editText(d);
  else if (b.dataset.act === 'alert') alertSheet(d.pts[0].p);
  else if (b.dataset.act === 'del') layer.removeSelected();
});

// ---- sheets ------------------------------------------------------------------------------------------------------------------
const sheet = $('#sheet');
const scrim = $('#scrim');
function openSheet(title, html) {
  sheet.innerHTML = `<div class="sheet-head"><h3>${esc(title)}</h3><button class="close" aria-label="Tutup">${ICON.close}</button></div><div class="sheet-body">${html}</div>`;
  sheet.hidden = false;
  scrim.hidden = false;
  $('.close', sheet).onclick = closeSheet;
  return $('.sheet-body', sheet);
}
function closeSheet() { sheet.hidden = true; scrim.hidden = true; sheet.innerHTML = ''; }
scrim.onclick = closeSheet;

function symbolSheet() {
  const groups = ['Semua', ...new Set(SYMBOLS.map((s) => s.group))];
  let g = 'Semua';
  const body = openSheet('Cari simbol', `<input id="q" placeholder="Ketik: XAUUSD, EURUSD, BTC…" autocomplete="off" spellcheck="false"><div class="chips">${groups.map((x) => `<button data-g="${x}" aria-pressed="${x === g}">${x}</button>`).join('')}</div><div id="symList"></div>`);
  const q = $('#q', body);
  const draw = () => {
    const text = q.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const rows = SYMBOLS.filter((s) => (g === 'Semua' || s.group === g) && (!text || s.id.includes(text) || s.name.toUpperCase().replace(/[^A-Z0-9]/g, '').includes(text)));
    let html = '', last = '';
    for (const s of rows) {
      if (s.group !== last) { html += `<div class="grp">${esc(s.group)}</div>`; last = s.group; }
      html += `<div class="sym-row"><button class="open" data-id="${s.id}"><b>${s.id}</b><span>${esc(s.name)}${s.src === 'td' ? ' · butuh key Twelve Data' : ''}</span></button><button class="star" data-star="${s.id}" aria-label="Watchlist" aria-pressed="${watchlist.includes(s.id)}">${ICON.star}</button></div>`;
    }
    $('#symList', body).innerHTML = html || '<div class="empty">Simbol tidak ditemukan.</div>';
  };
  q.oninput = draw;
  q.onkeydown = (e) => { if (e.key === 'Enter') { const f = $('[data-id]', body); if (f) { closeSheet(); setSym(f.dataset.id); } } };
  body.addEventListener('click', (e) => {
    const c = e.target.closest('[data-g]');
    if (c) { g = c.dataset.g; for (const x of body.querySelectorAll('[data-g]')) x.setAttribute('aria-pressed', x === c); draw(); return; }
    const o = e.target.closest('[data-id]');
    if (o) { closeSheet(); setSym(o.dataset.id); return; }
    const st = e.target.closest('[data-star]');
    if (st) { toggleWatch(st.dataset.star); st.setAttribute('aria-pressed', watchlist.includes(st.dataset.star)); }
  });
  draw();
  if (window.matchMedia('(min-width: 900px)').matches) q.focus();
}

function tfSheet() {
  const body = openSheet('Timeframe', `<div class="grid-tf">${TIMEFRAMES.map((t) => `<button data-tf="${t.id}" aria-pressed="${t.id === state.tf}">${t.label}</button>`).join('')}</div>`);
  body.onclick = (e) => { const b = e.target.closest('[data-tf]'); if (b) { closeSheet(); setTf(b.dataset.tf); } };
}
function typeSheet() {
  const body = openSheet('Jenis chart', `<div class="list">${Object.entries(TYPES).map(([k, v]) => `<button class="item" data-type="${k}" aria-pressed="${k === state.type}">${ICON[k]}<span>${v}</span></button>`).join('')}</div>`);
  body.onclick = (e) => {
    const b = e.target.closest('[data-type]');
    if (!b) return;
    closeSheet();
    if (b.dataset.type === state.type) return;
    state.type = b.dataset.type;
    saveState();
    makeSeries();
    setAll();
    refreshAlertLines();
    renderHeader();
  };
}
function askText(initial, cb) {
  const body = openSheet('Teks', `<input id="tx" value="${esc(initial)}" placeholder="Tulis teks…" maxlength="80"><button class="btn gold" id="txOk">Simpan</button>`);
  const inp = $('#tx', body);
  const ok = () => { const v = inp.value.trim(); closeSheet(); cb(v); };
  $('#txOk', body).onclick = ok;
  inp.onkeydown = (e) => { if (e.key === 'Enter') ok(); };
  setTimeout(() => inp.focus(), 50);
}
function confirmSheet(title, text, okLabel, onOk) {
  const body = openSheet(title, `<p style="margin:0;color:var(--mute)">${esc(text)}</p><div style="display:flex;gap:8px"><button class="btn gold" id="cfOk">${esc(okLabel)}</button><button class="btn ghost" id="cfNo">Batal</button></div>`);
  $('#cfOk', body).onclick = () => { closeSheet(); onOk(); };
  $('#cfNo', body).onclick = closeSheet;
}

function alertSheet(price) {
  unlockAudio();
  const s = sym();
  const last = quotes[s.id]?.price ?? bars[bars.length - 1]?.close;
  const p = price ?? last;
  const body = openSheet(`Alert ${s.id}`, `
    <label class="fld">Kondisi<select id="alCond">${Object.entries(CONDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <label class="fld">Harga<input id="alPrice" inputmode="decimal" value="${Number.isFinite(p) ? p.toFixed(s.dp) : ''}"></label>
    <label class="fld">Pesan (opsional)<input id="alMsg" placeholder="Contoh: sentuh supply 4H" maxlength="80"></label>
    <p class="hint">Harga sekarang: ${fmt(last)}. Alert berbunyi selama Prestige Chart terbuka di HP (layar boleh di aplikasi lain sebentar, tapi jangan ditutup).</p>
    <button class="btn gold" id="alOk">${ICON.bell} Buat alert</button>`);
  $('#alOk', body).onclick = async () => {
    const v = parseFloat($('#alPrice', body).value.replace(',', '.'));
    if (!Number.isFinite(v)) { toast('Isi harga yang valid'); return; }
    alerts.add({ sym: s.id, price: v, cond: $('#alCond', body).value, msg: $('#alMsg', body).value.trim() });
    alerts.seed(s.id, quotes[s.id]?.price ?? bars[bars.length - 1]?.close);
    closeSheet();
    const perm = await askNotify();
    toast(`Alert ${s.id} di ${fmt(v, s.dp)} dibuat${perm === 'granted' ? '' : ' (izinkan notifikasi supaya muncul di layar)'}`);
  };
}

function settingsSheet() {
  const key = getTdKey();
  const body = openSheet('Pengaturan', `
    <label class="fld">API key Twelve Data (forex, indeks, saham)
      <input id="stKey" value="${esc(key)}" placeholder="Tempel API key" autocomplete="off" spellcheck="false"></label>
    <p class="hint">Gratis 800 permintaan/hari. <a href="https://twelvedata.com/register" target="_blank" rel="noopener">Daftar di twelvedata.com</a>, lalu salin API key dari dashboard. Gold dan crypto tidak butuh key.</p>
    <button class="btn gold" id="stSave">Simpan key</button>
    <div class="setrow"><span>Tampilkan volume</span><button class="switch" id="stVol" role="switch" aria-checked="${state.vol}" aria-label="Volume"></button></div>
    <div class="setrow"><span>Izin notifikasi alert</span><button class="btn ghost sm" id="stNotif">${'Notification' in window ? (Notification.permission === 'granted' ? 'Aktif' : 'Izinkan') : 'Tidak didukung'}</button></div>
    <div class="setrow"><span>Hapus gambar ${esc(state.sym)}</span><button class="btn ghost sm" id="stClear">Hapus</button></div>
    <p class="hint">Sumber data: gold & perak dari OKX (perpetual, mengikuti harga spot), crypto dari Binance, forex/indeks/saham dari Twelve Data + Yahoo. Zona waktu: ${esc(tz)}.<br>Chart memakai <a href="https://www.tradingview.com/lightweight-charts/" target="_blank" rel="noopener">TradingView Lightweight Charts™</a> (Apache-2.0). Bukan saran keuangan.</p>`);
  $('#stSave', body).onclick = () => { setTdKey($('#stKey', body).value); toast('API key disimpan'); closeSheet(); if (sym().src === 'td') load(); };
  $('#stVol', body).onclick = (e) => { state.vol = !state.vol; saveState(); e.currentTarget.setAttribute('aria-checked', state.vol); volSeries.setData(state.vol ? bars.map(volPoint) : []); };
  $('#stNotif', body).onclick = async (e) => { const r = await askNotify(); e.currentTarget.textContent = r === 'granted' ? 'Aktif' : 'Ditolak'; };
  $('#stClear', body).onclick = () => { closeSheet(); layer.clearAll(); };
}

// ---- watchlist & alerts panel -------------------------------------------------------------------------------------------------------
let sideTab = 'wl';
const sideBody = $('#sideBody');
const quoteSubs = new Map();
function toggleWatch(id) {
  watchlist = watchlist.includes(id) ? watchlist.filter((x) => x !== id) : [...watchlist, id];
  store.set('pc.wl', watchlist);
  syncQuotes();
  renderSide();
}
function syncQuotes() {
  const need = new Set([...watchlist, state.sym]);
  for (const [id, un] of quoteSubs) if (!need.has(id)) { un(); quoteSubs.delete(id); }
  for (const id of need) {
    if (quoteSubs.has(id)) continue;
    const s = BY_ID[id];
    quoteSubs.set(id, subscribeQuote(s, (q) => { quotes[id] = q; paintQuote(id); }));
  }
}
function resubQuote(id) {
  const un = quoteSubs.get(id);
  if (!un) return;
  un();
  quoteSubs.set(id, subscribeQuote(BY_ID[id], (q) => { quotes[id] = q; paintQuote(id); }));
}
function paintQuote(id) {
  const q = quotes[id];
  const row = sideBody.querySelector(`[data-row="${id}"]`);
  if (!row || !q) return;
  const cls = q.chg >= 0 ? 'up' : 'down';
  $('.px', row).textContent = fmt(q.price, BY_ID[id].dp);
  const ch = $('.ch', row);
  ch.textContent = fmtChg(q.chg);
  ch.className = `ch ${Number.isFinite(q.chg) ? cls : ''}`;
}
function renderSide() {
  for (const b of document.querySelectorAll('.side-tabs [data-tab]')) b.setAttribute('aria-selected', b.dataset.tab === sideTab);
  if (sideTab === 'wl') {
    sideBody.innerHTML = `<div class="side-head"><h4>Watchlist</h4><button class="btn ghost sm" id="wlAdd">+ Tambah</button></div>`
      + (watchlist.length ? watchlist.map((id) => {
        const s = BY_ID[id];
        return `<div class="row${id === state.sym ? ' cur' : ''}" data-row="${id}" data-open="${id}"><div><div class="nm">${id}</div><div class="ds">${esc(s.name)}</div></div><div class="px">—</div><div class="ch">—</div></div>`;
      }).join('') : '<div class="empty">Watchlist kosong. Tambah simbol lewat tombol + Tambah.</div>')
      + (watchlist.length ? '<p class="hint" style="padding:10px 14px">Tekan lama simbol untuk menghapus dari watchlist.</p>' : '');
    for (const id of watchlist) paintQuote(id);
    $('#wlAdd').onclick = () => symbolSheet();
  } else {
    const list = alerts.list;
    sideBody.innerHTML = `<div class="side-head"><h4>Alert</h4><button class="btn ghost sm" id="alAdd">+ Alert ${state.sym}</button></div>`
      + (list.length ? list.map((a) => `<div class="alert-row${a.active ? '' : ' off'}"><div><b>${a.sym}</b> ${CONDS[a.cond].toLowerCase()} <b>${fmt(a.price, BY_ID[a.sym]?.dp ?? 2)}</b><div class="meta">${a.msg ? esc(a.msg) + ' · ' : ''}${a.active ? 'Aktif' : a.firedAt ? `Terpicu ${fFull.format(new Date(a.firedAt))}` : 'Nonaktif'}</div></div><button class="switch" role="switch" data-tog="${a.id}" aria-checked="${a.active}" aria-label="Aktif"></button><button class="row-x x" data-del="${a.id}" aria-label="Hapus alert">${ICON.trash}</button></div>`).join('')
        : '<div class="empty">Belum ada alert. Buat dari tombol lonceng di atas, atau dari garis horizontal di chart.</div>')
      + (alerts.log.length ? `<div class="side-head"><h4>Riwayat</h4></div>${alerts.log.slice(0, 20).map((l) => `<div class="alert-row"><div><b>${l.sym}</b> ${l.dir === 'up' ? 'naik melewati' : 'turun melewati'} ${fmt(l.price, BY_ID[l.sym]?.dp ?? 2)}<div class="meta">${fFull.format(new Date(l.at))}${l.msg ? ' · ' + esc(l.msg) : ''}</div></div></div>`).join('')}` : '')
      + '<p class="hint" style="padding:10px 14px">Alert diperiksa selama Prestige Chart terbuka. Untuk alert saat HP terkunci lama, pakai alert harga di MT5.</p>';
    $('#alAdd').onclick = () => alertSheet();
  }
}
let pressTimer;
sideBody.addEventListener('pointerdown', (e) => {
  const r = e.target.closest('[data-open]');
  if (!r) return;
  pressTimer = setTimeout(() => { pressTimer = null; confirmSheet(`Hapus ${r.dataset.open}?`, 'Simbol akan dihapus dari watchlist.', 'Hapus', () => toggleWatch(r.dataset.open)); }, 550);
});
sideBody.addEventListener('pointerup', () => clearTimeout(pressTimer));
sideBody.addEventListener('contextmenu', (e) => e.preventDefault());
host.addEventListener('contextmenu', (e) => e.preventDefault());
sideBody.addEventListener('pointerleave', () => clearTimeout(pressTimer));
sideBody.addEventListener('click', (e) => {
  const o = e.target.closest('[data-open]');
  if (o && pressTimer !== null) { setSym(o.dataset.open); return; }
  const t = e.target.closest('[data-tog]');
  if (t) { alerts.toggle(t.dataset.tog); return; }
  const d = e.target.closest('[data-del]');
  if (d) alerts.remove(d.dataset.del);
});
for (const b of document.querySelectorAll('.side-tabs [data-tab]')) b.onclick = () => { sideTab = b.dataset.tab; renderSide(); };

// phone bottom nav
function setView(v) {
  if (v === 'chart') delete document.body.dataset.view; else document.body.dataset.view = v;
  for (const b of document.querySelectorAll('#bottom [data-view]')) {
    if (b.dataset.view === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  if (v !== 'chart') { sideTab = v; renderSide(); }
}
for (const b of document.querySelectorAll('#bottom [data-view]')) b.onclick = () => setView(b.dataset.view);

// ---- alerts ----------------------------------------------------------------------------------------------------------------------------
const alerts = new Alerts({
  onFire: (a, price, dir) => {
    const s = BY_ID[a.sym];
    const title = `🔔 ${a.sym} ${dir === 'up' ? 'naik melewati' : 'turun melewati'} ${fmt(a.price, s.dp)}`;
    const body = `Harga ${fmt(price, s.dp)}${a.msg ? ` · ${a.msg}` : ''}`;
    beep();
    notify(title, body);
    toast(`${title} · ${body}`, 'alert', 6000);
  },
  onChange: () => { refreshAlertLines(); if (sideTab === 'al') renderSide(); },
});
function refreshAlertLines() {
  if (!series) return;
  for (const l of alertLines) { try { series.removePriceLine(l); } catch {} }
  alertLines = alerts.forSymbol(state.sym).map((a) => series.createPriceLine({ price: a.price, color: '#d4a73a', lineWidth: 1, lineStyle: LW.LineStyle.Dashed, axisLabelVisible: true, title: 'Alert' }));
}

// ---- toast, keys, lifecycle ------------------------------------------------------------------------------------------------------------
let toastTimer;
function toast(msg, cls = '', ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast show ${cls}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, ms);
}
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select, textarea')) return;
  if (e.key === 'Escape') { if (!sheet.hidden) closeSheet(); else { layer.setTool('cursor'); layer.select(null); layer.measure = null; layer.render(); renderTools(); } }
  if ((e.key === 'Delete' || e.key === 'Backspace') && layer.selected) layer.removeSelected();
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); layer.undo(); }
  if (e.altKey && e.key.toLowerCase() === 'a') { e.preventDefault(); alertSheet(); }
  if (e.altKey && e.key.toLowerCase() === 'h') { e.preventDefault(); layer.setTool('hline'); renderTools(); }
});
document.addEventListener('pointerdown', unlockAudio, { once: true });
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 30000) load();
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

let errShown = 0;
const showErr = () => { if (Date.now() - errShown > 10000) { errShown = Date.now(); toast('Ada kesalahan kecil. Kalau chart aneh, tutup lalu buka lagi aplikasinya.'); } };
window.addEventListener('error', showErr);
window.addEventListener('unhandledrejection', showErr);

// ---- start --------------------------------------------------------------------------------------------------------------------------------
renderTools();
renderHeader();
syncQuotes();
renderSide();
load();
