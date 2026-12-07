import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { uuidv7, type Permission } from '@tilli/core';
import { withBusiness, type Db, type Tx } from '../db/pool.js';
import { logActivity } from '../lib/activity.js';
import { asyncHandler, HttpError } from '../lib/errors.js';
import { requireBusiness, requirePermission } from '../middleware/auth.js';

const money = z.number().int('Use whole shillings').min(0).max(100_000_000);
const STATIONS = ['kitchen', 'grill', 'bar', 'none'] as const;
const MOVE_KINDS = ['opening', 'received', 'damaged', 'count_adjust', 'correction'] as const;

const ProductBody = z.object({
  categoryId: z.string().uuid(),
  name: z.string().trim().min(1).max(80),
  price: money,
  cost: money.nullable().optional(),
  vatExempt: z.boolean().default(false),
  trackStock: z.boolean().default(true),
  unit: z.string().trim().min(1).max(12).default('pc'),
  reorderLevel: z.number().int().min(0).nullable().optional(),
  barcode: z.string().trim().max(40).nullable().optional(),
  active: z.boolean().default(true),
});

/** Change stock by `qty` and record why. Used by stock routes now and by sales in sync. */
export async function moveStock(tx: Tx, m: { businessId: string; branchId: string; productId: string; kind: string; qty: number; userId?: string; reason?: string | null; refId?: string | null; unitCost?: number | null }) {
  await tx.query(
    `INSERT INTO stock_movements (id, business_id, branch_id, product_id, kind, quantity, unit_cost, reason, ref_id, user_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [uuidv7(), m.businessId, m.branchId, m.productId, m.kind, m.qty, m.unitCost ?? null, m.reason ?? null, m.refId ?? null, m.userId ?? null]);
  await tx.query(
    `INSERT INTO stock_levels (business_id, branch_id, product_id, quantity) VALUES ($1,$2,$3,$4)
     ON CONFLICT (branch_id, product_id) DO UPDATE SET quantity = stock_levels.quantity + EXCLUDED.quantity, updated_at = now()`,
    [m.businessId, m.branchId, m.productId, m.qty]);
}

function dup(e: unknown, what: string): never {
  if ((e as { code?: string }).code === '23505') throw new HttpError(409, `There is already ${what} with that name`, 'duplicate');
  throw e;
}

export function menuRoutes(db: Db) {
  const r = Router();
  const auth = requireBusiness(db);
  const anyOf = (...ps: Permission[]) => (req: Request, _res: Response, next: NextFunction) =>
    next(ps.some((p) => req.who!.permissions.includes(p)) ? undefined : new HttpError(403, 'Your role can\'t do that. Ask a manager.', 'forbidden'));

  // GET /menu?branchId= — categories and products, with the branch's price and stock.
  r.get('/menu', auth, anyOf('sell', 'stock.view', 'menu.edit'), asyncHandler(async (req, res) => {
    const who = req.who!;
    const branchId = z.string().uuid().optional().parse(req.query.branchId) ?? who.branchId;
    const out = await withBusiness(db, who.businessId, async (tx) => {
      const branch = branchId ?? (await tx.query('SELECT id FROM branches WHERE active ORDER BY created_at LIMIT 1')).rows[0]?.id;
      const categories = (await tx.query('SELECT id, name, station, sort, active FROM categories ORDER BY sort, name')).rows;
      const products = (await tx.query(
        `SELECT p.id, p.category_id, p.name, COALESCE(bp.price, p.price) AS price, p.price AS base_price, p.cost, p.vat_exempt, p.track_stock,
                p.unit, p.reorder_level, p.barcode, p.active, COALESCE(s.quantity, 0)::float AS stock
         FROM products p
         LEFT JOIN branch_prices bp ON bp.product_id = p.id AND bp.branch_id = $1
         LEFT JOIN stock_levels s ON s.product_id = p.id AND s.branch_id = $1
         ORDER BY p.name`, [branch])).rows;
      return { branchId: branch, categories, products };
    });
    res.json(out);
  }));

  r.post('/categories', auth, requirePermission('menu.edit'), asyncHandler(async (req, res) => {
    const b = z.object({ name: z.string().trim().min(1).max(40), station: z.enum(STATIONS).default('none'), sort: z.number().int().default(0) }).parse(req.body);
    const who = req.who!;
    const id = uuidv7();
    await withBusiness(db, who.businessId, async (tx) => {
      await tx.query('INSERT INTO categories (id, business_id, name, station, sort) VALUES ($1,$2,$3,$4,$5)', [id, who.businessId, b.name, b.station, b.sort]).catch((e) => dup(e, 'a category'));
      await logActivity(tx, { businessId: who.businessId, userId: who.userId, action: 'category.created', details: { name: b.name } });
    });
    res.status(201).json({ id });
  }));

  r.patch('/categories/:id', auth, requirePermission('menu.edit'), asyncHandler(async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const b = z.object({ name: z.string().trim().min(1).max(40).optional(), station: z.enum(STATIONS).optional(), sort: z.number().int().optional(), active: z.boolean().optional() }).parse(req.body);
    const who = req.who!;
    await withBusiness(db, who.businessId, async (tx) => {
      const u = await tx.query(
        `UPDATE categories SET name = COALESCE($2, name), station = COALESCE($3, station), sort = COALESCE($4, sort), active = COALESCE($5, active) WHERE id = $1`,
        [id, b.name ?? null, b.station ?? null, b.sort ?? null, b.active ?? null]).catch((e) => dup(e, 'a category'));
      if (!u.rowCount) throw new HttpError(404, 'Category not found', 'not_found');
    });
    res.status(204).end();
  }));

  r.post('/products', auth, requirePermission('menu.edit'), asyncHandler(async (req, res) => {
    const b = ProductBody.extend({ openingStock: z.number().min(0).optional() }).parse(req.body);
    const who = req.who!;
    const id = uuidv7();
    await withBusiness(db, who.businessId, async (tx) => {
      const c = await tx.query('SELECT 1 FROM categories WHERE id = $1', [b.categoryId]);
      if (!c.rowCount) throw new HttpError(400, 'Unknown category', 'bad_category');
      await tx.query(
        `INSERT INTO products (id, business_id, category_id, name, price, cost, vat_exempt, track_stock, unit, reorder_level, barcode, active)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [id, who.businessId, b.categoryId, b.name, b.price, b.cost ?? null, b.vatExempt, b.trackStock, b.unit, b.reorderLevel ?? null, b.barcode ?? null, b.active]).catch((e) => dup(e, 'a product'));
      if (b.openingStock && b.trackStock) {
        const branch = who.branchId ?? (await tx.query('SELECT id FROM branches WHERE active ORDER BY created_at LIMIT 1')).rows[0].id;
        await moveStock(tx, { businessId: who.businessId, branchId: branch, productId: id, kind: 'opening', qty: b.openingStock, userId: who.userId, unitCost: b.cost ?? null });
      }
      await logActivity(tx, { businessId: who.businessId, userId: who.userId, action: 'product.created', details: { name: b.name, price: b.price } });
    });
    res.status(201).json({ id });
  }));

  r.patch('/products/:id', auth, requirePermission('menu.edit'), asyncHandler(async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const b = ProductBody.partial().parse(req.body);
    const who = req.who!;
    await withBusiness(db, who.businessId, async (tx) => {
      const old = (await tx.query('SELECT name, price FROM products WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!old) throw new HttpError(404, 'Product not found', 'not_found');
      if (b.categoryId && !(await tx.query('SELECT 1 FROM categories WHERE id = $1', [b.categoryId])).rowCount) throw new HttpError(400, 'Unknown category', 'bad_category');
      const cols: Record<string, unknown> = { category_id: b.categoryId, name: b.name, price: b.price, cost: b.cost, vat_exempt: b.vatExempt, track_stock: b.trackStock, unit: b.unit, reorder_level: b.reorderLevel, barcode: b.barcode, active: b.active };
      const set = Object.entries(cols).filter(([, v]) => v !== undefined);
      if (set.length) {
        await tx.query(`UPDATE products SET ${set.map(([k], i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...set.map(([, v]) => v)]).catch((e) => dup(e, 'a product'));
      }
      if (b.price !== undefined && b.price !== Number(old.price)) {
        await logActivity(tx, { businessId: who.businessId, userId: who.userId, action: 'product.price_changed', details: { name: old.name, from: Number(old.price), to: b.price } });
      }
    });
    res.status(204).end();
  }));

  // PUT /products/:id/branch-price — a different price at one branch (null removes it).
  r.put('/products/:id/branch-price', auth, requirePermission('menu.edit'), asyncHandler(async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const b = z.object({ branchId: z.string().uuid(), price: money.nullable() }).parse(req.body);
    const who = req.who!;
    await withBusiness(db, who.businessId, async (tx) => {
      if (!(await tx.query('SELECT 1 FROM products WHERE id = $1', [id])).rowCount) throw new HttpError(404, 'Product not found', 'not_found');
      if (!(await tx.query('SELECT 1 FROM branches WHERE id = $1', [b.branchId])).rowCount) throw new HttpError(404, 'Branch not found', 'not_found');
      if (b.price === null) await tx.query('DELETE FROM branch_prices WHERE branch_id = $1 AND product_id = $2', [b.branchId, id]);
      else await tx.query(`INSERT INTO branch_prices (business_id, branch_id, product_id, price) VALUES ($1,$2,$3,$4)
                           ON CONFLICT (branch_id, product_id) DO UPDATE SET price = EXCLUDED.price`, [who.businessId, b.branchId, id, b.price]);
    });
    res.status(204).end();
  }));

  // POST /stock/movements — receive stock, write off damaged items, correct a count.
  r.post('/stock/movements', auth, requirePermission('stock.edit'), asyncHandler(async (req, res) => {
    const b = z.object({
      branchId: z.string().uuid(),
      productId: z.string().uuid(),
      kind: z.enum(MOVE_KINDS),
      quantity: z.number().refine((n) => n !== 0, 'Quantity can\'t be 0'),
      unitCost: money.nullable().optional(),
      reason: z.string().trim().max(200).optional(),
    }).parse(req.body);
    // Damaged always removes; received always adds.
    const qty = b.kind === 'damaged' ? -Math.abs(b.quantity) : b.kind === 'received' || b.kind === 'opening' ? Math.abs(b.quantity) : b.quantity;
    if ((b.kind === 'damaged' || b.kind === 'correction' || b.kind === 'count_adjust') && !b.reason) throw new HttpError(400, 'Say why the stock is changing', 'reason_required');
    const who = req.who!;
    const level = await withBusiness(db, who.businessId, async (tx) => {
      const p = (await tx.query('SELECT name, track_stock FROM products WHERE id = $1', [b.productId])).rows[0];
      if (!p) throw new HttpError(404, 'Product not found', 'not_found');
      if (!p.track_stock) throw new HttpError(400, `${p.name} doesn't track stock`, 'no_stock');
      if (!(await tx.query('SELECT 1 FROM branches WHERE id = $1', [b.branchId])).rowCount) throw new HttpError(404, 'Branch not found', 'not_found');
      await moveStock(tx, { businessId: who.businessId, branchId: b.branchId, productId: b.productId, kind: b.kind, qty, userId: who.userId, reason: b.reason, unitCost: b.unitCost });
      await logActivity(tx, { businessId: who.businessId, userId: who.userId, branchId: b.branchId, action: `stock.${b.kind}`, details: { product: p.name, quantity: qty, reason: b.reason } });
      return Number((await tx.query('SELECT quantity FROM stock_levels WHERE branch_id = $1 AND product_id = $2', [b.branchId, b.productId])).rows[0].quantity);
    });
    res.status(201).json({ quantity: level });
  }));

  // GET /stock/movements?productId=&branchId= — the history behind a stock number.
  r.get('/stock/movements', auth, requirePermission('stock.view'), asyncHandler(async (req, res) => {
    const q = z.object({ productId: z.string().uuid(), branchId: z.string().uuid() }).parse(req.query);
    const rows = await withBusiness(db, req.who!.businessId, async (tx) =>
      (await tx.query(`SELECT m.id, m.kind, m.quantity::float AS quantity, m.reason, m.created_at, u.name AS user_name FROM stock_movements m
                       LEFT JOIN users u ON u.id = m.user_id WHERE m.product_id = $1 AND m.branch_id = $2 ORDER BY m.created_at DESC LIMIT 200`, [q.productId, q.branchId])).rows);
    res.json({ movements: rows });
  }));

  return r;
}
