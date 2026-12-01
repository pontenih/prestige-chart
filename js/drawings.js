// Drawing tools on a canvas laid over the chart. Points are stored as {t: unix seconds, p: price},
// so drawings stay put across timeframes and when more history loads.

const FIB_LEVELS = [
  [0, '#9598a1'], [0.236, '#ef5350'], [0.382, '#ff9800'], [0.5, '#4caf50'],
  [0.618, '#26a69a'], [0.705, '#d4a73a'], [0.786, '#2196f3'], [1, '#9598a1'],
];
const ONE_POINT = new Set(['hline', 'hray', 'vline', 'text']);
const HANDLE_R = 6;
const HIT = 14; // touch tolerance in CSS px

let seq = Date.now();
const uid = () => (seq++).toString(36);

export const TOOLS = {
  trend: 'Garis tren', ray: 'Ray', hline: 'Garis horizontal', hray: 'Ray horizontal', vline: 'Garis vertikal',
  rect: 'Kotak', fib: 'Fib retracement', long: 'Posisi long', short: 'Posisi short', text: 'Teks', measure: 'Ukur',
};

export class DrawingLayer {
  /**
   * @param {object} o chart, series, host (chart container), bars() → bar array, tfSec() → seconds,
   *   fmt(price) → string, onChange(), onSelect(drawing|null), askText(initial, cb)
   */
  constructor(o) {
    Object.assign(this, o);
    this.items = [];
    this.tool = 'cursor';
    this.magnet = false;
    this.selected = null;
    this.draft = null; // drawing being placed
    this.measure = null;
    this.drag = null;
    this.undoStack = [];
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'draw-layer';
    this.host.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.handlers();
    new ResizeObserver(() => this.render()).observe(this.host);
    this.chart.timeScale().subscribeVisibleLogicalRangeChange(() => this.render());
    this.chart.subscribeCrosshairMove(() => this.render());
    this.watch();
  }

  // Repaint whenever the price or time scale moves (dragging the axis, autoscale on new prices),
  // which the chart does not report as an event.
  watch() {
    const loop = () => {
      requestAnimationFrame(loop);
      if (!this.series || document.hidden) return;
      const bars = this.bars();
      if (!bars.length) return;
      const last = bars[bars.length - 1];
      const sig = `${this.series.priceToCoordinate(last.close)}|${this.series.priceToCoordinate(last.close * 1.01)}|${this.chart.timeScale().logicalToCoordinate(0)}|${this.host.clientWidth}x${this.host.clientHeight}`;
      if (sig !== this._sig) { this._sig = sig; this.paint(); this.onFrame?.(); }
    };
    requestAnimationFrame(loop);
  }

  // ---- persistence ------------------------------------------------------------------------
  load(list) { this.items = Array.isArray(list) ? list : []; this.selected = null; this.draft = null; this.measure = null; this.undoStack = []; this.onSelect?.(null); this.render(); }
  snapshot() { this.undoStack.push(JSON.stringify(this.items)); if (this.undoStack.length > 60) this.undoStack.shift(); }
  undo() {
    const prev = this.undoStack.pop();
    if (prev == null) return false;
    this.items = JSON.parse(prev);
    this.selected = null;
    this.changed();
    return true;
  }
  changed() { this.render(); this.onChange?.(); this.onSelect?.(this.selectedItem()); }
  selectedItem() { return this.items.find((d) => d.id === this.selected) || null; }
  setTool(t) { this.tool = t; this.draft = null; if (t !== 'cursor') this.select(null); this.render(); }
  select(id) { this.selected = id; this.render(); this.onSelect?.(this.selectedItem()); }
  removeSelected() {
    if (!this.selected) return;
    this.snapshot();
    this.items = this.items.filter((d) => d.id !== this.selected);
    this.selected = null;
    this.changed();
  }
  clearAll() { if (!this.items.length) return; this.snapshot(); this.items = []; this.selected = null; this.changed(); }
  styleSelected(patch) {
    const d = this.selectedItem();
    if (!d) return;
    this.snapshot();
    Object.assign(d, patch);
    this.changed();
  }

