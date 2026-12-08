/** A tiny IndexedDB key-value store. The till keeps its menu, open bills and
 *  the outbox of unsent work here, so a whole night offline loses nothing. */
const DB = 'tilli-till';
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true }); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}

function req<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return open().then((db) => new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const r = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(r.result as T);
    tx.onerror = () => reject(tx.error);
  }));
}

export const kv = {
  get: <T>(k: string) => req<T | undefined>('kv', 'readonly', (s) => s.get(k)),
  set: (k: string, v: unknown) => req<void>('kv', 'readwrite', (s) => s.put(v, k)),
};

export interface OutboxOp { seq?: number; id: string; type: string; at: string; userId: string; approvedBy?: string; data: unknown }
export const outbox = {
  add: (op: OutboxOp) => req<number>('outbox', 'readwrite', (s) => s.add(op)),
  all: () => req<OutboxOp[]>('outbox', 'readonly', (s) => s.getAll()),
  remove: (seqs: number[]) => open().then((db) => new Promise<void>((resolve, reject) => {
    const tx = db.transaction('outbox', 'readwrite');
    seqs.forEach((q) => tx.objectStore('outbox').delete(q));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  })),
  count: () => req<number>('outbox', 'readonly', (s) => s.count()),
};
