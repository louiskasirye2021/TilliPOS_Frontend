/** Talks to the Tilli API. Keeps the owner's tokens and the till's device token. */
const BASE = '/api/v1';
const K = { access: 'tilli.access', refresh: 'tilli.refresh', business: 'tilli.business', device: 'tilli.device', staff: 'tilli.staff', tillUser: 'tilli.tillUser' };

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public body?: Record<string, unknown>) { super(message); }
}

export interface Session { accessToken: string; refreshToken: string; business: { id: string; name: string; role: string } | null; businesses: { id: string; name: string; role: string }[] }
export interface DeviceInfo { id: string; name: string; number: number; receiptPrefix: string; branchId: string; deviceToken: string }

export const store = {
  get access() { return sessionStorage.getItem(K.staff) ?? localStorage.getItem(K.access); },
  get refresh() { return localStorage.getItem(K.refresh); },
  get device(): DeviceInfo | null { try { return JSON.parse(localStorage.getItem(K.device) ?? 'null'); } catch { return null; } },
  saveSession(s: Session) {
    localStorage.setItem(K.access, s.accessToken);
    localStorage.setItem(K.refresh, s.refreshToken);
    if (s.business) localStorage.setItem(K.business, s.business.id);
  },
  saveStaff(token: string) { sessionStorage.setItem(K.staff, token); },
  /** Who is signed in on this till (set by the PIN screen, online or offline). */
  get tillUser(): string | null { return sessionStorage.getItem(K.tillUser); },
  setTillUser(id: string | null) { if (id) sessionStorage.setItem(K.tillUser, id); else sessionStorage.removeItem(K.tillUser); },
  saveDevice(d: DeviceInfo) { localStorage.setItem(K.device, JSON.stringify(d)); },
  clearSession() { [K.access, K.refresh, K.business].forEach((k) => localStorage.removeItem(k)); sessionStorage.removeItem(K.staff); sessionStorage.removeItem(K.tillUser); },
  clearStaff() { sessionStorage.removeItem(K.staff); sessionStorage.removeItem(K.tillUser); },
  forgetDevice() { localStorage.removeItem(K.device); },
  get isStaff() { return !!sessionStorage.getItem(K.staff) || !!sessionStorage.getItem(K.tillUser); },
};

let refreshing: Promise<boolean> | null = null;
async function tryRefresh(): Promise<boolean> {
  const rt = store.refresh;
  if (!rt) return false;
  refreshing ??= (async () => {
    const r = await fetch(`${BASE}/session/refresh`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: rt, businessId: localStorage.getItem(K.business) ?? undefined }),
    });
    if (!r.ok) { store.clearSession(); return false; }
    store.saveSession(await r.json());
    return true;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; device?: boolean; auth?: boolean } = {}): Promise<T> {
  const go = async () => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (opts.auth !== false && store.access) headers.Authorization = `Bearer ${store.access}`;
    if (opts.device && store.device) headers['X-Device-Token'] = store.device.deviceToken;
    return fetch(BASE + path, { method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  };
  let r: Response;
  try { r = await go(); } catch { throw new ApiError(0, 'Can\'t reach Tilli. Check the internet connection.', 'offline'); }
  if (r.status === 401 && opts.auth !== false && !opts.device && !store.isStaff && store.refresh) {
    const body = await r.clone().json().catch(() => ({}));
    if (body.code === 'token_expired' && (await tryRefresh())) r = await go();
  }
  if (r.status === 204) return undefined as T;
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, data.error ?? 'Something went wrong', data.code, data);
  return data as T;
}

export interface Me {
  kind: 'account' | 'staff';
  role: string;
  permissions: string[];
  branchId: string | null;
  deviceId: string | null;
  user: { id: string; name: string; phone: string | null };
  business: { id: string; name: string; kind: string; country: string; currency: string; time_zone: string; vat_registered: boolean; status: string; tin?: string | null };
  branches: { id: string; name: string; table_scheme: string; day_cutoff_hour: number; receipt_prefix: string; address?: string | null; phone?: string | null }[];
  subscription: { plan_code: string; plan_name: string; status: string; cycle: string; trial_ends_at: string | null; current_period_end: string | null };
}

/** "0772 000 000" style, for showing a +256 number. */
export function prettyPhone(p: string) {
  const m = p.match(/^\+256(\d{3})(\d{3})(\d{3})$/);
  return m ? `+256 ${m[1]} ${m[2]} ${m[3]}` : p;
}