  // ---- coordinates -------------------------------------------------------------------------
  pane() {
    const ts = this.chart.timeScale();
    const w = ts.width();
    const h = this.host.clientHeight - ts.height();
    return { w, h };
  }
  timeToX(t) {
    const bars = this.bars();
    if (!bars.length) return null;
    const sec = this.tfSec();
    let logical;
    const first = bars[0].time, last = bars[bars.length - 1].time;
    if (t >= last) logical = bars.length - 1 + (t - last) / sec;
    else if (t <= first) logical = (t - first) / sec;
    else {
      let lo = 0, hi = bars.length - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (bars[mid].time <= t) lo = mid; else hi = mid; }
      const span = bars[hi].time - bars[lo].time || sec;
      logical = lo + (t - bars[lo].time) / span;
    }
    return this.chart.timeScale().logicalToCoordinate(logical);
  }
  xToTime(x) {
    const bars = this.bars();
    if (!bars.length) return 0;
    const sec = this.tfSec();
    const l = Math.round(this.chart.timeScale().coordinateToLogical(x) ?? 0);
    if (l < 0) return bars[0].time + l * sec;
    if (l >= bars.length) return bars[bars.length - 1].time + (l - bars.length + 1) * sec;
    return bars[l].time;
  }
  priceToY(p) { return this.series.priceToCoordinate(p); }
  yToPrice(y, x) {
    let p = this.series.coordinateToPrice(y);
    if (this.magnet && x != null) {
      const bars = this.bars();
      const l = Math.round(this.chart.timeScale().coordinateToLogical(x) ?? -1);
      const b = bars[l];
      if (b) {
        let best = p, bd = Infinity;
        for (const v of [b.open, b.high, b.low, b.close]) {
          const d = Math.abs(this.priceToY(v) - y);
          if (d < bd) { bd = d; best = v; }
        }
        if (bd < 30) p = best;
      }
    }
    return p;
  }
  pt(x, y) { return { t: this.xToTime(x), p: this.yToPrice(y, x) }; }
  xy(pt) { return { x: this.timeToX(pt.t), y: this.priceToY(pt.p) }; }

  // ---- input -------------------------------------------------------------------------------------
  local(e) {
    const r = this.host.getBoundingClientRect();
    const src = e.touches?.[0] || e.changedTouches?.[0] || e;
    return { x: src.clientX - r.left, y: src.clientY - r.top };
  }
  handlers() {
    const block = (e) => { if (this.capturing) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); } };
    for (const ev of ['mousedown', 'mousemove', 'touchstart', 'touchmove', 'mouseup', 'touchend', 'wheel']) {
      this.host.addEventListener(ev, block, { capture: true, passive: false });
    }
    this.host.addEventListener('pointerdown', (e) => { this.down(e); if (this.capturing) e.stopPropagation(); }, { capture: true });
    this.host.addEventListener('pointermove', block, { capture: true });
    window.addEventListener('pointermove', (e) => this.move(e), { capture: true });
    window.addEventListener('pointerup', (e) => this.up(e), { capture: true });
    window.addEventListener('pointercancel', () => { this.capturing = false; this.drag = null; });
    this.host.addEventListener('dblclick', (e) => {
      const { x, y } = this.local(e);
      const hit = this.hitTest(x, y);
      if (hit && hit.d.type === 'text') this.editText(hit.d);
    });
  }
  inPane(x, y) { const { w, h } = this.pane(); return x >= 0 && y >= 0 && x <= w && y <= h; }

  down(e) {
    if (e.button > 0) return;
    if (!e.isPrimary) { this.capturing = false; this.drag = null; return; } // second finger: let the chart pinch
    const { x, y } = this.local(e);
    if (!this.inPane(x, y)) return;
    this.downAt = { x, y, time: Date.now() };

    if (this.tool === 'measure') {
      this.capturing = true;
      const p = this.pt(x, y);
      this.measure = { a: p, b: { ...p }, live: true };
      this.drag = { kind: 'measure' };
      this.render();
      return;
    }

    if (this.tool !== 'cursor') {
      this.capturing = true;
      const p = this.pt(x, y);
      if (this.draft) { // second tap for a two-point tool
        this.draft.pts[1] = p;
        this.drag = { kind: 'draft' };
        this.render();
        return;
      }
      if (ONE_POINT.has(this.tool)) {
        this.finishOnePoint(this.tool, p);
        return;
      }
      const d = this.newItem(this.tool, [p, { ...p }]);
      this.draft = d;
      this.drag = { kind: 'draft', fresh: true };
      this.render();
      return;
    }

    // cursor: select / move
    const hit = this.hitTest(x, y);
    if (!hit) {
      if (this.selected) this.select(null);
      this.measure = null;
      return; // let the chart pan
    }
    this.capturing = true;
    this.select(hit.d.id);
    this.snapshot();
    this.drag = { kind: hit.handle != null ? 'handle' : 'body', d: hit.d, handle: hit.handle, start: this.pt(x, y), orig: JSON.parse(JSON.stringify(hit.d)), sx: x, sy: y };
  }

  move(e) {
    if (!this.drag) return;
    const { x, y } = this.local(e);
    const p = this.pt(x, y);
    const dr = this.drag;
    if (dr.kind === 'measure') { this.measure.b = p; this.render(); return; }
    if (dr.kind === 'draft') { this.draft.pts[1] = p; this.render(); return; }
    const d = dr.d;
    if (dr.kind === 'handle') {
      if (d.type === 'long' || d.type === 'short') {
        if (dr.handle === 0) { const dp = p.p - dr.orig.pts[0].p; d.pts[0] = { t: p.t, p: p.p }; d.stop = dr.orig.stop + dp; d.pts[1].p = dr.orig.pts[1].p + dp; }
        else if (dr.handle === 1) d.pts[1] = p;
        else if (dr.handle === 2) d.stop = p.p;
      } else if (d.type === 'hline' || d.type === 'hray') {
        d.pts[0] = d.type === 'hline' ? { t: d.pts[0].t, p: p.p } : p;
      } else {
        d.pts[dr.handle] = p;
      }
    } else {
      // move the whole drawing by the pointer's offset in bars and price
      const sec = this.tfSec();
      const dt = Math.round((this.xToTimeFloat(x) - this.xToTimeFloat(dr.sx)) / sec) * sec;
      const dp = this.series.coordinateToPrice(y) - this.series.coordinateToPrice(dr.sy);
      d.pts = dr.orig.pts.map((q) => ({ t: q.t + dt, p: q.p + dp }));
      if (dr.orig.stop != null) d.stop = dr.orig.stop + dp;
    }
    this.render();
  }
  xToTimeFloat(x) { const l = this.chart.timeScale().coordinateToLogical(x) ?? 0; return l * this.tfSec(); }

  up(e) {
    const dr = this.drag;
    this.drag = null;
    if (!this.capturing) return;
    setTimeout(() => { this.capturing = false; }, 0);
    if (!dr) return;
    if (dr.kind === 'measure') { this.measure.live = false; this.tool = 'cursor'; this.onToolEnd?.(); this.render(); return; }
    if (dr.kind === 'draft') {
      const { x, y } = this.local(e);
      const tapped = this.downAt && Math.hypot(x - this.downAt.x, y - this.downAt.y) < 8;
      if (dr.fresh && tapped) return; // first tap only: wait for the second tap
      this.finishDraft();
      return;
    }
    this.changed();
  }

  newItem(type, pts) {
    const d = { id: uid(), type, pts, color: type === 'long' ? '#26a69a' : type === 'short' ? '#ef5350' : '#d4a73a', width: 2 };
    if (type === 'rect') d.color = '#2196f3';
    if (type === 'fib') d.color = '#9598a1';
    return d;
  }
  finishOnePoint(type, p) {
    const d = this.newItem(type, [p]);
    const done = () => {
      this.snapshot();
      this.items.push(d);
      this.selected = d.id;
      this.tool = 'cursor';
      this.onToolEnd?.();
      this.changed();
    };
    if (type === 'text') {
      this.askText('', (txt) => { if (txt) { d.text = txt; d.color = '#e7e5e4'; done(); } });
      this.tool = 'cursor';
      this.onToolEnd?.();
      return;
    }
    done();
  }
  finishDraft() {
    const d = this.draft;
    this.draft = null;
    if (!d) return;
    const a = this.xy(d.pts[0]), b = this.xy(d.pts[1]);
    if (a.x == null || b.x == null || Math.hypot(a.x - b.x, a.y - b.y) < 4) { this.render(); return; }
    if (d.type === 'long' || d.type === 'short') {
      const risk = d.pts[1].p - d.pts[0].p;
      d.stop = d.pts[0].p - risk; // 1:1 to start, drag the handles to change it
      if ((d.type === 'long' && risk < 0) || (d.type === 'short' && risk > 0)) { d.stop = d.pts[1].p; d.pts[1] = { t: d.pts[1].t, p: d.pts[0].p - risk }; }
    }
    this.snapshot();
    this.items.push(d);
    this.selected = d.id;
    this.tool = 'cursor';
    this.onToolEnd?.();
    this.changed();
  }
  editText(d) {
    this.askText(d.text || '', (txt) => { if (txt != null) { this.snapshot(); d.text = txt; this.changed(); } });
  }

  // ---- hit testing -----------------------------------------------------------------------------
  handlesOf(d) {
    if (d.type === 'long' || d.type === 'short') {
      const a = this.xy(d.pts[0]), b = this.xy(d.pts[1]);
      return [a, { x: b.x, y: b.y }, { x: b.x, y: this.priceToY(d.stop) }];
    }
    if (d.type === 'hline') { const { w } = this.pane(); return [{ x: Math.min(w - 30, Math.max(30, this.timeToX(d.pts[0].t) ?? w / 2)), y: this.priceToY(d.pts[0].p) }]; }
    if (d.type === 'vline') { const { h } = this.pane(); return [{ x: this.timeToX(d.pts[0].t), y: h / 2 }]; }
    return d.pts.map((q) => this.xy(q));
  }
  hitTest(x, y) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const d = this.items[i];
      const hs = this.handlesOf(d);
      if (d.id === this.selected) {
        for (let k = 0; k < hs.length; k++) if (hs[k].x != null && Math.hypot(hs[k].x - x, hs[k].y - y) <= HIT + 4) return { d, handle: k };
      }
      if (this.bodyHit(d, x, y)) return { d, handle: null };
    }
    return null;
  }
  bodyHit(d, x, y) {
    const { w, h } = this.pane();
    const [a, b] = [this.xy(d.pts[0]), d.pts[1] ? this.xy(d.pts[1]) : null];
    switch (d.type) {
      case 'hline': return Math.abs(y - a.y) <= HIT;
      case 'hray': return x >= a.x - HIT && Math.abs(y - a.y) <= HIT;
      case 'vline': return Math.abs(x - a.x) <= HIT;
      case 'trend': return segDist(x, y, a, b) <= HIT;
      case 'ray': { const e = extend(a, b, w, h); return segDist(x, y, a, e) <= HIT; }
      case 'rect': case 'fib': case 'long': case 'short': {
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
        let y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
        if (d.type === 'long' || d.type === 'short') { const s = this.priceToY(d.stop); y0 = Math.min(y0, s); y1 = Math.max(y1, s); }
        return x >= x0 - HIT && x <= x1 + HIT && y >= y0 - HIT && y <= y1 + HIT;
      }
      case 'text': {
        this.ctx.font = '600 14px system-ui, sans-serif';
        const tw = this.ctx.measureText(d.text || '').width;
        return x >= a.x - 4 && x <= a.x + tw + 8 && y >= a.y - 20 && y <= a.y + 6;
      }
      default: return false;
    }
  }

  // ---- drawing ---------------------------------------------------------------------------------------
  render() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = 0; this.paint(); });
  }
  paint() {
    const dpr = window.devicePixelRatio || 1;
    const W = this.host.clientWidth, H = this.host.clientHeight;
    if (this.canvas.width !== Math.round(W * dpr) || this.canvas.height !== Math.round(H * dpr)) {
      this.canvas.width = Math.round(W * dpr);
      this.canvas.height = Math.round(H * dpr);
      this.canvas.style.width = `${W}px`;
      this.canvas.style.height = `${H}px`;
    }
    const c = this.ctx;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    if (!this.bars().length) return;
    const { w, h } = this.pane();
    c.save();
    c.beginPath();
    c.rect(0, 0, w, h);
    c.clip();
    for (const d of this.items) this.paintItem(c, d, d.id === this.selected, w, h);
    if (this.draft) this.paintItem(c, this.draft, true, w, h);
    if (this.measure) this.paintMeasure(c, this.measure);
    c.restore();
  }
  paintItem(c, d, sel, w, h) {
    const a = this.xy(d.pts[0]);
    const b = d.pts[1] ? this.xy(d.pts[1]) : null;
    if (a.x == null || a.y == null) return;
    c.strokeStyle = d.color;
    c.fillStyle = d.color;
    c.lineWidth = d.width || 2;
    c.setLineDash(d.dash ? [6, 5] : []);
    const line = (p, q) => { c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); c.stroke(); };
    const label = (txt, x, y, bg, fg = '#0c0a09', align = 'right') => {
      c.font = '600 11px system-ui, sans-serif';
      const tw = c.measureText(txt).width + 10;
      const lx = align === 'right' ? x - tw : x;
      c.fillStyle = bg;
      roundRect(c, lx, y - 9, tw, 18, 4);
      c.fill();
      c.fillStyle = fg;
      c.textBaseline = 'middle';
      c.fillText(txt, lx + 5, y);
    };
    switch (d.type) {
      case 'trend': if (b) line(a, b); break;
      case 'ray': if (b) line(a, extend(a, b, w, h)); break;
      case 'hline': line({ x: 0, y: a.y }, { x: w, y: a.y }); label(this.fmt(d.pts[0].p), w - 4, a.y, d.color); break;
      case 'hray': line(a, { x: w, y: a.y }); label(this.fmt(d.pts[0].p), w - 4, a.y, d.color); break;
      case 'vline': line({ x: a.x, y: 0 }, { x: a.x, y: h }); break;
      case 'rect': if (b) {
        c.globalAlpha = 0.18; c.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        c.globalAlpha = 1; c.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      } break;
      case 'fib': if (b) {
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
        c.lineWidth = 1;
        for (const [lv, col] of FIB_LEVELS) {
          const p = d.pts[1].p + (d.pts[0].p - d.pts[1].p) * lv;
          const y = this.priceToY(p);
          c.strokeStyle = col;
          line({ x: x0, y }, { x: x1, y });
          c.fillStyle = col;
          c.font = '11px system-ui, sans-serif';
          c.textBaseline = 'bottom';
          c.fillText(`${lv} (${this.fmt(p)})`, x0 + 4, y - 2);
        }
        c.setLineDash([4, 4]); c.strokeStyle = '#9598a1'; line(a, b); c.setLineDash([]);
      } break;
      case 'long': case 'short': if (b) {
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x, a.x + 40);
        const ys = this.priceToY(d.stop);
        const tp = d.pts[1].p, en = d.pts[0].p, sl = d.stop;
        c.globalAlpha = 0.22;
        c.fillStyle = '#26a69a'; c.fillRect(x0, Math.min(a.y, b.y), x1 - x0, Math.abs(b.y - a.y));
        c.fillStyle = '#ef5350'; c.fillRect(x0, Math.min(a.y, ys), x1 - x0, Math.abs(ys - a.y));
        c.globalAlpha = 1;
        c.lineWidth = 1; c.strokeStyle = '#e7e5e4'; line({ x: x0, y: a.y }, { x: x1, y: a.y });
        const pct = (v) => `${(((v - en) / en) * 100).toFixed(2)}%`;
        const rr = Math.abs(sl - en) > 0 ? Math.abs(tp - en) / Math.abs(sl - en) : 0;
        label(`Target ${this.fmt(tp)} (${pct(tp)})`, x0 + 2, b.y + (tp > en ? -12 : 12), '#26a69a', '#fff', 'left');
        label(`Stop ${this.fmt(sl)} (${pct(sl)})`, x0 + 2, ys + (sl > en ? -12 : 12), '#ef5350', '#fff', 'left');
        label(`${d.type === 'long' ? 'Long' : 'Short'} ${this.fmt(en)} · R:R ${rr.toFixed(2)}`, x0 + 2, a.y + (tp > en ? 12 : -12), '#44403c', '#e7e5e4', 'left');
      } break;
      case 'text':
        c.font = '600 14px system-ui, sans-serif';
        c.textBaseline = 'alphabetic';
        c.fillStyle = d.color;
        c.fillText(d.text || '', a.x, a.y);
        if (sel) { c.strokeStyle = '#d4a73a'; c.lineWidth = 1; c.setLineDash([3, 3]); c.strokeRect(a.x - 4, a.y - 18, c.measureText(d.text || '').width + 8, 24); c.setLineDash([]); }
        break;
    }
    c.setLineDash([]);
    if (sel && d.type !== 'text') {
      for (const hpt of this.handlesOf(d)) {
        if (hpt.x == null) continue;
        c.beginPath();
        c.arc(hpt.x, hpt.y, HANDLE_R, 0, Math.PI * 2);
        c.fillStyle = '#0c0a09';
        c.fill();
        c.lineWidth = 2;
        c.strokeStyle = '#d4a73a';
        c.stroke();
      }
    }
  }
  paintMeasure(c, m) {
    const a = this.xy(m.a), b = this.xy(m.b);
    if (a.x == null || b.x == null) return;
    const up = m.b.p >= m.a.p;
    c.globalAlpha = 0.2;
    c.fillStyle = up ? '#2196f3' : '#ef5350';
    c.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    c.globalAlpha = 1;
    const dp = m.b.p - m.a.p;
    const bars = Math.round((m.b.t - m.a.t) / this.tfSec());
    const txt = `${dp >= 0 ? '+' : ''}${this.fmt(dp)} (${((dp / m.a.p) * 100).toFixed(2)}%) · ${bars} bar`;
    c.font = '600 12px system-ui, sans-serif';
    const tw = c.measureText(txt).width + 12;
    const lx = (a.x + b.x) / 2 - tw / 2, ly = up ? Math.min(a.y, b.y) - 26 : Math.max(a.y, b.y) + 6;
    c.fillStyle = up ? '#2196f3' : '#ef5350';
    roundRect(c, lx, ly, tw, 20, 4);
    c.fill();
    c.fillStyle = '#fff';
    c.textBaseline = 'middle';
    c.fillText(txt, lx + 6, ly + 10);
  }
}

function segDist(px, py, a, b) {
  if (!b || a.x == null || b.x == null) return Infinity;
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len));
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}
function extend(a, b, w, h) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (!dx && !dy) return b;
  const k = (Math.max(w, h) * 4) / Math.hypot(dx, dy);
  return { x: a.x + dx * k, y: a.y + dy * k };
}
function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
