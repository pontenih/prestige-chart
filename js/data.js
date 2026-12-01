// Market data straight from the browser: OKX and Binance public APIs (no key),
// Twelve Data (visitor's free key) for forex/index/stock history, and Yahoo's
// public price stream for their live ticks.

import { TF } from './symbols.js?v=6';

const OKX_REST = 'https://www.okx.com';
const OKX_WS_BUSINESS = 'wss://ws.okx.com:8443/ws/v5/business';
const OKX_WS_PUBLIC = 'wss://ws.okx.com:8443/ws/v5/public';
const BN_REST = 'https://data-api.binance.vision';
const BN_WS = 'wss://data-stream.binance.vision/ws';
const TD_REST = 'https://api.twelvedata.com';
const YF_WS = 'wss://streamer.finance.yahoo.com/?version=2';

const OKX_BAR = { '1m': '1m', '3m': '3m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '4h': '4H', '1D': '1Dutc', '1W': '1Wutc' };
const BN_INT = { '1m': '1m', '3m': '3m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h', '1D': '1d', '1W': '1w' };
const TD_INT = { '1m': '1min', '5m': '5min', '15m': '15min', '30m': '30min', '1h': '1h', '4h': '4h', '1D': '1day', '1W': '1week' };

export class DataError extends Error {
  constructor(message, kind = 'net') { super(message); this.kind = kind; }
}

// ---- key storage --------------------------------------------------------------
export function getTdKey() { try { return localStorage.getItem('pc.tdkey') || ''; } catch { return ''; } }
export function setTdKey(k) { try { localStorage.setItem('pc.tdkey', k.trim()); } catch {} tdCache.clear(); }

// ---- helpers --------------------------------------------------------------------
async function getJson(url, ms = 12000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new DataError(`HTTP ${r.status}`);
    return await r.json();
  } catch (e) {
    if (e instanceof DataError) throw e;
    throw new DataError(e.name === 'AbortError' ? 'Waktu habis' : 'Koneksi gagal');
  } finally {
    clearTimeout(timer);
  }
}
const num = (v) => (v == null || v === '' ? 0 : +v);
const sortDedupe = (bars) => {
  bars.sort((a, b) => a.time - b.time);
  const out = [];
  for (const b of bars) {
    if (out.length && out[out.length - 1].time === b.time) out[out.length - 1] = b;
    else out.push(b);
  }
  return out;
};
const MONDAY = 345600; // 1970-01-05 00:00 UTC
export function bucket(t, tf) {
  const s = TF[tf].sec;
  if (tf === '1W') return Math.floor((t - MONDAY) / s) * s + MONDAY;
  return Math.floor(t / s) * s;
}

// Which route a symbol uses right now (gold falls back to PAXG if OKX is unreachable).
const route = {};
export function routeOf(sym) { return route[sym.id] || sym; }
export function sourceLabel(sym) {
  const r = routeOf(sym);
  if (r.src === 'okx') return 'OKX · real-time';
  if (r.src === 'binance') return r === sym ? 'Binance · real-time' : 'Binance PAXG · real-time (cadangan)';
  return 'Twelve Data + Yahoo';
}

