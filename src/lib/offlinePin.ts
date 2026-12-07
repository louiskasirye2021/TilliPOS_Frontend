/**
 * Checking a staff PIN on the till when the internet is down.
 * The till holds a slow PBKDF2 verifier for each PIN (from /sync/pull), never the PIN.
 * Five wrong tries lock that person on this till for 15 minutes, as online.
 */
import { kv } from './idb';

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function verifyOfflinePin(pin: string, verifier: string): Promise<boolean> {
  const [alg, rounds, salt, hash] = verifier.split('$');
  if (alg !== 'pbkdf2-sha256' || !rounds || !salt || !hash) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(salt), iterations: Number(rounds) }, key, 256));
  const want = b64(hash);
  if (bits.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < bits.length; i++) diff |= bits[i]! ^ want[i]!;
  return diff === 0;
}

interface Fails { count: number; until: number | null }
const MAX = 5, LOCK_MS = 15 * 60_000;

export async function offlineLockedUntil(userId: string): Promise<number | null> {
  const f = await kv.get<Fails>(`pinFails:${userId}`);
  return f?.until && f.until > Date.now() ? f.until : null;
}

/** Returns 'ok', 'wrong' (with tries left) or 'locked'. */
export async function checkOfflinePin(userId: string, pin: string, verifier: string | null | undefined): Promise<{ result: 'ok' | 'wrong' | 'locked' | 'unavailable'; left?: number }> {
  if (!verifier) return { result: 'unavailable' };
  if (await offlineLockedUntil(userId)) return { result: 'locked' };
  if (await verifyOfflinePin(pin, verifier)) { await kv.set(`pinFails:${userId}`, { count: 0, until: null }); return { result: 'ok' }; }
  const f = (await kv.get<Fails>(`pinFails:${userId}`)) ?? { count: 0, until: null };
  const count = f.count + 1;
  if (count >= MAX) { await kv.set(`pinFails:${userId}`, { count: 0, until: Date.now() + LOCK_MS }); return { result: 'locked' }; }
  await kv.set(`pinFails:${userId}`, { count, until: null });
  return { result: 'wrong', left: MAX - count };
}

// The PIN of the person signed in offline, kept in memory only (never stored), so the till can
// get them a proper server session as soon as the internet is back.
let remembered: { userId: string; pin: string } | null = null;
export const rememberPin = (userId: string, pin: string) => { remembered = { userId, pin }; };
export const takeRememberedPin = () => { const r = remembered; remembered = null; return r; };
