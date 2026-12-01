import { Router } from 'express';
import { z } from 'zod';
import { billTotals, businessDay, cashDifference, expectedCash, settle, uuidv7, type Permission } from '@tilli/core';
import { withBusiness, type Db, type Tx } from '../db/pool.js';
import { logActivity } from '../lib/activity.js';
import { asyncHandler, HttpError } from '../lib/errors.js';
import { requireBusiness, requireDevice, requirePermission, type Who } from '../middleware/auth.js';
import { moveStock } from './menu.js';

const uuid = z.string().uuid();
const money = z.number().int('Use whole shillings').min(0).max(1_000_000_000);
const METHODS = ['cash', 'mtn', 'airtel', 'card', 'bank', 'credit'] as const;

// ---------------------------------------------------------------- days

async function firstBranch(tx: Tx, branchId?: string | null): Promise<string> {
  const id = branchId ?? (await tx.query('SELECT id FROM branches WHERE active ORDER BY created_at LIMIT 1')).rows[0]?.id;
  if (!id || !(await tx.query('SELECT 1 FROM branches WHERE id = $1', [id])).rowCount) throw new HttpError(404, 'Branch not found', 'not_found');
  return id;
}

/** Live figures for a day: one place, used by the till, End Day and the dashboard. */
export async function daySummary(tx: Tx, dayId: string) {
  const day = (await tx.query('SELECT * FROM business_days WHERE id = $1', [dayId])).rows[0];
  if (!day) throw new HttpError(404, 'Day not found', 'not_found');
  const byMethod = Object.fromEntries(METHODS.map((m) => [m, 0])) as Record<(typeof METHODS)[number], number>;
  for (const r of (await tx.query('SELECT method, sum(amount)::bigint AS total FROM payments WHERE day_id = $1 GROUP BY method', [dayId])).rows) byMethod[r.method as keyof typeof byMethod] = Number(r.total);
  const o = (await tx.query(
    `SELECT count(*) FILTER (WHERE status IN ('paid','credit'))::int AS closed, count(*) FILTER (WHERE status = 'open')::int AS open,
            count(*) FILTER (WHERE status = 'void')::int AS voided, COALESCE(sum(total) FILTER (WHERE status IN ('paid','credit')), 0)::bigint AS sales,
            COALESCE(sum(discount) FILTER (WHERE status IN ('paid','credit')), 0)::bigint AS discounts, COALESCE(sum(total) FILTER (WHERE status = 'open'), 0)::bigint AS open_value
     FROM orders WHERE day_id = $1`, [dayId])).rows[0];
  const expected = expectedCash({ startingFloat: Number(day.starting_float), cashSales: byMethod.cash });
  const byStaff = (await tx.query(
    `SELECT u.name, COALESCE(sum(p.amount) FILTER (WHERE p.method = 'cash'), 0)::bigint AS cash,
            COALESCE(sum(p.amount) FILTER (WHERE p.method IN ('mtn','airtel')), 0)::bigint AS momo,
            COALESCE(sum(p.amount) FILTER (WHERE p.method NOT IN ('cash','mtn','airtel')), 0)::bigint AS other
     FROM payments p JOIN users u ON u.id = p.taken_by WHERE p.day_id = $1 GROUP BY u.name ORDER BY u.name`, [dayId])).rows
    .map((r) => ({ name: r.name as string, cash: Number(r.cash), momo: Number(r.momo), other: Number(r.other) }));
  const openBills = (await tx.query(`SELECT receipt_no, table_label, total FROM orders WHERE day_id = $1 AND status = 'open' ORDER BY opened_at`, [dayId])).rows
    .map((o) => ({ receiptNo: o.receipt_no as string, table: o.table_label as string | null, total: Number(o.total) }));
  const openedBy = (await tx.query('SELECT name FROM users WHERE id = $1', [day.opened_by])).rows[0]?.name ?? null;
  const tills = (await tx.query('SELECT name, last_sync_at, pending_ops FROM devices WHERE branch_id = $1 AND blocked_at IS NULL ORDER BY number', [day.branch_id])).rows
    .map((d) => ({ name: d.name as string, lastSyncAt: d.last_sync_at as string | null, pending: d.pending_ops as number }));
  return {
    day: { id: day.id, date: day.day, status: day.status, openedAt: day.opened_at, closedAt: day.closed_at, startingFloat: Number(day.starting_float), countedCash: day.counted_cash === null ? null : Number(day.counted_cash), openedBy, note: day.close_note },
    orders: { closed: o.closed, open: o.open, voided: o.voided, openValue: Number(o.open_value) },
    sales: Number(o.sales), discounts: Number(o.discounts), byMethod, byStaff, openBills, tills, expectedCash: expected,
    difference: day.counted_cash === null ? null : cashDifference(Number(day.counted_cash), Number(day.expected_cash ?? expected)),
  };
}