// ---- OKX -----------------------------------------------------------------------
const okxRow = (k) => ({ time: Math.floor(+k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: num(k[5]) });
async function okxHistory(inst, tf, before, pages = 1) {
  const bar = OKX_BAR[tf];
  if (before) {
    const j = await getJson(`${OKX_REST}/api/v5/market/history-candles?instId=${inst}&bar=${bar}&after=${before * 1000}&limit=100`);
    if (j.code !== '0') throw new DataError(j.msg || 'OKX error');
    return sortDedupe(j.data.map(okxRow));
  }
  const j = await getJson(`${OKX_REST}/api/v5/market/candles?instId=${inst}&bar=${bar}&limit=300`);
  if (j.code !== '0') throw new DataError(j.msg || 'OKX error');
  let bars = j.data.map(okxRow);
  // extra pages so the chart opens with plenty of history
  for (let i = 0; i < pages; i++) {
    try {
      const oldest = Math.min(...bars.map((b) => b.time));
      const j2 = await getJson(`${OKX_REST}/api/v5/market/history-candles?instId=${inst}&bar=${bar}&after=${oldest * 1000}&limit=100`);
      if (j2.code !== '0' || !j2.data.length) break;
      bars = bars.concat(j2.data.map(okxRow));
    } catch { break; }
  }
  return sortDedupe(bars);
}

class OkxSocket {
  constructor(url) { this.url = url; this.subs = new Map(); this.ws = null; this.retry = 0; }
  key(arg) { return `${arg.channel}|${arg.instId}`; }
  sub(arg, cb) {
    const k = this.key(arg);
    if (!this.subs.has(k)) { this.subs.set(k, { arg, cbs: new Set() }); this.send({ op: 'subscribe', args: [arg] }); }
    this.subs.get(k).cbs.add(cb);
    this.ensure();
    return () => {
      const s = this.subs.get(k);
      if (!s) return;
      s.cbs.delete(cb);
      if (!s.cbs.size) { this.subs.delete(k); this.send({ op: 'unsubscribe', args: [arg] }); }
    };
  }
  send(m) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  ensure() {
    if (this.ws) return;
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      const args = [...this.subs.values()].map((s) => s.arg);
      if (args.length) ws.send(JSON.stringify({ op: 'subscribe', args }));
      clearInterval(this.ping);
      this.ping = setInterval(() => { if (ws.readyState === 1) ws.send('ping'); }, 25000);
    };
    ws.onmessage = (ev) => {
      if (ev.data === 'pong') return;
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (!m.arg || !m.data) return;
      const s = this.subs.get(this.key(m.arg));
      if (s) for (const cb of s.cbs) for (const d of m.data) cb(d);
    };
    ws.onclose = () => {
      clearInterval(this.ping);
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.subs.size) setTimeout(() => this.ensure(), Math.min(1000 * 2 ** this.retry++, 20000));
    };
    ws.onerror = () => {};
  }
}
const okxBiz = new OkxSocket(OKX_WS_BUSINESS);
const okxPub = new OkxSocket(OKX_WS_PUBLIC);

// ---- Binance ---------------------------------------------------------------------
const bnRow = (k) => ({ time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] });
async function bnHistory(pair, tf, before) {
  const end = before ? `&endTime=${before * 1000 - 1}` : '';
  const j = await getJson(`${BN_REST}/api/v3/klines?symbol=${pair}&interval=${BN_INT[tf]}&limit=${before ? 500 : 1000}${end}`);
  if (!Array.isArray(j)) throw new DataError('Binance error');
  return sortDedupe(j.map(bnRow));
}

class BinanceSocket {
  constructor() { this.subs = new Map(); this.ws = null; this.id = 1; this.retry = 0; }
  sub(stream, cb) {
    if (!this.subs.has(stream)) { this.subs.set(stream, new Set()); this.send('SUBSCRIBE', [stream]); }
    this.subs.get(stream).add(cb);
    this.ensure();
    return () => {
      const s = this.subs.get(stream);
      if (!s) return;
      s.delete(cb);
      if (!s.size) { this.subs.delete(stream); this.send('UNSUBSCRIBE', [stream]); }
    };
  }
  send(method, params) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ method, params, id: this.id++ })); }
  ensure() {
    if (this.ws) return;
    const ws = new WebSocket(BN_WS);
    this.ws = ws;
    ws.onopen = () => { this.retry = 0; if (this.subs.size) this.send('SUBSCRIBE', [...this.subs.keys()]); };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      let stream;
      if (m.e === 'kline') stream = `${m.s.toLowerCase()}@kline_${m.k.i}`;
      else if (m.e === '24hrMiniTicker') stream = `${m.s.toLowerCase()}@miniTicker`;
      else return;
      const s = this.subs.get(stream);
      if (s) for (const cb of s) cb(m);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.subs.size) setTimeout(() => this.ensure(), Math.min(1000 * 2 ** this.retry++, 20000));
    };
    ws.onerror = () => {};
  }
}
const bn = new BinanceSocket();

