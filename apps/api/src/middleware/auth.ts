import type { NextFunction, Request, Response } from 'express';
import type { Permission } from '@tilli/core';
import { withBusiness, type Db } from '../db/pool.js';
import { HttpError } from '../lib/errors.js';
import { sha256, verifyAccess, type Claims } from '../lib/security.js';

export interface Who {
  kind: 'account' | 'staff';
  accountId?: string;
  businessId: string;
  userId: string;
  branchId?: string;
  deviceId?: string;
  permissions: string[];
  roleName: string;
  maxDiscountPercent: number;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { claims?: Claims; who?: Who; device?: { deviceId: string; businessId: string; branchId: string } }
  }
}

function bearer(req: Request): string | null {
  const h = req.headers.authorization;
  return h?.startsWith('Bearer ') ? h.slice(7) : null;
}

/** Any valid token. */
export function requireToken(req: Request, _res: Response, next: NextFunction) {
  const t = bearer(req);
  if (!t) return next(new HttpError(401, 'Please sign in', 'unauthenticated'));
  try {
    req.claims = verifyAccess(t);
    next();
  } catch {
    next(new HttpError(401, 'Your sign-in has expired. Please sign in again.', 'token_expired'));
  }
}

/**
 * A token that is working inside a business. Loads the person's role and
 * permissions fresh on every request, so changing a role takes effect at once.
 */
export function requireBusiness(db: Db) {
  return (req: Request, res: Response, next: NextFunction) => {
    requireToken(req, res, async (err?: unknown) => {
      if (err) return next(err);
      const c = req.claims!;
      const businessId = c.bid;
      const userId = c.kind === 'staff' ? c.sub : c.uid;
      if (!businessId || !userId) return next(new HttpError(403, 'Choose a business first', 'no_business'));
      try {
        const who = await withBusiness(db, businessId, async (tx) => {
          const r = await tx.query(
            `SELECT u.id, u.active, u.account_id, r.name AS role_name, r.permissions, r.max_discount_percent
             FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`, [userId]);
          return r.rows[0];
        });
        if (!who || !who.active) throw new HttpError(403, 'This sign-in no longer has access to the business', 'no_access');
        if (c.kind === 'account' && who.account_id !== c.sub) throw new HttpError(403, 'No access', 'no_access');
        req.who = {
          kind: c.kind, accountId: c.kind === 'account' ? c.sub : undefined, businessId, userId,
          branchId: c.kind === 'staff' ? c.br : undefined, deviceId: c.kind === 'staff' ? c.dev : undefined,
          permissions: who.permissions, roleName: who.role_name, maxDiscountPercent: who.max_discount_percent,
        };
        next();
      } catch (e) { next(e); }
    });
  };
}

export function requirePermission(p: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.who?.permissions.includes(p)) return next(new HttpError(403, 'Your role can\'t do that. Ask a manager.', 'forbidden'));
    next();
  };
}

/** A registered till: X-Device-Token header. */
export function requireDevice(db: Db) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const t = req.headers['x-device-token'];
    if (typeof t !== 'string' || !t) return next(new HttpError(401, 'This device is not registered as a till', 'no_device'));
    try {
      const r = await db.query('SELECT * FROM device_by_token($1)', [sha256(t)]);
      const d = r.rows[0];
      if (!d) throw new HttpError(401, 'This device is not registered as a till', 'no_device');
      if (d.blocked) throw new HttpError(403, 'This device has been blocked. Ask the owner.', 'device_blocked');
      req.device = { deviceId: d.device_id, businessId: d.business_id, branchId: d.branch_id };
      next();
    } catch (e) { next(e); }
  };
}