// ---------------------------------------------------------------- sync operations

const OpenOrder = z.object({ orderId: uuid, dayId: uuid, tableId: uuid.nullable().optional(), tableLabel: z.string().max(40).nullable().optional(), receiptNo: z.string().regex(/^[A-Z0-9-]{3,32}$/), customerName: z.string().max(80).nullable().optional() });
const AddLines = z.object({ orderId: uuid, lines: z.array(z.object({ id: uuid, productId: uuid, quantity: z.number().int().min(1).max(999), unitPrice: money.optional(), note: z.string().max(140).nullable().optional() })).min(1).max(100) });
const VoidLine = z.object({ lineId: uuid, reason: z.string().trim().min(2).max(200) });
const Pay = z.object({
  orderId: uuid,
  discountPercent: z.number().min(0).max(100).default(0),
  customerName: z.string().trim().max(80).nullable().optional(),
  customerPhone: z.string().trim().max(20).nullable().optional(),
  tenders: z.array(z.object({ id: uuid, method: z.enum(METHODS), amount: money.refine((n) => n > 0), reference: z.string().max(60).nullable().optional() })).min(1).max(6),
});
const VoidOrder = z.object({ orderId: uuid, reason: z.string().trim().min(2).max(200) });
const MoveOrder = z.object({ orderId: uuid, tableId: uuid.nullable(), tableLabel: z.string().max(40).nullable() });

export const OP_TYPES = ['order.open', 'order.lines', 'line.void', 'order.pay', 'order.void', 'order.move'] as const;
type OpType = (typeof OP_TYPES)[number];

interface OpCtx { tx: Tx; businessId: string; branchId: string; deviceId: string; user: { id: string; permissions: string[]; maxDiscount: number }; at: Date; notes: string[] }

const need = (c: OpCtx, p: Permission) => { if (!c.user.permissions.includes(p)) throw new HttpError(403, `This needs the "${p}" permission`, 'forbidden'); };

async function openOrderFor(c: OpCtx, orderId: string, lock = true) {
  const o = (await c.tx.query(`SELECT o.*, d.status AS day_status FROM orders o JOIN business_days d ON d.id = o.day_id WHERE o.id = $1 ${lock ? 'FOR UPDATE OF o' : ''}`, [orderId])).rows[0];
  if (!o) throw new HttpError(404, 'Order not found', 'not_found');
  if (o.branch_id !== c.branchId) throw new HttpError(403, 'That order belongs to another branch', 'wrong_branch');
  return o;
}

async function recalc(c: OpCtx, orderId: string, discountPercent: number) {
  const b = (await c.tx.query('SELECT vat_registered, vat_rate FROM businesses')).rows[0];
  const lines = (await c.tx.query('SELECT unit_price, quantity, vat_exempt, voided_at FROM order_lines WHERE order_id = $1', [orderId])).rows;
  const t = billTotals(lines.map((l) => ({ unitPrice: Number(l.unit_price), quantity: l.quantity, vatExempt: l.vat_exempt, voided: !!l.voided_at })), { discountPercent, vatRegistered: b.vat_registered, vatRate: Number(b.vat_rate) });
  await c.tx.query('UPDATE orders SET subtotal = $2, discount = $3, total = $4, vat = $5, discount_percent = $6 WHERE id = $1', [orderId, t.subtotal, t.discount, t.total, t.vat, discountPercent]);
  return t;
}