// ---- Twelve Data ------------------------------------------------------------------
const tdCache = new Map();
const tdTime = (s) => Math.floor(Date.parse(s.length <= 10 ? `${s}T00:00:00Z` : `${s.replace(' ', 'T')}Z`) / 1000);
const tdFmt = (t) => new Date(t * 1000).toISOString().slice(0, 19).replace('T', ' ');
async function tdHistory(sym, tf, before) {
  const key = getTdKey();
  if (!key) throw new DataError('Butuh API key Twelve Data (gratis) untuk forex, indeks, dan saham.', 'key');
  const ck = `${sym}|${tf}|${before || ''}`;
  const hit = tdCache.get(ck);
  if (hit && Date.now() - hit.at < 90000) return hit.bars;
  const end = before ? `&end_date=${encodeURIComponent(tdFmt(before - 1))}` : '';
  const j = await getJson(`${TD_REST}/time_series?symbol=${encodeURIComponent(sym)}&interval=${TD_INT[tf]}&outputsize=${before ? 500 : 1000}&timezone=UTC&order=ASC${end}&apikey=${encodeURIComponent(key)}`);
  if (j.status === 'error') {
    const kind = j.code === 401 ? 'key' : j.code === 429 ? 'limit' : 'plan';
    throw new DataError(j.message || 'Twelve Data error', kind);
  }
  const bars = sortDedupe((j.values || []).map((v) => ({ time: tdTime(v.datetime), open: +v.open, high: +v.high, low: +v.low, close: +v.close, volume: num(v.volume) })));
  tdCache.set(ck, { at: Date.now(), bars });
  return bars;
}

// ---- Yahoo live stream (protobuf over base64) ---------------------------------------------
function decodeYahoo(b64) {
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  const dv = new DataView(buf.buffer);
  const f = {};
  let i = 0;
  const varint = () => {
    let r = 0n, shift = 0n, b;
    do { b = buf[i++]; r |= BigInt(b & 0x7f) << shift; shift += 7n; } while (b & 0x80 && i < buf.length);
    return r;
  };
  while (i < buf.length) {
    const key = Number(varint());
    const field = key >>> 3, wire = key & 7;
    if (wire === 0) f[field] = varint();
    else if (wire === 1) { f[field] = dv.getFloat64(i, true); i += 8; }
    else if (wire === 2) { const len = Number(varint()); f[field] = new TextDecoder().decode(buf.subarray(i, i + len)); i += len; }
    else if (wire === 5) { f[field] = dv.getFloat32(i, true); i += 4; }
    else break;
  }
  const zz = (v) => Number((v >> 1n) ^ -(v & 1n));
  return { id: f[1], price: typeof f[2] === 'number' ? Number(f[2].toPrecision(7)) : NaN, time: f[3] != null ? zz(f[3]) : Date.now(), chg: typeof f[8] === 'number' ? f[8] : undefined };
}
class YahooSocket {
  constructor() { this.subs = new Map(); this.ws = null; this.retry = 0; }
  sub(id, cb) {
    if (!this.subs.has(id)) { this.subs.set(id, new Set()); if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ subscribe: [id] })); }
    this.subs.get(id).add(cb);
    this.ensure();
    return () => {
      const s = this.subs.get(id);
      if (!s) return;
      s.delete(cb);
      if (!s.size) { this.subs.delete(id); if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ unsubscribe: [id] })); }
    };
  }
  ensure() {
    if (this.ws) return;
    const ws = new WebSocket(YF_WS);
    this.ws = ws;
    ws.onopen = () => { this.retry = 0; if (this.subs.size) ws.send(JSON.stringify({ subscribe: [...this.subs.keys()] })); };
    ws.onmessage = (ev) => {
      let t; try { const m = JSON.parse(ev.data); if (!m.message) return; t = decodeYahoo(m.message); } catch { return; }
      const s = this.subs.get(t.id);
      if (s && Number.isFinite(t.price)) for (const cb of s) cb(t);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.subs.size) setTimeout(() => this.ensure(), Math.min(1000 * 2 ** this.retry++, 30000));
    };
    ws.onerror = () => {};
  }
}
const yf = new YahooSocket();

// Some networks drop exchange WebSockets. When a stream stays silent, poll the REST API instead.
function withFallback(startWs, poll, every) {
  let lastWs = 0, timer = 0, stopped = false;
  const unWs = startWs(() => { lastWs = Date.now(); });
  const tick = async () => {
    if (stopped) return;
    if (Date.now() - lastWs > 8000) { try { await poll(); } catch {} }
    if (!stopped) timer = setTimeout(tick, every);
  };
  timer = setTimeout(tick, 3000);
  return () => { stopped = true; clearTimeout(timer); unWs(); };
}

