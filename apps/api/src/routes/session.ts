import { Router } from 'express';
import { z } from 'zod';
import { uuidv7 } from '@tilli/core';
import { config } from '../config.js';
import { withTx, type Db } from '../db/pool.js';
import { asyncHandler, HttpError } from '../lib/errors.js';
import { checkPassword, codesMatch, hashCode, hashPassword, newCode, newSecret, normalizePhone, sha256, signAccess } from '../lib/security.js';
import { sendCode } from '../lib/sms.js';
import { requireToken } from '../middleware/auth.js';

type Membership = { business_id: string; business_name: string; user_id: string; role_name: string };

async function memberships(db: Db, accountId: string): Promise<Membership[]> {
  return (await db.query('SELECT * FROM account_memberships($1)', [accountId])).rows;
}

/**
 * Tokens for a signed-in account. With exactly one business it is chosen
 * straight away; with several the app shows a picker and calls /session/business.
 */
export async function issueSession(db: Db, accountId: string, businessId?: string) {
  const list = await memberships(db, accountId);
  const chosen = businessId ? list.find((m) => m.business_id === businessId) : list.length === 1 ? list[0] : undefined;
  if (businessId && !chosen) throw new HttpError(403, 'You don\'t have access to that business', 'no_access');
  const refresh = newSecret();
  await db.query(`INSERT INTO refresh_tokens (id, account_id, token_hash, expires_at) VALUES ($1,$2,$3, now() + ($4 || ' days')::interval)`,
    [uuidv7(), accountId, sha256(refresh), String(config.refreshTokenDays)]);
  return {
    accessToken: signAccess({ kind: 'account', sub: accountId, bid: chosen?.business_id, uid: chosen?.user_id }),
    refreshToken: refresh,
    business: chosen ? { id: chosen.business_id, name: chosen.business_name, role: chosen.role_name } : null,
    businesses: list.map((m) => ({ id: m.business_id, name: m.business_name, role: m.role_name })),
  };
}

function phoneOrEmail(id: string): { phone?: string; email?: string } {
  if (id.includes('@')) return { email: id.trim().toLowerCase() };
  try { return { phone: normalizePhone(id) }; } catch { throw new HttpError(400, 'Enter your phone number or email', 'bad_login'); }
}

