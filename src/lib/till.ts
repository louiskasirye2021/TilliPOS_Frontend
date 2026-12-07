/**
 * The offline till. Everything the staff do is applied to the local copy at
 * once and queued in the outbox; sync() sends the queue in order and pulls a
 * fresh copy. IDs are UUID v7 made here, so a resend never doubles anything.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { billTotals, uuidv7 } from '../shared';
import { api, ApiError } from './api';
import { kv, outbox, type OutboxOp } from './idb';

export interface Product { id: string; category_id: string; name: string; price: number; vat_exempt: boolean; track_stock: boolean; unit: string; stock: number }
export interface Category { id: string; name: string; station: string; sort: number }
export interface Table { id: string; name: string; area: string | null; colour: string | null; seats: number | null; sort: number }
export interface Line { id: string; order_id: string; product_id: string; name: string; unit_price: number; quantity: number; note: string | null; voided: boolean; pending?: boolean }
export interface Order { id: string; receipt_no: string; table_id: string | null; table_label: string | null; waiter_id: string; waiter: string; customer_name: string | null; discount_percent: number; total: number; opened_at: string; lines: Line[]; pending?: boolean }
export interface StaffMember { id: string; name: string; role: string; permissions: string[]; max_discount_percent: number; pin_offline?: string | null }
export interface Snapshot {
  business: { name: string; currency: string; vat_registered: boolean; vat_rate: number; tin?: string | null };
  settings?: { payments?: { methods: string[]; requireReference?: boolean }; receipt?: { header: string; footer: string; showWaiter: boolean; paperWidth: string } };
  branch: { id: string; name: string; receipt_prefix: string; day_cutoff_hour: number; address?: string | null; phone?: string | null };
  device: { id: string; number: number; lastReceipt: string | null };
  day: { id: string; day: string; starting_float: number; opened_at: string } | null;
  tables: Table[]; categories: Category[]; products: Product[]; staff: StaffMember[]; orders: Order[];
  serverTime: string;
}
export interface Rejected { id: string; type: string; error: string; at: string }

interface State { snap: Snapshot | null; pending: number; online: boolean; syncing: boolean; lastSync: string | null; rejected: Rejected[]; notes: string[]; error: string | null }
let state: State = { snap: null, pending: 0, online: navigator.onLine, syncing: false, lastSync: null, rejected: [], notes: [], error: null };
const listeners = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; listeners.forEach((l) => l()); };
/** The till's current copy (menu, open bills…), outside React. */
export const currentSnapshot = () => state.snap;
export const useTill = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);

// ------------------------------------------------------------------ local apply

const total = (o: Order, snap: Snapshot) => billTotals(o.lines.map((l) => ({ unitPrice: l.unit_price, quantity: l.quantity, voided: l.voided, vatExempt: snap.products.find((p) => p.id === l.product_id)?.vat_exempt })),
  { discountPercent: o.discount_percent, vatRegistered: snap.business.vat_registered, vatRate: snap.business.vat_rate }).total;

/** Apply one op to the local copy, the same way the server will. */
function applyLocal(snap: Snapshot, op: OutboxOp): Snapshot {
  const s: Snapshot = { ...snap, orders: snap.orders.map((o) => ({ ...o, lines: [...o.lines] })), products: snap.products.map((p) => ({ ...p })) };
  const d = op.data as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const find = (id: string) => s.orders.find((o) => o.id === id);
  const stock = (pid: string, q: number) => { const p = s.products.find((x) => x.id === pid); if (p?.track_stock) p.stock += q; };
  switch (op.type) {
    case 'order.open': {
      const who = s.staff.find((x) => x.id === op.userId);
      s.orders.push({ id: d.orderId, receipt_no: d.receiptNo, table_id: d.tableId ?? null, table_label: d.tableLabel ?? null, waiter_id: op.userId, waiter: who?.name ?? '', customer_name: d.customerName ?? null, discount_percent: 0, total: 0, opened_at: op.at, lines: [], pending: true });
      break;
    }
    case 'order.lines': {
      const o = find(d.orderId); if (!o) break;
      for (const l of d.lines) {
        const p = s.products.find((x) => x.id === l.productId);
        o.lines.push({ id: l.id, order_id: o.id, product_id: l.productId, name: p?.name ?? '?', unit_price: p?.price ?? l.unitPrice ?? 0, quantity: l.quantity, note: l.note ?? null, voided: false, pending: true });
        stock(l.productId, -l.quantity);
      }
      o.total = total(o, s);
      break;
    }
    case 'line.void': {
      for (const o of s.orders) { const l = o.lines.find((x) => x.id === d.lineId); if (l && !l.voided) { l.voided = true; stock(l.product_id, l.quantity); o.total = total(o, s); } }
      break;
    }
    case 'order.move': { const o = find(d.orderId); if (o) { o.table_id = d.tableId; o.table_label = d.tableLabel; } break; }
    case 'order.pay':
    case 'order.void': {
      const o = find(d.orderId);
      if (o && op.type === 'order.void') o.lines.filter((l) => !l.voided).forEach((l) => stock(l.product_id, l.quantity));
      s.orders = s.orders.filter((x) => x.id !== d.orderId);
      break;
    }
  }
  return s;
}

