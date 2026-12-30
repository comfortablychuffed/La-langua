// SPDX-License-Identifier: GPL-3.0-only
//
// Everything the app keeps: words, practice cards, lists, look-up history, settings, replies to
// text-style messages, prompt packs, texts answered or marked weird, words marked known, and the
// words removed in the last 30 days.
// It all fits in memory (a few thousand words), so the store loads everything at start and
// writes each change through to IndexedDB in the background. The look-up popup runs as a
// second screen with its own copy; reload() re-reads after it closes.

const DB_NAME = 'la-langua';
const DB_VERSION = 4; // 2: replies, prompts, known; 3: texts; 4: trash
export const STORES = ['words', 'cards', 'lists', 'lookups', 'kv', 'replies', 'prompts', 'known', 'texts', 'trash'];

/** In-memory backend (tests, or a browser without IndexedDB). */
export class MemoryBackend {
  constructor() {
    this.data = Object.fromEntries(STORES.map((s) => [s, new Map()]));
  }
  async loadAll() {
    return Object.fromEntries(STORES.map((s) => [s, [...this.data[s].values()].map((v) => structuredClone(v))]));
  }
  async write(ops) {
    for (const op of ops) {
      if (op.type === 'put') this.data[op.store].set(op.value.id, structuredClone(op.value));
      else if (op.type === 'delete') this.data[op.store].delete(op.id);
      else if (op.type === 'clear') this.data[op.store].clear();
    }
  }
}

/** IndexedDB backend. */
export class IdbBackend {
  constructor(idb) {
    this.idb = idb;
    this.db = null;
  }
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((resolve, reject) => {
      const req = this.idb.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      };
      req.onsuccess = () => {
        this.db = req.result;
        // another screen (the popup) upgrading the database: let it
        this.db.onversionchange = () => this.db.close();
        resolve(this.db);
      };
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('The word store is open elsewhere'));
    });
  }
  async loadAll() {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORES, 'readonly');
      const out = {};
      for (const s of STORES) {
        const req = tx.objectStore(s).getAll();
        req.onsuccess = () => (out[s] = req.result);
      }
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => reject(tx.error);
    });
  }
  async write(ops) {
    if (!ops.length) return;
    const db = await this.open();
    const names = [...new Set(ops.map((o) => o.store))];
    return new Promise((resolve, reject) => {
      const tx = db.transaction(names, 'readwrite');
      for (const op of ops) {
        const os = tx.objectStore(op.store);
        if (op.type === 'put') os.put(op.value);
        else if (op.type === 'delete') os.delete(op.id);
        else if (op.type === 'clear') os.clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('write aborted'));
    });
  }
}

export class Store {
  constructor(backend) {
    this.backend = backend;
    this.maps = Object.fromEntries(STORES.map((s) => [s, new Map()]));
    this.pending = [];
    this.flushing = null;
    this.listeners = new Set();
    this.onError = null;
  }

  static async open(backend) {
    const s = new Store(backend);
    await s.reload();
    return s;
  }

  async reload() {
    await this.flush();
    const all = await this.backend.loadAll();
    for (const name of STORES) {
      const m = new Map();
      for (const v of all[name] || []) m.set(v.id, v);
      this.maps[name] = m;
    }
    this.emit({ type: 'reload' });
  }

  get(store, id) {
    return this.maps[store].get(id);
  }
  all(store) {
    return [...this.maps[store].values()];
  }
  count(store) {
    return this.maps[store].size;
  }
  put(store, value) {
    this.maps[store].set(value.id, value);
    this.queue({ type: 'put', store, value: structuredClone(value) });
    this.emit({ type: 'put', store, id: value.id });
    return value;
  }
  delete(store, id) {
    this.maps[store].delete(id);
    this.queue({ type: 'delete', store, id });
    this.emit({ type: 'delete', store, id });
  }
  clear(store) {
    this.maps[store].clear();
    this.queue({ type: 'clear', store });
    this.emit({ type: 'clear', store });
  }

  /** Settings and other single values: kv('settings') / kv('settings', value). */
  kv(key, value) {
    if (value === undefined) return this.maps.kv.get(key)?.value;
    this.put('kv', { id: key, value });
    return value;
  }

  queue(op) {
    this.pending.push(op);
    if (!this.flushing) this.flushing = Promise.resolve().then(() => this.drain());
  }

  async drain() {
    while (this.pending.length) {
      const ops = this.pending.splice(0, this.pending.length);
      try {
        await this.backend.write(ops);
      } catch (e) {
        if (this.onError) this.onError(e);
      }
    }
    this.flushing = null;
  }

  /** Waits until every change so far is written. */
  async flush() {
    while (this.flushing) await this.flushing;
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit(ev) {
    for (const fn of this.listeners) {
      try {
        fn(ev);
      } catch {
        // a listener's problem isn't the store's
      }
    }
  }
}
