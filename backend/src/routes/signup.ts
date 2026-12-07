import { Router } from 'express';
import { z } from 'zod';
import { DEFAULT_ROLES, uuidv7 } from '@tilli/core';
import { config } from '../config.js';
import { withTx, type Db } from '../db/pool.js';
import { logActivity } from '../lib/activity.js';
import { asyncHandler, HttpError } from '../lib/errors.js';
import { codesMatch, hashCode, hashPassword, newCode, normalizePhone } from '../lib/security.js';
import { sendCode } from '../lib/sms.js';
import { issueSession } from './session.js';

const KINDS = ['bar', 'restaurant', 'cafe', 'lounge', 'hotel_bar', 'takeaway', 'retail'] as const;
const TABLE_SCHEME: Record<(typeof KINDS)[number], string> = {
  bar: 'number_colour', restaurant: 'numbers', cafe: 'numbers', lounge: 'area_number', hotel_bar: 'rooms', takeaway: 'none', retail: 'none',
};

const SignupBody = z.object({
  businessName: z.string().trim().min(2).max(80),
  kind: z.enum(KINDS),
  country: z.literal('UG').default('UG'),
  ownerName: z.string().trim().min(2).max(80),
  phone: z.string().min(9).max(20),
  email: z.string().trim().email().max(120).optional().or(z.literal('').transform(() => undefined)),
  password: z.string().min(8, 'Use at least 8 characters').max(200),
});

async function issueCode(tx: import('../db/pool.js').Tx, accountId: string, phone: string, purpose: 'verify_phone' | 'reset_password') {
  const last = await tx.query(
    `SELECT created_at FROM verification_codes WHERE account_id = $1 AND purpose = $2 ORDER BY created_at DESC LIMIT 1`, [accountId, purpose]);
  if (last.rows[0] && Date.now() - new Date(last.rows[0].created_at).getTime() < config.resendSeconds * 1000) {
    throw new HttpError(429, 'Please wait a minute before asking for another code', 'too_soon');
  }
  const code = newCode();
  await tx.query(`UPDATE verification_codes SET used_at = now() WHERE account_id = $1 AND purpose = $2 AND used_at IS NULL`, [accountId, purpose]);
  await tx.query(
    `INSERT INTO verification_codes (id, account_id, purpose, code_hash, expires_at) VALUES ($1,$2,$3,$4, now() + ($5 || ' minutes')::interval)`,
    [uuidv7(), accountId, purpose, hashCode(code), String(config.codeMinutes)]);
  await sendCode(phone, code, purpose);
}