// ---- public API ----------------------------------------------------------------------
// Timeframes a source lacks (2m everywhere, 3m on Twelve Data) are built from 1m bars.
function nativeTf(src, tf) {
  if (src === 'okx') return OKX_BAR[tf] ? tf : '1m';
  if (src === 'binance') return BN_INT[tf] ? tf : '1m';
  return TD_INT[tf] ? tf : '1m';
}
function aggregate(bars, tf) {
  const out = [];
  for (const b of bars) {
    const t = bucket(b.time, tf);
    const last = out[out.length - 1];
    if (last && last.time === t) {
      last.high = Math.max(last.high, b.high);
      last.low = Math.min(last.low, b.low);
      last.close = b.close;
      last.volume += b.volume || 0;
    } else out.push({ time: t, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume || 0 });
  }
  return out;
}
async function fetchBars(r, tf, before) {
  const base = nativeTf(r.src, tf);
  const agg = base !== tf;
  let bars;
  if (r.src === 'okx') bars = await okxHistory(r.okx, base, before, agg ? 4 : 1);
  else if (r.src === 'binance') bars = await bnHistory(r.bn, base, before);
  else bars = await tdHistory(r.td, base, before);
  return agg ? aggregate(bars, tf) : bars;
}

export async function history(sym, tf) {
  const r = routeOf(sym);
  try { return await fetchBars(r, tf); } catch (e) {
    if (r.src === 'okx' && sym.fallback && e.kind === 'net') { route[sym.id] = sym.fallback; return history(sym, tf); }
    throw e;
  }
}

export async function older(sym, tf, before) {
  return fetchBars(routeOf(sym), tf, before);
}

/** Live bars for the chart. onBar gets {time, open, high, low, close, volume}; merge:true means
 *  the update only covers part of the bar (built from 1m bars) and must be merged into it. */
export function subscribeBars(sym, tf, onBar) {
  const r = routeOf(sym);
  const base = nativeTf(r.src, tf);
  const wrap = (b) => (base === tf ? b : { ...b, time: bucket(b.time, tf), merge: true });
  if (r.src === 'okx') {
    return withFallback(
      (mark) => okxBiz.sub({ channel: `candle${OKX_BAR[base]}`, instId: r.okx }, (d) => { mark(); onBar(wrap(okxRow(d))); }),
      async () => {
        const j = await getJson(`${OKX_REST}/api/v5/market/candles?instId=${r.okx}&bar=${OKX_BAR[base]}&limit=2`, 6000);
        if (j.code === '0') for (const row of j.data.map(okxRow).reverse()) onBar(wrap(row));
      }, 2000);
  }
  if (r.src === 'binance') {
    return withFallback(
      (mark) => bn.sub(`${r.bn.toLowerCase()}@kline_${BN_INT[base]}`, (m) => { mark(); onBar(wrap({ time: Math.floor(m.k.t / 1000), open: +m.k.o, high: +m.k.h, low: +m.k.l, close: +m.k.c, volume: +m.k.v })); }),
      async () => {
        const j = await getJson(`${BN_REST}/api/v3/klines?symbol=${r.bn}&interval=${BN_INT[base]}&limit=2`, 6000);
        if (Array.isArray(j)) for (const row of j.map(bnRow)) onBar(wrap(row));
      }, 2000);
  }
  // Yahoo ticks build the forming bar; the caller merges with its last bar.
  return yf.sub(r.yf, (t) => onBar({ tick: true, time: bucket(Math.floor(t.time / 1000), tf), price: t.price }));
}

/** Last price and change % since the day's open, for the watchlist and alerts. */
export function subscribeQuote(sym, onQuote) {
  const r = routeOf(sym);
  const pct = (last, open) => (open ? ((last - open) / open) * 100 : 0);
  if (r.src === 'okx') {
    return withFallback(
      (mark) => okxPub.sub({ channel: 'tickers', instId: r.okx }, (d) => { mark(); onQuote({ price: +d.last, chg: pct(+d.last, +d.sodUtc0 || +d.open24h) }); }),
      async () => {
        const j = await getJson(`${OKX_REST}/api/v5/market/ticker?instId=${r.okx}`, 6000);
        const d = j.data?.[0];
        if (d) onQuote({ price: +d.last, chg: pct(+d.last, +d.sodUtc0 || +d.open24h) });
      }, 3000);
  }
  if (r.src === 'binance') {
    return withFallback(
      (mark) => bn.sub(`${r.bn.toLowerCase()}@miniTicker`, (m) => { mark(); onQuote({ price: +m.c, chg: pct(+m.c, +m.o) }); }),
      async () => {
        const d = await getJson(`${BN_REST}/api/v3/ticker/24hr?symbol=${r.bn}&type=MINI`, 6000);
        if (d?.lastPrice) onQuote({ price: +d.lastPrice, chg: pct(+d.lastPrice, +d.openPrice) });
      }, 3000);
  }
  return yf.sub(r.yf, (t) => onQuote({ price: t.price, chg: t.chg }));
}
