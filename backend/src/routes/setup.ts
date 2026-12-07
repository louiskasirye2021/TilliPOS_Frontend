import { Router } from 'express';
import { z } from 'zod';
import { uuidv7 } from '@tilli/core';
import { withBusiness, type Db, type Tx } from '../db/pool.js';
import { logActivity } from '../lib/activity.js';
import { asyncHandler, HttpError } from '../lib/errors.js';
import { requireBusiness, requirePermission } from '../middleware/auth.js';

const KINDS = ['bar', 'restaurant', 'cafe', 'lounge', 'hotel_bar', 'takeaway', 'retail'] as const;
const SCHEMES = ['numbers', 'number_colour', 'area_number', 'names', 'rooms', 'none'] as const;

/** Settings the setup wizard and Admin read and write. Anything else is refused. */
const SETTINGS = {
  setup: z.object({ step: z.number().int().min(1).max(6), done: z.boolean() }),
  receipt: z.object({
    header: z.string().max(200).default(''),
    footer: z.string().max(200).default('Thank you. Come again!'),
    showWaiter: z.boolean().default(true),
    paperWidth: z.enum(['58', '80']).default('80'),
  }),
  payments: z.object({
    methods: z.array(z.enum(['cash', 'mtn', 'airtel', 'card', 'bank', 'credit'])).min(1),
    mtnNumber: z.string().max(20).nullable().optional(),
    airtelNumber: z.string().max(20).nullable().optional(),
    requireReference: z.boolean().default(true),
  }),
} as const;
type SettingKey = keyof typeof SETTINGS;

/** Ready-made menus to start from. The prices are examples for the owner to change. */
const TEMPLATES: Record<'bar' | 'restaurant', { name: string; station: 'bar' | 'kitchen' | 'grill' | 'none'; items: [string, number, boolean, string][] }[]> = {
  bar: [
    { name: 'Beer', station: 'bar', items: [['Nile Special', 6000, true, 'bottle'], ['Club Pilsener', 6000, true, 'bottle'], ['Bell Lager', 5500, true, 'bottle'], ['Tusker Lite', 6500, true, 'bottle'], ['Guinness', 7000, true, 'bottle']] },
    { name: 'Spirits', station: 'bar', items: [['Uganda Waragi tot', 4000, true, 'tot'], ['Uganda Waragi 750 ml', 35000, true, 'bottle'], ['Whisky tot', 8000, true, 'tot']] },
    { name: 'Soft drinks', station: 'bar', items: [['Soda 300 ml', 2500, true, 'bottle'], ['Water 500 ml', 2000, true, 'bottle'], ['Juice', 5000, true, 'glass']] },
    { name: 'Food', station: 'kitchen', items: [['Chips', 8000, false, 'plate'], ['Chicken and chips', 18000, false, 'plate'], ['Rolex', 5000, false, 'pc'], ['Goat muchomo', 15000, false, 'plate']] },
  ],
  restaurant: [
    { name: 'Starters', station: 'kitchen', items: [['Soup of the day', 10000, false, 'bowl'], ['Samosas (3)', 6000, false, 'plate']] },
    { name: 'Mains', station: 'kitchen', items: [['Chicken and chips', 18000, false, 'plate'], ['Beef stew with rice', 16000, false, 'plate'], ['Fish fillet and chips', 25000, false, 'plate'], ['Matooke and groundnut sauce', 12000, false, 'plate']] },
    { name: 'Grill', station: 'grill', items: [['Goat muchomo', 15000, false, 'plate'], ['Beef skewers', 12000, false, 'plate']] },
    { name: 'Drinks', station: 'bar', items: [['Soda 300 ml', 2500, true, 'bottle'], ['Water 500 ml', 2000, true, 'bottle'], ['Fresh juice', 6000, false, 'glass'], ['Nile Special', 6000, true, 'bottle']] },
  ],
};

