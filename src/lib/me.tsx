import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, store, type Me } from './api';

interface Ctx { me: Me | null; loading: boolean; error: string | null; reload: () => Promise<void>; signOut: () => Promise<void> }
const MeCtx = createContext<Ctx>({ me: null, loading: true, error: null, reload: async () => {}, signOut: async () => {} });

export function MeProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!store.access) { setMe(null); setLoading(false); return; }
    setLoading(true);
    try { setMe(await api<Me>('/me')); setError(null); }
    catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) { store.clearSession(); setMe(null); }
      else setError((e as Error).message);
    } finally { setLoading(false); }
  }, []);

  const signOut = useCallback(async () => {
    const rt = store.refresh;
    if (rt) await api('/session', { method: 'DELETE', body: { refreshToken: rt }, auth: false }).catch(() => {});
    store.clearSession();
    setMe(null);
  }, []);

  useEffect(() => { void reload(); }, [reload]);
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
