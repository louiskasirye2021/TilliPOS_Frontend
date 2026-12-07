import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { formatMoney } from '../shared';
import { api, store, type DeviceInfo } from '../lib/api';
import { findNav } from '../lib/nav';
import { can, trialDaysLeft, useMe } from '../lib/me';
import { Card, PageHero } from '../components/AppShell';
import { Icon } from '../components/Icon';

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const muted = { fontSize: 14, color: '#6b6878', margin: 0 } as const;

function Pill({ children, tone = 'gray' }: { children: ReactNode; tone?: 'gray' | 'green' | 'orange' | 'red' }) {
  const c = { gray: ['rgba(22,20,31,.06)', '#3a3848'], green: ['#dcfce7', '#15803d'], orange: ['#fff1e8', '#c2410c'], red: ['#fef2f2', '#b91c1c'] }[tone];
  return <span style={{ display: 'inline-flex', alignItems: 'center', height: 24, padding: '0 10px', borderRadius: 999, background: c[0], color: c[1], fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>{children}</span>;
}

function Step({ done, title, text, to, action }: { done: boolean; title: string; text: string; to?: string; action?: string }) {
  return (
    <li style={{ display: 'flex', gap: 14, alignItems: 'center', padding: '14px 0', borderTop: '1px solid rgba(22,20,31,.06)' }}>
      <span style={{ width: 28, height: 28, flex: 'none', borderRadius: 9, display: 'grid', placeItems: 'center', background: done ? '#dcfce7' : 'rgba(22,20,31,.06)', color: done ? '#15803d' : '#6b6878', fontSize: 14, fontWeight: 800 }}>{done ? '✓' : ''}</span>
      <div style={{ flex: 1, minWidth: 0 }}><p style={{ margin: 0, fontSize: 15, fontWeight: 600, textDecoration: done ? 'line-through' : 'none', color: done ? '#6b6878' : '#16141f' }}>{title}</p><p style={{ ...muted, fontSize: 13 }}>{text}</p></div>
      {!done && to && action && <Link to={to} style={{ fontSize: 14, fontWeight: 600, color: '#c2410c', textDecoration: 'none', whiteSpace: 'nowrap' }}>{action} →</Link>}
    </li>
  );
}

export function Dashboard() {
  const { me } = useMe();
  const [counts, setCounts] = useState<{ staff: number; tills: number } | null>(null);
  const [setupDone, setSetupDone] = useState(true);
  useEffect(() => {
    if (!me) return;
    if (can(me, 'settings.manage')) api<{ setup?: { done: boolean } }>('/settings').then((s) => setSetupDone(!!s.setup?.done)).catch(() => {});
    Promise.all([
      can(me, 'staff.manage') ? api<{ staff: unknown[] }>('/staff') : Promise.resolve({ staff: [] }),
      can(me, 'settings.manage') ? api<{ devices: unknown[] }>('/devices') : Promise.resolve({ devices: [] }),
    ]).then(([s, d]) => setCounts({ staff: s.staff.length, tills: d.devices.length })).catch(() => setCounts({ staff: 0, tills: 0 }));
  }, [me]);
  if (!me) return null;
  const days = trialDaysLeft(me);
  return (<>
    <PageHero title={`${greeting()}, ${me.user.name.split(' ')[0]}`} sub={`${me.business.name} · ${me.branches[0]?.name ?? ''}`}>
      {can(me, 'sell') && <Link to="/app/pos" className="btn-orange" style={{ color: '#fff' }}><Icon name="plus" size={16} color="#fff" />New Order</Link>}
    </PageHero>
    {!setupDone && (
      <div className="glass animate-rise" style={{ borderRadius: 20, padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', border: '1.5px solid rgba(242,100,25,.35)' }}>
        <div><p style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Finish setting up</p><p style={muted}>Tables, menu, staff, receipt and payments. About 10 minutes.</p></div>
        <Link to="/setup" className="btn-orange" style={{ color: '#fff' }}>Continue setup</Link>
      </div>
    )}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
      <Card title="Your plan">
        <p style={{ margin: 0, fontSize: 26, fontWeight: 700, letterSpacing: '-0.02em' }}>{me.subscription.plan_name}</p>
        <p style={muted}>{days !== null ? `Free trial · ${days} ${days === 1 ? 'day' : 'days'} left` : me.subscription.status}</p>
      </Card>
      <Card title="Staff">
        <p className="num" style={{ margin: 0, fontSize: 26, fontWeight: 700 }}>{counts ? counts.staff : '–'}</p>
        <p style={muted}>people on the team, including you</p>
      </Card>
      <Card title="Tills">
        <p className="num" style={{ margin: 0, fontSize: 26, fontWeight: 700 }}>{counts ? counts.tills : '–'}</p>
        <p style={muted}>devices registered to sell</p>
      </Card>
    </div>
    <Card title="Get ready for your first night">
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        <Step done title="Create your business" text="Your account, the main branch and a 30-day trial are set up." />
        <Step done={(counts?.staff ?? 0) > 1} title="Add your staff" text="Each person gets a role and a PIN for the till." to="/app/staff" action="Add staff" />
        <Step done={(counts?.tills ?? 0) > 0} title="Turn a phone, tablet or computer into a till" text="Do this on the device itself, from Admin." to="/app/admin" action="Set up a till" />
        <Step done={setupDone} title="Set up tables, menu, receipt and payments" text="The setup wizard walks you through it." to="/setup" action="Open setup" />
      </ul>
    </Card>
  </>);
}

export function MyDay() {
  const { me } = useMe();
  if (!me) return null;
  return (<>
    <PageHero title={`${greeting()}, ${me.user.name.split(' ')[0]}`} sub={`${me.role} · ${me.branches.find((b) => b.id === me.branchId)?.name ?? me.branches[0]?.name ?? ''}`} />
    <Card title="My day">
      <p style={muted}>Your sales, tips and open tables for this shift will show here once selling is switched on.</p>
    </Card>
  </>);
}

interface StaffRow { id: string; name: string; phone: string | null; role: string; active: boolean; has_pin: boolean; locked: boolean }
const ROLES = ['Manager', 'Cashier', 'Waiter', 'Kitchen', 'Stock keeper', 'Accountant'];

export function StaffPage() {
  const { me } = useMe();
  const [rows, setRows] = useState<StaffRow[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: '', phone: '', role: 'Waiter', pin: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<{ staff: StaffRow[] }>('/staff').then((r) => setRows(r.staff)).catch((e) => setErr(e.message)), []);
  useEffect(() => { void load(); }, [load]);
  if (!me) return null;

  const add = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api('/staff', { body: { name: f.name, phone: f.phone || undefined, role: f.role, pin: f.pin, branchIds: [me.branches[0]!.id] } });
      setF({ name: '', phone: '', role: 'Waiter', pin: '' }); setAdding(false); await load();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const unlock = async (id: string) => { await api(`/staff/${id}/unlock`, { method: 'POST' }); await load(); };

  return (<>
    <PageHero title="Staff Management" sub="Who works here, their role, and their till PIN">
      <button className="btn-orange" onClick={() => setAdding((a) => !a)}><Icon name="plus" size={16} color="#fff" />Add staff</button>
    </PageHero>
    {adding && (
      <Card title="New staff member">
        <form onSubmit={add} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, alignItems: 'end' }}>
          <div><label className="lbl" htmlFor="s-name" style={{ marginTop: 0 }}>Name</label><input id="s-name" className="field" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></div>
          <div><label className="lbl" htmlFor="s-phone" style={{ marginTop: 0 }}>Phone (optional)</label><input id="s-phone" className="field" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
          <div><label className="lbl" htmlFor="s-role" style={{ marginTop: 0 }}>Role</label>
            <select id="s-role" className="field" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></div>
          <div><label className="lbl" htmlFor="s-pin" style={{ marginTop: 0 }}>Till PIN (4–6 digits)</label><input id="s-pin" className="field num" inputMode="numeric" maxLength={6} value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, '') })} required /></div>
          <button className="btn-ink" style={{ height: 50 }} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </form>
        {err && <div className="err">{err}</div>}
      </Card>
    )}
    <Card>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
          <thead><tr style={{ textAlign: 'left', color: '#6b6878', fontSize: 12, textTransform: 'uppercase', letterSpacing: '.05em' }}>
            <th style={{ padding: '0 12px 10px 0', fontWeight: 600 }}>Name</th><th style={{ padding: '0 12px 10px', fontWeight: 600 }}>Role</th><th style={{ padding: '0 12px 10px', fontWeight: 600 }}>Till PIN</th><th style={{ padding: '0 0 10px 12px' }} />
          </tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={4}><div className="skeleton" style={{ height: 40 }} /></td></tr>}
            {rows?.map((r) => (
              <tr key={r.id} style={{ borderTop: '1px solid rgba(22,20,31,.06)' }}>
                <td style={{ padding: '12px 12px 12px 0', fontWeight: 600 }}>{r.name}{r.phone && <div style={{ fontSize: 12, fontWeight: 400, color: '#6b6878' }}>{r.phone}</div>}</td>
                <td style={{ padding: 12 }}>{r.role}</td>
                <td style={{ padding: 12 }}>{r.locked ? <Pill tone="red">Locked</Pill> : r.has_pin ? <Pill tone="green">Set</Pill> : <Pill>Password sign-in</Pill>}</td>
                <td style={{ padding: '12px 0 12px 12px', textAlign: 'right' }}>{r.locked && <button onClick={() => unlock(r.id)} style={{ border: 'none', background: 'none', color: '#c2410c', fontWeight: 600, fontSize: 14 }}>Unlock</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  </>);
}

interface DeviceRow { id: string; name: string; number: number; branch_name: string; blocked_at: string | null; last_seen_at: string | null }

export function Admin() {
  const { me, signOut } = useMe();
  const nav = useNavigate();
  const [devices, setDevices] = useState<DeviceRow[] | null>(null);
  const [name, setName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const thisDevice = store.device;
  const load = useCallback(() => api<{ devices: DeviceRow[] }>('/devices').then((r) => setDevices(r.devices)).catch((e) => setErr(e.message)), []);
  useEffect(() => { void load(); }, [load]);
  if (!me) return null;

  const makeTill = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const d = await api<DeviceInfo>('/devices', { body: { branchId: me.branches[0]!.id, name: name || 'Till' } });
      store.saveDevice(d);
      // A till is a shared device: sign the owner out so staff use their PINs.
      nav('/till', { replace: true });
      await signOut();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const block = async (id: string) => {
    if (!confirm('Block this till? It will stop working straight away.')) return;
    await api(`/devices/${id}/block`, { method: 'POST' });
    if (thisDevice?.id === id) store.forgetDevice();
    await load();
  };

  return (<>
    <PageHero title="Admin" sub="Branches, tills and business settings" />
    <Card title="Tills" right={<span style={muted}>{me.subscription.plan_name} plan</span>}>
      {thisDevice ? (
        <p style={{ ...muted, marginBottom: 14 }}>This device is <strong style={{ color: '#16141f' }}>{thisDevice.name}</strong>. <Link to="/till" style={{ fontWeight: 600 }}>Open the PIN screen</Link></p>
      ) : (
        <form onSubmit={makeTill} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', marginBottom: 16 }}>
          <div style={{ flex: '1 1 220px' }}><label className="lbl" htmlFor="t-name" style={{ marginTop: 0 }}>Name for this device</label><input id="t-name" className="field" placeholder="e.g. Till 1 · Bar" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <button className="btn-ink" style={{ width: 'auto', padding: '0 20px', height: 50 }} disabled={busy}>{busy ? 'Setting up…' : 'Use this device as a till'}</button>
        </form>
      )}
      {err && <div className="err" style={{ marginBottom: 12 }}>{err}</div>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {devices?.length === 0 && <li style={muted}>No tills yet.</li>}
        {devices?.map((d) => (
          <li key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', borderTop: '1px solid rgba(22,20,31,.06)' }}>
            <Icon name="pos" size={18} color="#6b6878" />
            <div style={{ flex: 1, minWidth: 0 }}><p style={{ margin: 0, fontWeight: 600, fontSize: 15 }}>{d.name} {thisDevice?.id === d.id && <Pill tone="orange">This device</Pill>}</p>
              <p style={{ ...muted, fontSize: 13 }}>{d.branch_name} · {d.last_seen_at ? `last used ${new Date(d.last_seen_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : 'not used yet'}</p></div>
            {d.blocked_at ? <Pill tone="red">Blocked</Pill> : <button onClick={() => block(d.id)} style={{ border: 'none', background: 'none', color: '#b91c1c', fontWeight: 600, fontSize: 14 }}>Block</button>}
          </li>
        ))}
      </ul>
    </Card>
    <TablesCard />
    <Card title="Branches">
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {me.branches.map((b) => (
          <li key={b.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 0', borderTop: '1px solid rgba(22,20,31,.06)' }}>
            <span style={{ fontWeight: 600 }}>{b.name}</span><span style={muted}>Receipts {b.receipt_prefix}-… · day ends {String(b.day_cutoff_hour).padStart(2, '0')}:00</span>
          </li>
        ))}
      </ul>
    </Card>
  </>);
}

export function Billing() {
  const { me } = useMe();
  if (!me) return null;
  const days = trialDaysLeft(me);
  const PLANS = [['Starter', 60000, '1 branch · 2 tills · 8 staff'], ['Business', 120000, '1 branch · 5 tills · 25 staff · kitchen screen'], ['Pro', 250000, 'Unlimited branches, tills and staff · EFRIS · accounts']] as const;
  return (<>
    <PageHero title="Plan & Billing" sub={days !== null ? `Free trial · ${days} ${days === 1 ? 'day' : 'days'} left · ends ${new Date(me.subscription.trial_ends_at!).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}` : `${me.subscription.plan_name} · ${me.subscription.status}`} />
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
      {PLANS.map(([name, price, text]) => (
        <Card key={name} title={name} right={me.subscription.plan_name === name ? <Pill tone="orange">{days !== null ? 'Trying now' : 'Current'}</Pill> : undefined}>
          <p className="num" style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{formatMoney(price)}<span style={{ fontSize: 14, fontWeight: 500, color: '#6b6878' }}> / month</span></p>
          <p style={{ ...muted, marginTop: 6 }}>{text}</p>
        </Card>
      ))}
    </div>
    <Card><p style={muted}>Paying by mobile money (MTN, Airtel) and card is being connected. Your trial keeps running until then.</p></Card>
  </>);
}

export function ComingSoon() {
  const loc = useLocation();
  const found = findNav(loc.pathname);
  return (<>
    <PageHero title={found?.item.text ?? 'Coming soon'} sub={found?.group || undefined} />
    <Card><p style={muted}>This page is designed and is being built in the next development round.</p></Card>
  </>);
}

export function NotAllowed() {
  return <Card><p style={muted}>Your role can't open this page. Ask a manager.</p></Card>;
}

interface TableRow { id: string; name: string; area: string | null; colour: string | null; seats: number | null }
function TablesCard() {
  const [rows, setRows] = useState<TableRow[] | null>(null);
  const [f, setF] = useState({ from: '1', to: '10', colour: '', area: '' });
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api<{ tables: TableRow[] }>('/tables').then((r) => setRows(r.tables)).catch((e) => setErr(e.message)), []);
  useEffect(() => { void load(); }, [load]);
  const add = async (e: FormEvent) => {
    e.preventDefault(); setErr(null);
    const a = Number(f.from), b = Number(f.to);
    if (!(a > 0 && b >= a && b - a < 200)) { setErr('Use a range like 1 to 10'); return; }
    try {
      await api('/tables', { body: { tables: Array.from({ length: b - a + 1 }, (_, i) => ({ name: String(a + i), colour: f.colour.trim() || null, area: f.area.trim() || null })) } });
      await load();
    } catch (e) { setErr((e as Error).message); }
  };
  const label = (t: TableRow) => [t.name, t.colour].filter(Boolean).join(' ');
  return (
    <Card title="Tables" right={<span style={muted}>{rows?.length ?? 0} tables</span>}>
      <form onSubmit={add} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
        <div style={{ width: 90 }}><label className="lbl" htmlFor="t-from" style={{ marginTop: 0 }}>From</label><input id="t-from" className="field num" inputMode="numeric" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value.replace(/\D/g, '') })} /></div>
        <div style={{ width: 90 }}><label className="lbl" htmlFor="t-to" style={{ marginTop: 0 }}>To</label><input id="t-to" className="field num" inputMode="numeric" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value.replace(/\D/g, '') })} /></div>
        <div style={{ flex: '1 1 140px' }}><label className="lbl" htmlFor="t-col" style={{ marginTop: 0 }}>Colour (optional)</label><input id="t-col" className="field" placeholder="Yellow" value={f.colour} onChange={(e) => setF({ ...f, colour: e.target.value })} /></div>
        <div style={{ flex: '1 1 140px' }}><label className="lbl" htmlFor="t-area" style={{ marginTop: 0 }}>Area (optional)</label><input id="t-area" className="field" placeholder="Terrace" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} /></div>
        <button className="btn-ink" style={{ width: 'auto', padding: '0 20px', height: 50 }}>Add tables</button>
      </form>
      {err && <div className="err">{err}</div>}
      {rows && rows.length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 14 }}>{rows.map((t) => <Pill key={t.id}>{t.area ? `${t.area} · ` : ''}{label(t)}</Pill>)}</div>}
    </Card>
  );
}