async function rebuild(base: Snapshot) {
  let snap = base;
  const ops = await outbox.all();
  for (const op of ops) snap = applyLocal(snap, op);
  set({ snap, pending: ops.length });
}

// ------------------------------------------------------------------ public actions

export async function loadTill() {
  const base = await kv.get<Snapshot>('snapshot');
  const rejected = (await kv.get<Rejected[]>('rejected')) ?? [];
  set({ rejected, lastSync: (await kv.get<string>('lastSync')) ?? null });
  if (base) await rebuild(base);
  void sync();
}

/** Queue an op made by `userId` and apply it locally straight away. */
export async function act(type: string, data: unknown, userId: string) {
  const op: OutboxOp = { id: uuidv7(), type, at: new Date().toISOString(), userId, data };
  await outbox.add(op);
  if (state.snap) set({ snap: applyLocal(state.snap, op), pending: state.pending + 1 });
  void sync();
}

export async function nextReceiptNo(): Promise<string> {
  const snap = state.snap!;
  const prefix = `${snap.branch.receipt_prefix}-T${snap.device.number}-`;
  const fromServer = snap.device.lastReceipt?.startsWith(prefix) ? Number(snap.device.lastReceipt.slice(prefix.length)) : 0;
  const n = Math.max((await kv.get<number>('receiptSeq')) ?? 0, fromServer) + 1;
  await kv.set('receiptSeq', n);
  return prefix + String(n).padStart(4, '0');
}

let running: Promise<void> | null = null;
export function sync(): Promise<void> {
  running ??= (async () => {
    set({ syncing: true });
    try {
      // Send the queue in order, a batch at a time.
      for (;;) {
        const ops = await outbox.all();
        if (!ops.length) break;
        const batch = ops.slice(0, 50);
        const r = await api<{ results: { id: string; status: string; error?: string; notes?: string[] }[] }>('/sync/push', {
          auth: false, body: { ops: batch.map(({ id, type, at, userId, data }) => ({ id, type, at, userId, data })), pending: ops.length - batch.length }, device: true,
        });
        const done: number[] = [];
        const rejected = [...state.rejected];
        const notes: string[] = [];
        r.results.forEach((res, i) => {
          if (res.status === 'retry') return;
          done.push(batch[i]!.seq!);
          if (res.status === 'rejected') rejected.unshift({ id: res.id, type: batch[i]!.type, error: res.error ?? 'Rejected', at: batch[i]!.at });
          if (res.notes) notes.push(...res.notes);
        });
        await outbox.remove(done);
        await kv.set('rejected', rejected.slice(0, 50));
        set({ rejected: rejected.slice(0, 50), notes: [...notes, ...state.notes].slice(0, 10) });
        if (done.length < batch.length) break; // something to retry later
      }
      const snap = await api<Snapshot>('/sync/pull', { device: true, auth: false });
      await kv.set('snapshot', snap);
      const now = new Date().toISOString();
      await kv.set('lastSync', now);
      set({ online: true, lastSync: now, error: null });
      window.dispatchEvent(new Event('tilli:online'));
      await rebuild(snap);
    } catch (e) {
      const offline = e instanceof ApiError && e.status === 0;
      set({ online: !offline && navigator.onLine, error: offline ? null : (e as Error).message });
    } finally {
      set({ syncing: false, pending: await outbox.count() });
      running = null;
    }
  })();
  return running;
}

/** Keep syncing every 15 seconds and whenever the connection comes back. */
export function useTillSync(active: boolean) {
  useEffect(() => {
    if (!active) return;
    void loadTill();
    const t = setInterval(() => void sync(), 15_000);
    const on = () => { set({ online: true }); void sync().then(() => window.dispatchEvent(new Event('tilli:online'))); };
    const off = () => set({ online: false });
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { clearInterval(t); window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [active]);
}

export const orderTotal = (o: Order) => (state.snap ? total(o, state.snap) : o.total);
export function previewTotal(lines: { unitPrice: number; quantity: number }[], discountPercent = 0) {
  return billTotals(lines, { discountPercent, vatRegistered: state.snap?.business.vat_registered, vatRate: state.snap?.business.vat_rate }).total;
}
