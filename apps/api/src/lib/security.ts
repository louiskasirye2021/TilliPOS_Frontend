import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';

export const hashPassword = (pw: string) => bcrypt.hash(pw, 10);
export const checkPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);
export const hashPin = (pin: string) => bcrypt.hash(pin, 10);
export const checkPin = (pin: string, hash: string) => bcrypt.compare(pin, hash);

/** Long random secrets (device and refresh tokens) are stored as SHA-256. */
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const newSecret = () => randomBytes(32).toString('base64url');

/** One-time codes are short, so they're stored keyed with the server secret. */
export const hashCode = (code: string) => createHmac('sha256', config.jwtSecret).update(code).digest('hex');
export function codesMatch(code: string, hash: string): boolean {
  const a = Buffer.from(hashCode(code)), b = Buffer.from(hash);
  return a.length === b.length && timingSafeEqual(a, b);
}
export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

export type AccountClaims = { kind: 'account'; sub: string; bid?: string; uid?: string };
export type StaffClaims = { kind: 'staff'; sub: string; bid: string; br: string; dev: string };
export type Claims = AccountClaims | StaffClaims;

export function signAccess(claims: Claims, minutes = config.accessTokenMinutes): string {
  return jwt.sign(claims, config.jwtSecret, { expiresIn: `${minutes}m`, issuer: 'tilli' });
}

export function verifyAccess(token: string): Claims {
  return jwt.verify(token, config.jwtSecret, { issuer: 'tilli' }) as Claims;
}

/** Uganda numbers in any common form become +256XXXXXXXXX. */
export function normalizePhone(input: string, country = 'UG'): string {
  const digits = input.replace(/[^\d+]/g, '');
  if (country === 'UG') {
    let d = digits.replace(/^\+/, '');
    if (d.startsWith('256')) d = d.slice(3);
    if (d.startsWith('0')) d = d.slice(1);
    if (!/^7\d{8}$/.test(d)) throw new Error('Enter a Ugandan mobile number, like 0772 000 000');
    return `+256${d}`;
  }
  if (!/^\+\d{8,15}$/.test(digits)) throw new Error('Enter the number with its country code, like +254 712 000 000');
  return digits;
}
