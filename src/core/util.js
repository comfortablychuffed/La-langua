// SPDX-License-Identifier: GPL-3.0-only
// Small helpers used everywhere.

export const MIN = 60 * 1000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

/** A short random id with a prefix: "w_k3j9x2a1". */
export function uid(prefix) {
  const r = Math.random().toString(36).slice(2, 10);
  const t = Date.now().toString(36).slice(-4);
  return `${prefix}_${t}${r}`;
}

/** "2026-12-17" in local time. */
export function dayKey(ms = Date.now()) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Midnight (local) at the start of the day of ms. */
export function startOfDay(ms = Date.now()) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Escapes text for HTML. */
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** "in 3 days", "2 h ago" style text for a time. */
export function relTime(ms, now = Date.now()) {
  const d = ms - now;
  const a = Math.abs(d);
  let t;
  if (a < MIN) t = 'now';
  else if (a < HOUR) t = `${Math.round(a / MIN)} min`;
  else if (a < DAY) t = `${Math.round(a / HOUR)} h`;
  else if (a < 30 * DAY) t = `${Math.round(a / DAY)} d`;
  else if (a < 365 * DAY) t = `${Math.round(a / (30 * DAY))} mo`;
  else t = `${Math.round(a / (365 * DAY))} y`;
  if (t === 'now') return 'now';
  return d > 0 ? `in ${t}` : `${t} ago`;
}

/** "8:00 AM" from minutes after midnight. */
export function clock(minutes) {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  const ampm = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

/** "45 min", "2 h", "1 h 30 min" from minutes. */
export function everyText(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h ? `${h} h` : '', m || !h ? `${m} min` : ''].filter(Boolean).join(' ');
}

/** Minutes from what's typed: "45", "45 min", "2 h", "1.5 h", "1:30", "1 h 30"; null if it isn't a time. */
export function parseEvery(text) {
  const t = String(text || '').trim().toLowerCase().replace(',', '.');
  let m = /^(\d+):([0-5]\d)$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = /^(\d+(?:\.\d+)?)\s*h(?:ours?|rs?|r)?\s*(?:and\s*)?(?:(\d+)\s*(?:m(?:in(?:ute)?s?)?)?)?$/.exec(t);
  if (m) return Math.round(Number(m[1]) * 60) + Number(m[2] || 0);
  m = /^(\d+)\s*(?:m(?:in(?:ute)?s?)?)?$/.exec(t);
  return m ? Number(m[1]) : null;
}

/** "12.17.26-0742" style stamp for file names, like the CSV files' dates. */
export function fileStamp(ms = Date.now()) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}.${d.getDate()}.${String(d.getFullYear()).slice(-2)}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/** Fisher-Yates shuffle (copy). */
export function shuffle(list, rnd = Math.random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Picks one item with weights: [[item, weight], ...]. */
export function weighted(pairs, rnd = Math.random) {
  const total = pairs.reduce((s, [, w]) => s + Math.max(0, w), 0);
  if (total <= 0) return pairs.length ? pairs[0][0] : null;
  let r = rnd() * total;
  for (const [item, w] of pairs) {
    r -= Math.max(0, w);
    if (r <= 0) return item;
  }
  return pairs[pairs.length - 1][0];
}

/** Plural helper: plural(3, 'word') -> "3 words". */
export function plural(n, one, many = one + 's') {
  return `${n} ${n === 1 ? one : many}`;
}

/** Base64 <-> bytes, for files passed through the native side. */
export function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function bytesToB64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(bin);
}
export function textToB64(text) {
  return bytesToB64(new TextEncoder().encode(text));
}
