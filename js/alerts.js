// Price alerts, checked against live quotes while the app is open.

import { BY_ID } from './symbols.js?v=6';
import { subscribeQuote } from './data.js?v=6';

const KEY = 'pc.alerts';
const LOG_KEY = 'pc.alertlog';
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

export const CONDS = { cross: 'Menyilang', up: 'Menyilang ke atas', down: 'Menyilang ke bawah' };

export class Alerts {
  constructor({ onFire, onChange }) {
    this.list = load(KEY, []);
    this.log = load(LOG_KEY, []);
    this.onFire = onFire;
    this.onChange = onChange;
    this.subs = new Map(); // symbol → { unsub, last }
    this.sync();
  }
  persist() { save(KEY, this.list); save(LOG_KEY, this.log.slice(0, 100)); this.sync(); this.onChange?.(); }
  add(a) {
    this.list.unshift({ id: Date.now().toString(36), active: true, created: Date.now(), cond: 'cross', ...a });
    this.persist();
  }
  /** Seed the last known price so a crossing right after creation is not missed. */
  seed(sym, price) { const s = this.subs.get(sym); if (s && s.last == null && Number.isFinite(price)) s.last = price; }
  remove(id) { this.list = this.list.filter((a) => a.id !== id); this.persist(); }
  toggle(id) { const a = this.list.find((x) => x.id === id); if (a) { a.active = !a.active; this.persist(); } }
  forSymbol(sym) { return this.list.filter((a) => a.sym === sym && a.active); }

  sync() {
    const need = new Set(this.list.filter((a) => a.active).map((a) => a.sym));
    for (const [sym, s] of this.subs) if (!need.has(sym)) { s.unsub(); this.subs.delete(sym); }
    for (const sym of need) {
      if (this.subs.has(sym) || !BY_ID[sym]) continue;
      const s = { last: null, unsub: () => {} };
      s.unsub = subscribeQuote(BY_ID[sym], (q) => this.check(sym, s, q.price));
      this.subs.set(sym, s);
    }
  }
  check(sym, s, price) {
    const prev = s.last;
    s.last = price;
    if (prev == null) return;
    let fired = false;
    for (const a of this.list) {
      if (!a.active || a.sym !== sym) continue;
      const up = prev < a.price && price >= a.price;
      const down = prev > a.price && price <= a.price;
      const hit = a.cond === 'up' ? up : a.cond === 'down' ? down : up || down;
      if (!hit) continue;
      a.active = false;
      a.firedAt = Date.now();
      this.log.unshift({ sym, price: a.price, at: Date.now(), msg: a.msg || '', dir: up ? 'up' : 'down', last: price });
      fired = true;
      this.onFire?.(a, price, up ? 'up' : 'down');
    }
    if (fired) this.persist();
  }
}

// ---- notification helpers ------------------------------------------------------------
let audio;
export function beep() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const t = audio.currentTime;
    for (const [i, f] of [[0, 880], [0.18, 1175], [0.36, 1568]]) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = f;
      o.type = 'sine';
      g.gain.setValueAtTime(0.0001, t + i);
      g.gain.exponentialRampToValueAtTime(0.25, t + i + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i + 0.16);
      o.connect(g).connect(audio.destination);
      o.start(t + i);
      o.stop(t + i + 0.18);
    }
  } catch {}
}
export function unlockAudio() { try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume?.(); } catch {} }

export async function askNotify() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'default') { try { return await Notification.requestPermission(); } catch { return 'denied'; } }
  return Notification.permission;
}
export async function notify(title, body) {
  try { navigator.vibrate?.([200, 100, 200]); } catch {}
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) { reg.showNotification(title, { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: `pc-${Date.now()}` }); return; }
  } catch {}
  try { new Notification(title, { body, icon: 'icons/icon-192.png' }); } catch {}
}
