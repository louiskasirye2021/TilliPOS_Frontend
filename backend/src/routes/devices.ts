import { Router } from 'express';
import { z } from 'zod';
import { uuidv7 } from '@tilli/core';
import { config } from '../config.js';
import { withBusiness, type Db } from '../db/pool.js';
import { logActivity } from '../lib/activity.js';
import { asyncHandler, HttpError } from '../lib/errors.js';
import { checkPin, newSecret, sha256, signAccess } from '../lib/security.js';
import { requireBusiness, requireDevice, requirePermission } from '../middleware/auth.js';

export function deviceRoutes(db: Db) {
  const r = Router();

  // POST /devices — the owner/manager turns this phone/tablet/computer into a till.
  // The device token is shown once and kept on the device.
  r.post('/', requireBusiness(db), requirePermission('settings.manage'), asyncHandler(async (req, res) => {
    const b = z.object({ branchId: z.string().uuid(), name: z.string().trim().min(1).max(40) }).parse(req.body);
    const who = req.who!;
    const out = await withBusiness(db, who.businessId, async (tx) => {
      const br = (await tx.query('SELECT id, receipt_prefix FROM branches WHERE id = $1 AND active', [b.branchId])).rows[0];
      if (!br) throw new HttpError(404, 'Branch not found', 'not_found');
      const sub = (await tx.query(`SELECT s.status, p.max_devices FROM subscriptions s JOIN plans p ON p.code = s.plan_code`)).rows[0];
      const count = Number((await tx.query('SELECT count(*) FROM devices WHERE blocked_at IS NULL')).rows[0].count);
      if (sub?.max_devices != null && count >= sub.max_devices) {
        throw new HttpError(402, `Your plan allows ${sub.max_devices} tills. Upgrade to add more.`, 'plan_limit');
      }
      const number = Number((await tx.query('SELECT COALESCE(max(number), 0) + 1 AS n FROM devices WHERE branch_id = $1', [b.branchId])).rows[0].n);
      const id = uuidv7(), token = newSecret();
      await tx.query('INSERT INTO devices (id, business_id, branch_id, name, number, token_hash) VALUES ($1,$2,$3,$4,$5,$6)',
        [id, who.businessId, b.branchId, b.name, number, sha256(token)]);
      await logActivity(tx, { businessId: who.businessId, userId: who.userId, branchId: b.branchId, deviceId: id, action: 'device.registered', details: { name: b.name, number } });
      return { id, name: b.name, number, receiptPrefix: `${br.receipt_prefix}-T${number}`, branchId: b.branchId, deviceToken: token };
    });
    res.status(201).json(out);
  }));

  r.get('/', requireBusiness(db), requirePermission('settings.manage'), asyncHandler(async (req, res) => {
    const rows = await withBusiness(db, req.who!.businessId, async (tx) =>
      (await tx.query(`SELECT d.id, d.name, d.number, d.branch_id, b.name AS branch_name, d.blocked_at, d.last_seen_at, d.last_sync_at, d.pending_ops, d.created_at
                       FROM devices d JOIN branches b ON b.id = d.branch_id ORDER BY b.name, d.number`)).rows);
    res.json({ devices: rows });
  }));

  r.post('/:id/block', requireBusiness(db), requirePermission('settings.manage'), asyncHandler(async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const who = req.who!;
    await withBusiness(db, who.businessId, async (tx) => {
      const u = await tx.query('UPDATE devices SET blocked_at = now() WHERE id = $1 AND blocked_at IS NULL', [id]);
      if (!u.rowCount) throw new HttpError(404, 'Device not found', 'not_found');
      await logActivity(tx, { businessId: who.businessId, userId: who.userId, deviceId: id, action: 'device.blocked' });
    });
    res.status(204).end();
  }));

  // GET /devices/this/staff — names on the PIN screen of this till.
  r.get('/this/staff', requireDevice(db), asyncHandler(async (req, res) => {
    const d = req.device!;
    const rows = await withBusiness(db, d.businessId, async (tx) => {
      await tx.query('UPDATE devices SET last_seen_at = now() WHERE id = $1', [d.deviceId]);
      return (await tx.query(
        `SELECT u.id, u.name, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id JOIN user_branches ub ON ub.user_id = u.id
         WHERE ub.branch_id = $1 AND u.active AND u.pin_hash IS NOT NULL ORDER BY u.name`, [d.branchId])).rows;
    });
    res.json({ staff: rows });
  }));

  // POST /devices/this/pin — a staff member signs in on this till with their PIN.
  r.post('/this/pin', requireDevice(db), asyncHandler(async (req, res) => {
    const b = z.object({ userId: z.string().uuid(), pin: z.string().regex(/^\d{4,6}$/, 'PINs are 4 to 6 digits') }).parse(req.body);
    const d = req.device!;
    const result = await withBusiness(db, d.businessId, async (tx) => {
      const u = (await tx.query(
        `SELECT u.*, r.name AS role_name FROM users u JOIN roles r ON r.id = u.role_id JOIN user_branches ub ON ub.user_id = u.id AND ub.branch_id = $2
         WHERE u.id = $1 AND u.active FOR UPDATE OF u`, [b.userId, d.branchId])).rows[0];
      if (!u || !u.pin_hash) return { error: new HttpError(401, 'Wrong PIN', 'bad_pin') };
      if (u.locked_until && new Date(u.locked_until) > new Date()) {
        return { error: new HttpError(423, 'Too many wrong PINs. Ask a manager to unlock you.', 'locked') };
      }
      if (!(await checkPin(b.pin, u.pin_hash))) {
        const n = u.failed_pins + 1;
        const lock = n >= config.maxFailedPins;
        await tx.query(`UPDATE users SET failed_pins = $2::int, locked_until = CASE WHEN $3::boolean THEN now() + ($4 || ' minutes')::interval END WHERE id = $1`,
          [u.id, lock ? 0 : n, lock, String(config.lockMinutes)]);
        if (lock) await logActivity(tx, { businessId: d.businessId, userId: u.id, deviceId: d.deviceId, branchId: d.branchId, action: 'staff.locked' });
        return { error: lock ? new HttpError(423, 'Too many wrong PINs. Ask a manager to unlock you.', 'locked')
                             : new HttpError(401, `Wrong PIN. ${config.maxFailedPins - n} tries left.`, 'bad_pin') };
      }
      await tx.query('UPDATE users SET failed_pins = 0, locked_until = NULL WHERE id = $1', [u.id]);
      await tx.query('UPDATE devices SET last_seen_at = now() WHERE id = $1', [d.deviceId]);
      await logActivity(tx, { businessId: d.businessId, userId: u.id, deviceId: d.deviceId, branchId: d.branchId, action: 'staff.signed_in' });
      return { user: { id: u.id as string, name: u.name as string, role: u.role_name as string } };
    });
    if (result.error) throw result.error;
    // A till session lasts a shift; the till locks itself after inactivity.
    const accessToken = signAccess({ kind: 'staff', sub: result.user!.id, bid: d.businessId, br: d.branchId, dev: d.deviceId }, 12 * 60);
    res.json({ accessToken, user: result.user });
  }));

  return r;
}