const handlers: Record<OpType, (c: OpCtx, data: unknown) => Promise<void>> = {
  async 'order.open'(c, data) {
    need(c, 'sell');
    const d = OpenOrder.parse(data);
    const day = (await c.tx.query('SELECT status, branch_id FROM business_days WHERE id = $1', [d.dayId])).rows[0];
    if (!day || day.branch_id !== c.branchId) throw new HttpError(400, 'Unknown business day', 'bad_day');
    if (day.status !== 'open') throw new HttpError(409, 'That day is already closed', 'day_closed');
    let label = d.tableLabel ?? null;
    if (d.tableId) {
      const t = (await c.tx.query('SELECT name, colour FROM dining_tables WHERE id = $1 AND branch_id = $2', [d.tableId, c.branchId])).rows[0];
      if (!t) throw new HttpError(400, 'Unknown table', 'bad_table');
      label ??= [t.name, t.colour].filter(Boolean).join(' ');
      const other = (await c.tx.query(`SELECT receipt_no FROM orders WHERE table_id = $1 AND status = 'open' LIMIT 1`, [d.tableId])).rows[0];
      if (other) c.notes.push(`Table ${label} already had an open bill (${other.receipt_no}). Both are kept; check the Waiting List.`);
    }
    await c.tx.query(
      `INSERT INTO orders (id, business_id, branch_id, day_id, device_id, table_id, table_label, waiter_id, receipt_no, customer_name, opened_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [d.orderId, c.businessId, c.branchId, d.dayId, c.deviceId, d.tableId ?? null, label, c.user.id, d.receiptNo, d.customerName ?? null, c.at])
      .catch((e) => { if (e.code === '23505') throw new HttpError(409, 'That receipt number or order is already used', 'duplicate_receipt'); throw e; });
  },

  async 'order.lines'(c, data) {
    need(c, 'sell');
    const d = AddLines.parse(data);
    const o = await openOrderFor(c, d.orderId);
    if (o.status !== 'open') throw new HttpError(409, `Bill ${o.receipt_no} is already ${o.status === 'void' ? 'voided' : 'paid'}`, 'order_closed');
    for (const l of d.lines) {
      const p = (await c.tx.query(
        `SELECT p.name, COALESCE(bp.price, p.price) AS price, p.vat_exempt, p.track_stock, p.active, c.station FROM products p
         JOIN categories c ON c.id = p.category_id LEFT JOIN branch_prices bp ON bp.product_id = p.id AND bp.branch_id = $2 WHERE p.id = $1`, [l.productId, c.branchId])).rows[0];
      if (!p) throw new HttpError(400, 'Unknown product', 'bad_product');
      const price = Number(p.price);
      // The server's price is the one charged; tell the till if it had an old price.
      if (l.unitPrice !== undefined && l.unitPrice !== price) c.notes.push(`${p.name} is now ${price}; the till had ${l.unitPrice}.`);
      await c.tx.query(
        `INSERT INTO order_lines (id, business_id, order_id, product_id, name, unit_price, quantity, vat_exempt, station, note, added_by, added_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [l.id, c.businessId, d.orderId, l.productId, p.name, price, l.quantity, p.vat_exempt, p.station, l.note ?? null, c.user.id, c.at]);
      if (p.track_stock) await moveStock(c.tx, { businessId: c.businessId, branchId: c.branchId, productId: l.productId, kind: 'sale', qty: -l.quantity, userId: c.user.id, refId: l.id });
    }
    await recalc(c, d.orderId, Number(o.discount_percent));
  },

  async 'line.void'(c, data) {
    need(c, 'sale.void');
    const d = VoidLine.parse(data);
    const l = (await c.tx.query('SELECT * FROM order_lines WHERE id = $1 FOR UPDATE', [d.lineId])).rows[0];
    if (!l) throw new HttpError(404, 'Line not found', 'not_found');
    const o = await openOrderFor(c, l.order_id);
    if (o.status !== 'open') throw new HttpError(409, 'Only lines on an open bill can be voided', 'order_closed');
    if (l.voided_at) return;
    await c.tx.query('UPDATE order_lines SET voided_at = $2, voided_by = $3, void_reason = $4 WHERE id = $1', [l.id, c.at, c.user.id, d.reason]);
    const tracked = (await c.tx.query('SELECT track_stock FROM products WHERE id = $1', [l.product_id])).rows[0]?.track_stock;
    if (tracked) await moveStock(c.tx, { businessId: c.businessId, branchId: c.branchId, productId: l.product_id, kind: 'sale_reversed', qty: l.quantity, userId: c.user.id, refId: l.id, reason: d.reason });
    await recalc(c, o.id, Number(o.discount_percent));
    await logActivity(c.tx, { businessId: c.businessId, branchId: c.branchId, deviceId: c.deviceId, userId: c.user.id, action: 'line.voided', details: { receipt: o.receipt_no, item: l.name, quantity: l.quantity, reason: d.reason } });
  },

  async 'order.pay'(c, data) {
    need(c, 'sell');
    const d = Pay.parse(data);
    const o = await openOrderFor(c, d.orderId);
    if (o.status !== 'open') throw new HttpError(409, `Bill ${o.receipt_no} is already ${o.status === 'void' ? 'voided' : 'paid'}`, 'order_closed');
    if (o.day_status !== 'open') throw new HttpError(409, 'That day is already closed', 'day_closed');
    if (d.discountPercent > 0) {
      if (!c.user.permissions.includes('discount.any') && !(c.user.permissions.includes('discount.small') && d.discountPercent <= c.user.maxDiscount)) {
        throw new HttpError(403, `Your role can give at most ${c.user.permissions.includes('discount.small') ? c.user.maxDiscount : 0}% off`, 'discount_too_big');
      }
    }
    const t = await recalc(c, o.id, d.discountPercent);
    if (t.total === 0 && d.tenders.length) throw new HttpError(400, 'There is nothing to pay on this bill', 'empty_bill');
    const ps = (await c.tx.query(`SELECT value FROM settings WHERE branch_id IS NULL AND key = 'payments'`)).rows[0]?.value as { methods: string[]; requireReference?: boolean } | undefined;
    if (ps) {
      const off = d.tenders.find((x) => !ps.methods.includes(x.method));
      if (off) throw new HttpError(400, `${off.method === 'mtn' ? 'MTN MoMo' : off.method === 'airtel' ? 'Airtel Money' : off.method} isn't switched on for this business`, 'method_off');
      if (ps.requireReference !== false && d.tenders.some((x) => ['mtn', 'airtel', 'card', 'bank'].includes(x.method) && !x.reference?.trim())) {
        throw new HttpError(400, 'Enter the transaction ID for Mobile Money, card and bank payments', 'reference_required');
      }
    }
    const isCredit = d.tenders.some((x) => x.method === 'credit');
    if (isCredit && !d.customerName) throw new HttpError(400, 'A credit sale needs the customer\'s name', 'customer_required');
    let s: ReturnType<typeof settle>;
    try { s = settle(t.total, d.tenders); } catch (e) { throw new HttpError(400, (e as Error).message, 'bad_payment'); }
    for (const [i, x] of d.tenders.entries()) {
      await c.tx.query(
        `INSERT INTO payments (id, business_id, order_id, branch_id, day_id, method, tendered, amount, reference, taken_by, taken_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [x.id, c.businessId, o.id, c.branchId, o.day_id, x.method, x.amount, s.applied[i], x.reference ?? null, c.user.id, c.at]);
    }
    await c.tx.query(`UPDATE orders SET status = $2, closed_at = $3, closed_by = $4, customer_name = COALESCE($5, customer_name), customer_phone = COALESCE($6, customer_phone) WHERE id = $1`,
      [o.id, isCredit ? 'credit' : 'paid', c.at, c.user.id, d.customerName ?? null, d.customerPhone ?? null]);
    if (d.discountPercent > 0) await logActivity(c.tx, { businessId: c.businessId, branchId: c.branchId, deviceId: c.deviceId, userId: c.user.id, action: 'order.discounted', details: { receipt: o.receipt_no, percent: d.discountPercent, amount: t.discount } });
  },

  async 'order.void'(c, data) {
    need(c, 'sale.void');
    const d = VoidOrder.parse(data);
    const o = await openOrderFor(c, d.orderId);
    if (o.status !== 'open') throw new HttpError(409, 'Only an open bill can be voided. Paid bills are refunded.', 'order_closed');
    const lines = (await c.tx.query(
      `SELECT l.id, l.product_id, l.quantity, p.track_stock FROM order_lines l JOIN products p ON p.id = l.product_id WHERE l.order_id = $1 AND l.voided_at IS NULL`, [o.id])).rows;
    for (const l of lines) {
      await c.tx.query('UPDATE order_lines SET voided_at = $2, voided_by = $3, void_reason = $4 WHERE id = $1', [l.id, c.at, c.user.id, d.reason]);
      if (l.track_stock) await moveStock(c.tx, { businessId: c.businessId, branchId: c.branchId, productId: l.product_id, kind: 'sale_reversed', qty: l.quantity, userId: c.user.id, refId: l.id, reason: d.reason });
    }
    await c.tx.query(`UPDATE orders SET status = 'void', void_reason = $2, closed_at = $3, closed_by = $4, subtotal = 0, discount = 0, total = 0, vat = 0 WHERE id = $1`, [o.id, d.reason, c.at, c.user.id]);
    await logActivity(c.tx, { businessId: c.businessId, branchId: c.branchId, deviceId: c.deviceId, userId: c.user.id, action: 'order.voided', details: { receipt: o.receipt_no, total: Number(o.total), reason: d.reason } });
  },

  async 'order.move'(c, data) {
    need(c, 'sell');
    const d = MoveOrder.parse(data);
    const o = await openOrderFor(c, d.orderId);
    if (o.status !== 'open') throw new HttpError(409, 'Only an open bill can be moved', 'order_closed');
    if (d.tableId && !(await c.tx.query('SELECT 1 FROM dining_tables WHERE id = $1 AND branch_id = $2', [d.tableId, c.branchId])).rowCount) throw new HttpError(400, 'Unknown table', 'bad_table');
    await c.tx.query('UPDATE orders SET table_id = $2, table_label = $3 WHERE id = $1', [o.id, d.tableId, d.tableLabel]);
    await logActivity(c.tx, { businessId: c.businessId, branchId: c.branchId, deviceId: c.deviceId, userId: c.user.id, action: 'order.moved', details: { receipt: o.receipt_no, from: o.table_label, to: d.tableLabel } });
  },
};

const PushBody = z.object({
  pending: z.number().int().min(0).default(0),   // ops still waiting on the till after this batch
  ops: z.array(z.object({ id: uuid, type: z.enum(OP_TYPES), at: z.string().datetime({ offset: true }), userId: uuid.optional(), data: z.unknown() })).max(200),
});

// ---------------------------------------------------------------- routes

export function serviceRoutes(db: Db) {
  const r = Router();
  const auth = requireBusiness(db);
  const device = requireDevice(db);
  const sameBusiness = (req: { who?: Who; device?: { businessId: string; deviceId: string } }, _res: unknown, next: (e?: unknown) => void) =>
    next(req.who!.businessId !== req.device!.businessId ? new HttpError(403, 'This till belongs to another business', 'wrong_business')
      : req.who!.deviceId && req.who!.deviceId !== req.device!.deviceId ? new HttpError(403, 'You signed in on a different till', 'wrong_device')
      : undefined);

  // ----- tables
  r.get('/tables', auth, asyncHandler(async (req, res) => {
    const who = req.who!;
    const rows = await withBusiness(db, who.businessId, async (tx) => {
      const branchId = await firstBranch(tx, (req.query.branchId as string) || who.branchId);
      return (await tx.query('SELECT id, name, area, colour, seats, sort, active FROM dining_tables WHERE branch_id = $1 ORDER BY sort, area NULLS FIRST, name', [branchId])).rows;
    });
    res.json({ tables: rows });
  }));

  r.post('/tables', auth, requirePermission('settings.manage'), asyncHandler(async (req, res) => {
    const b = z.object({
      branchId: uuid.optional(),
      tables: z.array(z.object({ name: z.string().trim().min(1).max(30), area: z.string().trim().max(30).nullable().optional(), colour: z.string().trim().max(20).nullable().optional(), seats: z.number().int().min(1).max(100).nullable().optional() })).min(1).max(200),
    }).parse(req.body);
    const who = req.who!;
    const ids = await withBusiness(db, who.businessId, async (tx) => {
      const branchId = await firstBranch(tx, b.branchId);
      const base = Number((await tx.query('SELECT COALESCE(max(sort), 0) AS s FROM dining_tables WHERE branch_id = $1', [branchId])).rows[0].s);
      const out: string[] = [];
      for (const [i, t] of b.tables.entries()) {
        const id = uuidv7();
        await tx.query('INSERT INTO dining_tables (id, business_id, branch_id, name, area, colour, seats, sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
          [id, who.businessId, branchId, t.name, t.area ?? null, t.colour ?? null, t.seats ?? null, base + i + 1])
          .catch((e) => { if (e.code === '23505') throw new HttpError(409, `Table ${t.name}${t.colour ? ' ' + t.colour : ''} already exists`, 'duplicate'); throw e; });
        out.push(id);
      }
      await logActivity(tx, { businessId: who.businessId, userId: who.userId, branchId, action: 'tables.added', details: { count: b.tables.length } });
      return out;
    });
    res.status(201).json({ ids });
  }));

  r.patch('/tables/:id', auth, requirePermission('settings.manage'), asyncHandler(async (req, res) => {
    const id = uuid.parse(req.params.id);
    const b = z.object({ name: z.string().trim().min(1).max(30).optional(), area: z.string().trim().max(30).nullable().optional(), colour: z.string().trim().max(20).nullable().optional(), seats: z.number().int().nullable().optional(), active: z.boolean().optional() }).parse(req.body);
    await withBusiness(db, req.who!.businessId, async (tx) => {
      const set = Object.entries({ name: b.name, area: b.area, colour: b.colour, seats: b.seats, active: b.active }).filter(([, v]) => v !== undefined);
      if (!set.length) return;
      const u = await tx.query(`UPDATE dining_tables SET ${set.map(([k], i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...set.map(([, v]) => v)]);
      if (!u.rowCount) throw new HttpError(404, 'Table not found', 'not_found');
    });
    res.status(204).end();
  }));

  // ----- business days
  r.get('/days/current', auth, asyncHandler(async (req, res) => {
    const who = req.who!;
    const out = await withBusiness(db, who.businessId, async (tx) => {
      const branchId = await firstBranch(tx, (req.query.branchId as string) || who.branchId);
      const d = (await tx.query(`SELECT id FROM business_days WHERE branch_id = $1 AND status = 'open'`, [branchId])).rows[0];
      return d ? daySummary(tx, d.id) : null;
    });
    res.json({ current: out });
  }));

  r.post('/days/open', auth, requirePermission('day.end'), asyncHandler(async (req, res) => {
    const b = z.object({ branchId: uuid.optional(), startingFloat: money }).parse(req.body);
    const who = req.who!;
    const out = await withBusiness(db, who.businessId, async (tx) => {
      const branchId = await firstBranch(tx, b.branchId ?? who.branchId);
      const br = (await tx.query('SELECT b.day_cutoff_hour, z.time_zone FROM branches b CROSS JOIN businesses z WHERE b.id = $1', [branchId])).rows[0];
      if ((await tx.query(`SELECT 1 FROM business_days WHERE branch_id = $1 AND status = 'open'`, [branchId])).rowCount) throw new HttpError(409, 'A day is already open at this branch', 'day_open');
      const date = businessDay(new Date(), { timeZone: br.time_zone, cutoffHour: br.day_cutoff_hour });
      if ((await tx.query('SELECT 1 FROM business_days WHERE branch_id = $1 AND day = $2', [branchId, date])).rowCount) {
        throw new HttpError(409, `The day for ${date} was already closed. It opens again after ${String(br.day_cutoff_hour).padStart(2, '0')}:00.`, 'day_done');
      }
      const id = uuidv7();
      await tx.query('INSERT INTO business_days (id, business_id, branch_id, day, opened_by, starting_float) VALUES ($1,$2,$3,$4,$5,$6)', [id, who.businessId, branchId, date, who.userId, b.startingFloat]);
      // Bills left open when the last day ended carry over to this one.
      const carried = await tx.query(`UPDATE orders SET day_id = $1 WHERE branch_id = $2 AND status = 'open' AND day_id <> $1`, [id, branchId]);
      if (carried.rowCount) await logActivity(tx, { businessId: who.businessId, userId: who.userId, branchId, action: 'day.bills_carried', details: { count: carried.rowCount } });
      await logActivity(tx, { businessId: who.businessId, userId: who.userId, branchId, deviceId: who.deviceId, action: 'day.opened', details: { date, startingFloat: b.startingFloat } });
      return daySummary(tx, id);
    });
    res.status(201).json(out);
  }));

  r.post('/days/:id/close', auth, requirePermission('day.end'), asyncHandler(async (req, res) => {
    const id = uuid.parse(req.params.id);
    const b = z.object({ countedCash: money, note: z.string().trim().max(300).optional(), force: z.boolean().default(false) }).parse(req.body);
    const who = req.who!;
    const out = await withBusiness(db, who.businessId, async (tx) => {
      const day = (await tx.query('SELECT * FROM business_days WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!day) throw new HttpError(404, 'Day not found', 'not_found');
      if (day.status !== 'open') throw new HttpError(409, 'This day is already closed', 'day_closed');
      // Open bills don't block End Day: they move to the next day when it opens (as in the accepted design).
      const open = (await tx.query(`SELECT receipt_no, table_label, total FROM orders WHERE day_id = $1 AND status = 'open' ORDER BY opened_at`, [id])).rows;
      const waiting = (await tx.query(`SELECT name, pending_ops, last_sync_at FROM devices WHERE branch_id = $1 AND blocked_at IS NULL AND pending_ops > 0`, [day.branch_id])).rows;
      if (waiting.length && !(b.force && who.permissions.includes('approve'))) {
        throw new HttpError(409, `${waiting.map((w) => w.name).join(', ')} still ${waiting.length === 1 ? 'has' : 'have'} sales to send. Bring ${waiting.length === 1 ? 'it' : 'them'} online first.`, 'tills_not_synced',
          { tills: waiting.map((w) => ({ name: w.name, pending: w.pending_ops, lastSyncAt: w.last_sync_at })) });
      }
      const s = await daySummary(tx, id);
      await tx.query(`UPDATE business_days SET status = 'closed', closed_at = now(), closed_by = $2, expected_cash = $3, counted_cash = $4, close_note = $5 WHERE id = $1`,
        [id, who.userId, s.expectedCash, b.countedCash, b.note ?? null]);
      await logActivity(tx, { businessId: who.businessId, userId: who.userId, branchId: day.branch_id, deviceId: who.deviceId, action: 'day.closed',
        details: { date: day.day, expected: s.expectedCash, counted: b.countedCash, difference: cashDifference(b.countedCash, s.expectedCash), forced: waiting.length > 0, carriedBills: open.length, note: b.note } });
      return { ...(await daySummary(tx, id)), carried: open.map((o) => ({ receiptNo: o.receipt_no, table: o.table_label, total: Number(o.total) })) };
    });
    res.json(out);
  }));

  r.get('/days/:id', auth, requirePermission('reports.view'), asyncHandler(async (req, res) => {
    const id = uuid.parse(req.params.id);
    res.json(await withBusiness(db, req.who!.businessId, (tx) => daySummary(tx, id)));
  }));

  // ----- orders (read)
  r.get('/orders', auth, requirePermission('sell'), asyncHandler(async (req, res) => {
    const q = z.object({ status: z.enum(['open', 'paid', 'credit', 'void']).optional(), dayId: uuid.optional() }).parse(req.query);
    const who = req.who!;
    const rows = await withBusiness(db, who.businessId, async (tx) => {
      const branchId = await firstBranch(tx, who.branchId);
      return (await tx.query(
        `SELECT o.id, o.receipt_no, o.table_id, o.table_label, o.status, o.total, o.customer_name, o.opened_at, o.closed_at, u.name AS waiter
         FROM orders o JOIN users u ON u.id = o.waiter_id
         WHERE o.branch_id = $1 AND ($2::text IS NULL OR o.status = $2) AND ($3::uuid IS NULL OR o.day_id = $3)
         ORDER BY o.opened_at DESC LIMIT 500`, [branchId, q.status ?? null, q.dayId ?? null])).rows;
    });
    res.json({ orders: rows });
  }));

  r.get('/orders/:id', auth, requirePermission('sell'), asyncHandler(async (req, res) => {
    const id = uuid.parse(req.params.id);
    const out = await withBusiness(db, req.who!.businessId, async (tx) => {
      const o = (await tx.query('SELECT o.*, u.name AS waiter FROM orders o JOIN users u ON u.id = o.waiter_id WHERE o.id = $1', [id])).rows[0];
      if (!o) throw new HttpError(404, 'Order not found', 'not_found');
      const lines = (await tx.query('SELECT id, product_id, name, unit_price, quantity, note, station, added_at, voided_at, void_reason FROM order_lines WHERE order_id = $1 ORDER BY added_at, id', [id])).rows;
      const payments = (await tx.query('SELECT id, method, tendered, amount, reference, taken_at FROM payments WHERE order_id = $1 ORDER BY taken_at', [id])).rows;
      return { ...o, lines, payments };
    });
    res.json(out);
  }));

  // ----- sync
  // POST /sync/push — a till sends what it did (often offline). Each op is applied
  // in its own transaction; resent ops are recognised by id and skipped.
  r.post('/sync/push', device, auth, sameBusiness, asyncHandler(async (req, res) => {
    const b = PushBody.parse(req.body);
    const who = req.who!, dev = req.device!;
    const results: { id: string; status: 'ok' | 'duplicate' | 'rejected' | 'retry'; error?: string; code?: string; notes?: string[] }[] = [];
    let retryLeft = 0;
    for (const op of b.ops) {
      try {
        const out = await withBusiness(db, who.businessId, async (tx) => {
          if ((await tx.query('SELECT 1 FROM sync_ops WHERE id = $1', [op.id])).rowCount) return { status: 'duplicate' as const };
          // The person who did it on the till (another staff member may be signed in when it syncs).
          const actorId = op.userId ?? who.userId;
          const u = (await tx.query(
            `SELECT u.id, r.permissions, r.max_discount_percent FROM users u JOIN roles r ON r.id = u.role_id
             LEFT JOIN user_branches ub ON ub.user_id = u.id AND ub.branch_id = $2 WHERE u.id = $1 AND u.active AND (ub.user_id IS NOT NULL OR r.is_owner)`, [actorId, dev.branchId])).rows[0];
          if (!u) throw new HttpError(403, 'That person can\'t sell at this branch', 'bad_user');
          const c: OpCtx = { tx, businessId: who.businessId, branchId: dev.branchId, deviceId: dev.deviceId, user: { id: u.id, permissions: u.permissions, maxDiscount: u.max_discount_percent }, at: new Date(op.at), notes: [] };
          await tx.query('SAVEPOINT op');
          try {
            await handlers[op.type](c, op.data);
          } catch (e) {
            if (!(e instanceof HttpError) && !(e instanceof z.ZodError)) throw e;
            await tx.query('ROLLBACK TO SAVEPOINT op');
            const msg = e instanceof HttpError ? e.message : 'Some details were missing or wrong';
            await tx.query(`INSERT INTO sync_ops (id, business_id, device_id, type, result, error) VALUES ($1,$2,$3,$4,'rejected',$5)`, [op.id, who.businessId, dev.deviceId, op.type, msg]);
            await logActivity(tx, { businessId: who.businessId, branchId: dev.branchId, deviceId: dev.deviceId, userId: u.id, action: 'sync.rejected', details: { type: op.type, error: msg } });
            return { status: 'rejected' as const, error: msg, code: e instanceof HttpError ? e.code : 'invalid' };
          }
          await tx.query(`INSERT INTO sync_ops (id, business_id, device_id, type, result) VALUES ($1,$2,$3,$4,'ok')`, [op.id, who.businessId, dev.deviceId, op.type]);
          return { status: 'ok' as const, notes: c.notes.length ? c.notes : undefined };
        });
        results.push({ id: op.id, ...out });
      } catch (e) {
        if (e instanceof HttpError && e.code === 'bad_user') { results.push({ id: op.id, status: 'rejected', error: e.message, code: e.code }); continue; }
        console.error('sync op failed', op.type, e);
        results.push({ id: op.id, status: 'retry' });
        retryLeft++;
      }
    }
    await withBusiness(db, who.businessId, (tx) => tx.query('UPDATE devices SET last_sync_at = now(), last_seen_at = now(), pending_ops = $2 WHERE id = $1', [dev.deviceId, b.pending + retryLeft]));
    res.json({ results, serverTime: new Date().toISOString() });
  }));

  // GET /sync/pull — what a till needs to work offline: the open day, tables, menu and open bills.
  r.get('/sync/pull', device, auth, sameBusiness, asyncHandler(async (req, res) => {
    const who = req.who!, dev = req.device!;
    const out = await withBusiness(db, who.businessId, async (tx) => {
      const business = (await tx.query('SELECT name, currency, time_zone, vat_registered, vat_rate FROM businesses')).rows[0];
      const settings = Object.fromEntries((await tx.query(`SELECT key, value FROM settings WHERE branch_id IS NULL AND key IN ('payments', 'receipt')`)).rows.map((r) => [r.key, r.value]));
      const branch = (await tx.query('SELECT id, name, table_scheme, day_cutoff_hour, receipt_prefix FROM branches WHERE id = $1', [dev.branchId])).rows[0];
      const device = (await tx.query('SELECT number FROM devices WHERE id = $1', [dev.deviceId])).rows[0];
      const lastReceipt = (await tx.query(`SELECT receipt_no FROM orders WHERE device_id = $1 ORDER BY opened_at DESC, receipt_no DESC LIMIT 1`, [dev.deviceId])).rows[0]?.receipt_no ?? null;
      const day = (await tx.query(`SELECT id, day, starting_float, opened_at FROM business_days WHERE branch_id = $1 AND status = 'open'`, [dev.branchId])).rows[0] ?? null;
      const tables = (await tx.query('SELECT id, name, area, colour, seats, sort FROM dining_tables WHERE branch_id = $1 AND active ORDER BY sort, name', [dev.branchId])).rows;
      const categories = (await tx.query('SELECT id, name, station, sort FROM categories WHERE active ORDER BY sort, name')).rows;
      const products = (await tx.query(
        `SELECT p.id, p.category_id, p.name, COALESCE(bp.price, p.price) AS price, p.vat_exempt, p.track_stock, p.unit, COALESCE(s.quantity, 0)::float AS stock
         FROM products p LEFT JOIN branch_prices bp ON bp.product_id = p.id AND bp.branch_id = $1
         LEFT JOIN stock_levels s ON s.product_id = p.id AND s.branch_id = $1 WHERE p.active ORDER BY p.name`, [dev.branchId])).rows;
      const orders = day ? (await tx.query(
        `SELECT o.id, o.receipt_no, o.table_id, o.table_label, o.waiter_id, u.name AS waiter, o.customer_name, o.discount_percent::float AS discount_percent, o.total, o.opened_at
         FROM orders o JOIN users u ON u.id = o.waiter_id WHERE o.day_id = $1 AND o.status = 'open' ORDER BY o.opened_at`, [day.id])).rows : [];
      const lines = orders.length ? (await tx.query(
        `SELECT id, order_id, product_id, name, unit_price, quantity, note, voided_at IS NOT NULL AS voided FROM order_lines WHERE order_id = ANY($1) ORDER BY added_at, id`, [orders.map((o) => o.id)])).rows : [];
      const staff = (await tx.query(
        `SELECT u.id, u.name, r.name AS role, r.permissions, r.max_discount_percent FROM users u JOIN roles r ON r.id = u.role_id
         JOIN user_branches ub ON ub.user_id = u.id AND ub.branch_id = $1 WHERE u.active`, [dev.branchId])).rows;
      return {
        business: { ...business, vat_rate: Number(business.vat_rate) }, settings, branch, device: { id: dev.deviceId, number: device.number, lastReceipt }, day, tables, categories, products, staff,
        orders: orders.map((o) => ({ ...o, lines: lines.filter((l) => l.order_id === o.id) })),
      };
    });
    res.json({ ...out, serverTime: new Date().toISOString() });
  }));

  return r;
}