async function getSettings(tx: Tx) {
  const rows = (await tx.query('SELECT key, value FROM settings WHERE branch_id IS NULL')).rows;
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export function setupRoutes(db: Db) {
  const r = Router();
  const auth = requireBusiness(db);

  // GET /setup — everything the wizard needs to resume where the owner left off.
  r.get('/setup', auth, requirePermission('settings.manage'), asyncHandler(async (req, res) => {
    const who = req.who!;
    const out = await withBusiness(db, who.businessId, async (tx) => {
      const business = (await tx.query('SELECT id, name, kind, tin, vat_registered FROM businesses')).rows[0];
      const branch = (await tx.query('SELECT id, name, address, phone, table_scheme FROM branches WHERE active ORDER BY created_at LIMIT 1')).rows[0];
      const counts = (await tx.query(
        `SELECT (SELECT count(*) FROM dining_tables WHERE branch_id = $1)::int AS tables, (SELECT count(*) FROM products)::int AS products,
                (SELECT count(*) FROM users WHERE pin_hash IS NOT NULL)::int AS staff`, [branch.id])).rows[0];
      return { business, branch, counts, settings: await getSettings(tx) };
    });
    res.json(out);
  }));

  // PATCH /business — name, kind, TIN, VAT.
  r.patch('/business', auth, requirePermission('settings.manage'), asyncHandler(async (req, res) => {
    const b = z.object({
      name: z.string().trim().min(2).max(80).optional(), kind: z.enum(KINDS).optional(),
      tin: z.string().trim().regex(/^\d{10}$/, 'A TIN has 10 digits').nullable().optional().or(z.literal('').transform(() => null)),
      vatRegistered: z.boolean().optional(),
    }).parse(req.body);
    const who = req.who!;
    await withBusiness(db, who.businessId, async (tx) => {
      const set = Object.entries({ name: b.name, kind: b.kind, tin: b.tin, vat_registered: b.vatRegistered }).filter(([, v]) => v !== undefined);
      if (!set.length) return;
      await tx.query(`UPDATE businesses SET ${set.map(([k], i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [who.businessId, ...set.map(([, v]) => v)]);
      await logActivity(tx, { businessId: who.businessId, userId: who.userId, action: 'business.updated', details: Object.fromEntries(set) });
    });
    res.status(204).end();
  }));

  // PATCH /branches/:id — name, address, phone, how tables are named.
  r.patch('/branches/:id', auth, requirePermission('settings.manage'), asyncHandler(async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const b = z.object({ name: z.string().trim().min(1).max(60).optional(), address: z.string().trim().max(160).nullable().optional(), phone: z.string().trim().max(20).nullable().optional(), tableScheme: z.enum(SCHEMES).optional(), dayCutoffHour: z.number().int().min(0).max(12).optional() }).parse(req.body);
    const who = req.who!;
    await withBusiness(db, who.businessId, async (tx) => {
      const set = Object.entries({ name: b.name, address: b.address, phone: b.phone, table_scheme: b.tableScheme, day_cutoff_hour: b.dayCutoffHour }).filter(([, v]) => v !== undefined);
      if (!set.length) return;
      const u = await tx.query(`UPDATE branches SET ${set.map(([k], i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...set.map(([, v]) => v)]);
      if (!u.rowCount) throw new HttpError(404, 'Branch not found', 'not_found');
    });
    res.status(204).end();
  }));

  // PUT /settings/:key — business-wide settings (receipt, payments, setup progress).
  r.put('/settings/:key', auth, requirePermission('settings.manage'), asyncHandler(async (req, res) => {
    const key = z.enum(Object.keys(SETTINGS) as [SettingKey, ...SettingKey[]]).parse(req.params.key);
    const value = SETTINGS[key].parse(req.body);
    const who = req.who!;
    await withBusiness(db, who.businessId, async (tx) => {
      await tx.query(`DELETE FROM settings WHERE branch_id IS NULL AND key = $1`, [key]);
      await tx.query(`INSERT INTO settings (business_id, branch_id, key, value) VALUES ($1, NULL, $2, $3)`, [who.businessId, key, value]);
      if (key !== 'setup') await logActivity(tx, { businessId: who.businessId, userId: who.userId, action: 'settings.updated', details: { key } });
    });
    res.json(value);
  }));

  r.get('/settings', auth, asyncHandler(async (req, res) => {
    res.json(await withBusiness(db, req.who!.businessId, getSettings));
  }));

  // POST /menu/template — start from a ready-made bar or restaurant menu (only into an empty menu).
  r.post('/menu/template', auth, requirePermission('menu.edit'), asyncHandler(async (req, res) => {
    const { kind } = z.object({ kind: z.enum(['bar', 'restaurant']) }).parse(req.body);
    const who = req.who!;
    const count = await withBusiness(db, who.businessId, async (tx) => {
      if (Number((await tx.query('SELECT count(*) FROM products')).rows[0].count) > 0) throw new HttpError(409, 'Your menu already has items', 'menu_not_empty');
      let n = 0;
      for (const [ci, c] of TEMPLATES[kind].entries()) {
        const existing = (await tx.query('SELECT id FROM categories WHERE name = $1', [c.name])).rows[0];
        const catId = existing?.id ?? uuidv7();
        if (!existing) await tx.query('INSERT INTO categories (id, business_id, name, station, sort) VALUES ($1,$2,$3,$4,$5)', [catId, who.businessId, c.name, c.station, ci]);
        for (const [name, price, track, unit] of c.items) {
          await tx.query('INSERT INTO products (id, business_id, category_id, name, price, track_stock, unit) VALUES ($1,$2,$3,$4,$5,$6,$7)', [uuidv7(), who.businessId, catId, name, price, track, unit]);
          n++;
        }
      }
      await logActivity(tx, { businessId: who.businessId, userId: who.userId, action: 'menu.template_added', details: { kind, items: n } });
      return n;
    });
    res.status(201).json({ items: count });
  }));

  return r;
}
