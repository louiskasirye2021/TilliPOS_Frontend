import { Router } from 'express';
import { z } from 'zod';
import { DEFAULT_ROLES, uuidv7 } from '@tilli/core';
import { withBusiness, type Db } from '../db/pool.js';
import { logActivity } from '../lib/activity.js';
import { asyncHandler, HttpError } from '../lib/errors.js';
import { hashPin } from '../lib/security.js';
import { requireBusiness, requirePermission } from '../middleware/auth.js';

export function meRoutes(db: Db) {
  const r = Router();
  r.use(requireBusiness(db));

  // GET /me — who is signed in, the business, branches, plan and permissions.
  r.get('/me', asyncHandler(async (req, res) => {
    const who = req.who!;
    const out = await withBusiness(db, who.businessId, async (tx) => {
      const user = (await tx.query('SELECT id, name, phone FROM users WHERE id = $1', [who.userId])).rows[0];
      const business = (await tx.query('SELECT id, name, kind, country, currency, time_zone, vat_registered, status FROM businesses')).rows[0];
      const branches = (await tx.query('SELECT id, name, table_scheme, day_cutoff_hour, receipt_prefix FROM branches WHERE active ORDER BY created_at')).rows;
      const sub = (await tx.query(`SELECT s.plan_code, p.name AS plan_name, s.status, s.cycle, s.trial_ends_at, s.current_period_end
                                   FROM subscriptions s JOIN plans p ON p.code = s.plan_code`)).rows[0];
      return { user, business, branches, subscription: sub };
    });
    res.json({ ...out, kind: who.kind, role: who.roleName, permissions: who.permissions, branchId: who.branchId ?? null, deviceId: who.deviceId ?? null });
  }));

  // GET /activity — newest first.
  r.get('/activity', requirePermission('reports.view'), asyncHandler(async (req, res) => {
    const limit = Math.min(Number(req.query.limit ?? 50), 200);
    const rows = await withBusiness(db, req.who!.businessId, async (tx) =>
      (await tx.query(`SELECT a.id, a.action, a.details, a.created_at, u.name AS user_name, d.name AS device_name
                       FROM activity_log a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN devices d ON d.id = a.device_id
                       ORDER BY a.created_at DESC LIMIT $1`, [limit])).rows);
    res.json({ activity: rows });
  }));

  // GET /staff, POST /staff — enough to add PIN staff for the till in round 1.
  r.get('/staff', requirePermission('staff.manage'), asyncHandler(async (req, res) => {
    const rows = await withBusiness(db, req.who!.businessId, async (tx) =>
      (await tx.query(`SELECT u.id, u.name, u.phone, r.name AS role, u.active, (u.pin_hash IS NOT NULL) AS has_pin, (u.locked_until > now()) AS locked
                       FROM users u JOIN roles r ON r.id = u.role_id ORDER BY u.name`)).rows);
    res.json({ staff: rows });
  }));

  r.post('/staff', requirePermission('staff.manage'), asyncHandler(async (req, res) => {
    const b = z.object({
      name: z.string().trim().min(2).max(60),
      phone: z.string().max(20).optional(),
      role: z.enum(Object.keys(DEFAULT_ROLES).filter((n) => n !== 'Owner') as [string, ...string[]]),
      pin: z.string().regex(/^\d{4,6}$/, 'PINs are 4 to 6 digits'),
      branchIds: z.array(z.string().uuid()).min(1),
    }).parse(req.body);
    if (/^(\d)\1+$/.test(b.pin) || '0123456789'.includes(b.pin) || '9876543210'.includes(b.pin)) {
      throw new HttpError(400, 'Pick a PIN that\'s harder to guess', 'weak_pin');
    }
    const who = req.who!;
    const pinHash = await hashPin(b.pin);
    const id = await withBusiness(db, who.businessId, async (tx) => {
      const role = (await tx.query('SELECT id FROM roles WHERE name = $1', [b.role])).rows[0];
      if (!role) throw new HttpError(400, 'Unknown role', 'bad_role');
      const ok = (await tx.query('SELECT count(*) FROM branches WHERE id = ANY($1)', [b.branchIds])).rows[0].count;
      if (Number(ok) !== b.branchIds.length) throw new HttpError(400, 'Unknown branch', 'bad_branch');
      const id = uuidv7();
      await tx.query('INSERT INTO users (id, business_id, name, phone, role_id, pin_hash) VALUES ($1,$2,$3,$4,$5,$6)',
        [id, who.businessId, b.name, b.phone ?? null, role.id, pinHash]);
      for (const br of b.branchIds) await tx.query('INSERT INTO user_branches (business_id, user_id, branch_id) VALUES ($1,$2,$3)', [who.businessId, id, br]);
      await logActivity(tx, { businessId: who.businessId, userId: who.userId, action: 'staff.added', details: { name: b.name, role: b.role } });
      return id;
    });
    res.status(201).json({ id });
  }));

  r.post('/staff/:id/unlock', requirePermission('staff.manage'), asyncHandler(async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const who = req.who!;
    await withBusiness(db, who.businessId, async (tx) => {
      const u = await tx.query('UPDATE users SET failed_pins = 0, locked_until = NULL WHERE id = $1', [id]);
      if (!u.rowCount) throw new HttpError(404, 'Not found', 'not_found');
      await logActivity(tx, { businessId: who.businessId, userId: who.userId, action: 'staff.unlocked', details: { staffId: id } });
    });
    res.status(204).end();
  }));

  return r;
}
