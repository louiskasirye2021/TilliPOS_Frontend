import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, store, type Me } from './api';
import { kv } from './idb';
import { takeRememberedPin, rememberPin } from './offlinePin';
import type { Snapshot } from './till';

interface Ctx { me: Me | null; loading: boolean; error: string | null; reload: () => Promise<void>; signOut: () => Promise<void> }
const MeCtx = createContext<Ctx>({ me: null, loading: true, error: null, reload: async () => {}, signOut: async () => {} });

export function MeProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const tillUser = store.tillUser;
    if (!store.access && !tillUser) { setMe(null); setLoading(false); return; }
    setLoading(true);
    try {
      // Signed in on a till with no server session (PIN checked offline): build "me" from the till's copy.
      if (!store.access && tillUser) { setMe(await meFromTill(tillUser)); return; }
      setMe(await api<Me>('/me')); setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 0 && tillUser) setMe(await meFromTill(tillUser));
      else if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        if (tillUser) { store.clearSession(); store.setTillUser(tillUser); setMe(await meFromTill(tillUser)); }
        else { store.clearSession(); setMe(null); }
      } else setError((e as Error).message);
    } finally { setLoading(false); }
  }, []);

  const signOut = useCallback(async () => {
    const rt = store.refresh;
    if (rt) await api('/session', { method: 'DELETE', body: { refreshToken: rt }, auth: false }).catch(() => {});
    store.clearSession();
    setMe(null);
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  // Staff who signed in offline get a server session once the internet is back.
  useEffect(() => {
    const upgrade = async () => {
      if (store.access || !store.tillUser) return;
      const p = takeRememberedPin();
      if (!p || p.userId !== store.tillUser) return;
      try {
        const r = await api<{ accessToken: string }>('/devices/this/pin', { body: { userId: p.userId, pin: p.pin }, device: true, auth: false });
        store.saveStaff(r.accessToken);
        await reload();
      } catch (e) { if (e instanceof ApiError && e.status === 0) rememberPin(p.userId, p.pin); }
    };
    window.addEventListener('tilli:online', upgrade);
    return () => window.removeEventListener('tilli:online', upgrade);
  }, [reload]);
  return <MeCtx.Provider value={{ me, loading, error, reload, signOut }}>{children}</MeCtx.Provider>;
}

export const useMe = () => useContext(MeCtx);
export const can = (me: Me | null, p: string) => !!me?.permissions.includes(p);

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
}

export function trialDaysLeft(me: Me | null): number | null {
  const t = me?.subscription?.status === 'trial' ? me.subscription.trial_ends_at : null;
  return t ? Math.max(0, Math.ceil((new Date(t).getTime() - Date.now()) / 86_400_000)) : null;
}

/** A "me" made from the till's offline copy, for staff signed in with a PIN checked on the device. */
async function meFromTill(userId: string): Promise<Me | null> {
  const snap = await kv.get<Snapshot>('snapshot');
  const u = snap?.staff.find((x) => x.id === userId);
  if (!snap || !u) return null;
  return {
    kind: 'staff', role: u.role, permissions: u.permissions, branchId: snap.branch.id, deviceId: snap.device.id,
    user: { id: u.id, name: u.name, phone: null },
    business: { id: '', name: snap.business.name, kind: 'bar', country: 'UG', currency: snap.business.currency, time_zone: 'Africa/Kampala', vat_registered: snap.business.vat_registered, status: 'active' },
    branches: [{ id: snap.branch.id, name: snap.branch.name, table_scheme: 'numbers', day_cutoff_hour: snap.branch.day_cutoff_hour, receipt_prefix: snap.branch.receipt_prefix }],
    subscription: { plan_code: '', plan_name: '', status: 'active', cycle: 'monthly', trial_ends_at: null, current_period_end: null },
  };
}