export function signupRoutes(db: Db) {
  const r = Router();

  // POST /signup — business, first branch, roles, owner and a 30-day trial.
  r.post('/', asyncHandler(async (req, res) => {
    const body = SignupBody.parse(req.body);
    let phone: string;
    try { phone = normalizePhone(body.phone, body.country); } catch (e) { throw new HttpError(400, (e as Error).message, 'bad_phone'); }
    const passwordHash = await hashPassword(body.password);

    const out = await withTx(db, async (tx) => {
      const taken = await tx.query('SELECT 1 FROM accounts WHERE phone = $1', [phone]);
      if (taken.rowCount) throw new HttpError(409, 'That phone number already has a Tilli account. Sign in instead.', 'phone_taken');
      if (body.email) {
        const e = await tx.query('SELECT 1 FROM accounts WHERE email = $1', [body.email]);
        if (e.rowCount) throw new HttpError(409, 'That email already has a Tilli account. Sign in instead.', 'email_taken');
      }
      const accountId = uuidv7(), businessId = uuidv7(), branchId = uuidv7(), ownerId = uuidv7();
      await tx.query('INSERT INTO accounts (id, name, phone, email, password_hash) VALUES ($1,$2,$3,$4,$5)',
        [accountId, body.ownerName, phone, body.email ?? null, passwordHash]);

      await tx.query("SELECT set_config('app.business_id', $1, true)", [businessId]);
      await tx.query('INSERT INTO businesses (id, name, kind, country) VALUES ($1,$2,$3,$4)', [businessId, body.businessName, body.kind, body.country]);
      await tx.query(`INSERT INTO branches (id, business_id, name, table_scheme, receipt_prefix) VALUES ($1,$2,'Main branch',$3,'B1')`,
        [branchId, businessId, TABLE_SCHEME[body.kind]]);
      const roleIds: Record<string, string> = {};
      for (const [name, perms] of Object.entries(DEFAULT_ROLES)) {
        roleIds[name] = uuidv7();
        await tx.query('INSERT INTO roles (id, business_id, name, permissions, max_discount_percent, is_owner) VALUES ($1,$2,$3,$4,$5,$6)',
          [roleIds[name], businessId, name, perms, name === 'Owner' || name === 'Manager' ? 100 : name === 'Cashier' ? 10 : 0, name === 'Owner']);
      }
      await tx.query('INSERT INTO users (id, business_id, account_id, name, phone, role_id) VALUES ($1,$2,$3,$4,$5,$6)',
        [ownerId, businessId, accountId, body.ownerName, phone, roleIds.Owner]);
      await tx.query('INSERT INTO user_branches (business_id, user_id, branch_id) VALUES ($1,$2,$3)', [businessId, ownerId, branchId]);
      await tx.query(`INSERT INTO subscriptions (id, business_id, plan_code, status, trial_ends_at) VALUES ($1,$2,'business','trial', now() + ($3 || ' days')::interval)`,
        [uuidv7(), businessId, String(config.trialDays)]);
      await logActivity(tx, { businessId, userId: ownerId, branchId, action: 'business.created', details: { name: body.businessName, kind: body.kind } });
      await issueCode(tx, accountId, phone, 'verify_phone');
      return { accountId, businessId, phone };
    });
    res.status(201).json({ accountId: out.accountId, businessId: out.businessId, phone: out.phone, needsVerification: true });
  }));

  // POST /signup/verify-phone — the 6-digit code; signs the owner in.
  r.post('/verify-phone', asyncHandler(async (req, res) => {
    const { phone: raw, code } = z.object({ phone: z.string(), code: z.string().regex(/^\d{6}$/, 'The code has 6 digits') }).parse(req.body);
    let phone: string;
    try { phone = normalizePhone(raw); } catch (e) { throw new HttpError(400, (e as Error).message, 'bad_phone'); }
    const accountId = await withTx(db, async (tx) => {
      const a = (await tx.query('SELECT id FROM accounts WHERE phone = $1', [phone])).rows[0];
      if (!a) throw new HttpError(400, 'That code isn\'t right', 'bad_code');
      const v = (await tx.query(
        `SELECT * FROM verification_codes WHERE account_id = $1 AND purpose = 'verify_phone' AND used_at IS NULL ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, [a.id])).rows[0];
      if (!v || new Date(v.expires_at) < new Date()) throw new HttpError(400, 'That code has expired. Ask for a new one.', 'code_expired');
      if (v.attempts >= config.maxCodeAttempts) throw new HttpError(429, 'Too many tries. Ask for a new code.', 'too_many_tries');
      if (!codesMatch(code, v.code_hash)) {
        await tx.query('UPDATE verification_codes SET attempts = attempts + 1 WHERE id = $1', [v.id]);
        return null;
      }
      await tx.query('UPDATE verification_codes SET used_at = now() WHERE id = $1', [v.id]);
      await tx.query('UPDATE accounts SET phone_verified_at = now() WHERE id = $1', [a.id]);
      return a.id as string;
    });
    if (!accountId) throw new HttpError(400, 'That code isn\'t right', 'bad_code');
    res.json(await issueSession(db, accountId));
  }));

  // POST /signup/resend-code
  r.post('/resend-code', asyncHandler(async (req, res) => {
    const { phone: raw } = z.object({ phone: z.string() }).parse(req.body);
    let phone: string;
    try { phone = normalizePhone(raw); } catch (e) { throw new HttpError(400, (e as Error).message, 'bad_phone'); }
    await withTx(db, async (tx) => {
      const a = (await tx.query('SELECT id, phone_verified_at FROM accounts WHERE phone = $1', [phone])).rows[0];
      if (a && !a.phone_verified_at) await issueCode(tx, a.id, phone, 'verify_phone');
    });
    res.json({ sent: true }); // same answer either way, so numbers can't be probed
  }));

  return r;
}