export function sessionRoutes(db: Db) {
  const r = Router();
  const WRONG = new HttpError(401, 'That phone/email or password isn\'t right', 'bad_login');

  // POST /session — owner or manager signs in with phone/email + password.
  r.post('/', asyncHandler(async (req, res) => {
    const { login, password } = z.object({ login: z.string().min(3), password: z.string().min(1) }).parse(req.body);
    const by = phoneOrEmail(login);
    const a = (await db.query(by.phone ? 'SELECT * FROM accounts WHERE phone = $1' : 'SELECT * FROM accounts WHERE email = $1', [by.phone ?? by.email])).rows[0];
    if (!a) throw WRONG;
    if (a.locked_until && new Date(a.locked_until) > new Date()) {
      throw new HttpError(423, 'Too many wrong passwords. Try again in 15 minutes or reset your password.', 'locked');
    }
    if (!(await checkPassword(password, a.password_hash))) {
      const n = a.failed_logins + 1;
      await db.query(`UPDATE accounts SET failed_logins = $2::int, locked_until = CASE WHEN $3::boolean THEN now() + ($4 || ' minutes')::interval END WHERE id = $1`,
        [a.id, n >= config.maxFailedLogins ? 0 : n, n >= config.maxFailedLogins, String(config.lockMinutes)]);
      if (n >= config.maxFailedLogins) throw new HttpError(423, 'Too many wrong passwords. Try again in 15 minutes or reset your password.', 'locked');
      throw WRONG;
    }
    await db.query('UPDATE accounts SET failed_logins = 0, locked_until = NULL WHERE id = $1', [a.id]);
    if (!a.phone_verified_at) {
      return res.status(403).json({ error: 'Confirm your phone number first', code: 'unverified', phone: a.phone });
    }
    res.json(await issueSession(db, a.id));
  }));

  // POST /session/business — pick which business to work in.
  r.post('/business', requireToken, asyncHandler(async (req, res) => {
    const c = req.claims!;
    if (c.kind !== 'account') throw new HttpError(403, 'Only owners and managers can switch business', 'forbidden');
    const { businessId } = z.object({ businessId: z.string().uuid() }).parse(req.body);
    const out = await issueSession(db, c.sub, businessId);
    res.json(out);
  }));

  // POST /session/refresh — swap a refresh token for a new pair (rotation).
  r.post('/refresh', asyncHandler(async (req, res) => {
    const { refreshToken, businessId } = z.object({ refreshToken: z.string().min(20), businessId: z.string().uuid().optional() }).parse(req.body);
    const accountId = await withTx(db, async (tx) => {
      const t = (await tx.query('SELECT * FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE', [sha256(refreshToken)])).rows[0];
      if (!t || t.revoked_at || new Date(t.expires_at) < new Date()) throw new HttpError(401, 'Please sign in again', 'token_expired');
      await tx.query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1', [t.id]);
      return t.account_id as string;
    });
    res.json(await issueSession(db, accountId, businessId));
  }));

  // DELETE /session — sign out (revokes the refresh token).
  r.delete('/', asyncHandler(async (req, res) => {
    const { refreshToken } = z.object({ refreshToken: z.string() }).parse(req.body ?? {});
    await db.query('UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL', [sha256(refreshToken)]);
    res.status(204).end();
  }));

  // POST /session/forgot — send a reset code (same answer whether or not the account exists).
  r.post('/forgot', asyncHandler(async (req, res) => {
    const { phone: raw } = z.object({ phone: z.string() }).parse(req.body);
    let phone: string;
    try { phone = normalizePhone(raw); } catch (e) { throw new HttpError(400, (e as Error).message, 'bad_phone'); }
    await withTx(db, async (tx) => {
      const a = (await tx.query('SELECT id FROM accounts WHERE phone = $1', [phone])).rows[0];
      if (!a) return;
      const last = (await tx.query(`SELECT created_at FROM verification_codes WHERE account_id = $1 AND purpose = 'reset_password' ORDER BY created_at DESC LIMIT 1`, [a.id])).rows[0];
      if (last && Date.now() - new Date(last.created_at).getTime() < config.resendSeconds * 1000) return;
      const code = newCode();
      await tx.query(`UPDATE verification_codes SET used_at = now() WHERE account_id = $1 AND purpose = 'reset_password' AND used_at IS NULL`, [a.id]);
      await tx.query(`INSERT INTO verification_codes (id, account_id, purpose, code_hash, expires_at) VALUES ($1,$2,'reset_password',$3, now() + ($4 || ' minutes')::interval)`,
        [uuidv7(), a.id, hashCode(code), String(config.codeMinutes)]);
      await sendCode(phone, code, 'reset_password');
    });
    res.json({ sent: true });
  }));

  // POST /session/reset — code + new password; signs out every other session.
  r.post('/reset', asyncHandler(async (req, res) => {
    const b = z.object({ phone: z.string(), code: z.string().regex(/^\d{6}$/), password: z.string().min(8, 'Use at least 8 characters').max(200) }).parse(req.body);
    let phone: string;
    try { phone = normalizePhone(b.phone); } catch (e) { throw new HttpError(400, (e as Error).message, 'bad_phone'); }
    const hash = await hashPassword(b.password);
    const accountId = await withTx(db, async (tx) => {
      const a = (await tx.query('SELECT id FROM accounts WHERE phone = $1', [phone])).rows[0];
      if (!a) return null;
      const v = (await tx.query(`SELECT * FROM verification_codes WHERE account_id = $1 AND purpose = 'reset_password' AND used_at IS NULL ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, [a.id])).rows[0];
      if (!v || new Date(v.expires_at) < new Date() || v.attempts >= config.maxCodeAttempts) return null;
      if (!codesMatch(b.code, v.code_hash)) { await tx.query('UPDATE verification_codes SET attempts = attempts + 1 WHERE id = $1', [v.id]); return null; }
      await tx.query('UPDATE verification_codes SET used_at = now() WHERE id = $1', [v.id]);
      // Receiving the code proves they hold the phone.
      await tx.query('UPDATE accounts SET password_hash = $2, failed_logins = 0, locked_until = NULL, phone_verified_at = COALESCE(phone_verified_at, now()) WHERE id = $1', [a.id, hash]);
      await tx.query('UPDATE refresh_tokens SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL', [a.id]);
      return a.id as string;
    });
    if (!accountId) throw new HttpError(400, 'That code isn\'t right or has expired', 'bad_code');
    res.json(await issueSession(db, accountId));
  }));

  return r;
}
