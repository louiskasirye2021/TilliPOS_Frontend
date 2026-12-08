import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { formatMoney } from '../shared';
import { api } from '../lib/api';
import { findNav } from '../lib/nav';
import { can, trialDaysLeft, useMe } from '../lib/me';
import { Card, PageHero } from '../components/AppShell';
import { Stat } from '../components/ui';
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

interface Dash {
  day: string; today: Fig; yesterday: Fig; month: Fig; last7: { day: string; sales: number; orders: number }[];
  payments: { method: string; total: number; count: number }[]; top: { name: string; sold: number; sales: number }[];
  low: { id: string; name: string; unit: string; reorder_level: number | null; stock: number }[];
  recent: { id: string; receipt_no: string; table_label: string | null; total: number; status: string; closed_at: string; waiter: string; methods: string[] }[];
  credit: { owed: number; bills: number }; open: { bills: number; value: number };
}
interface Fig { orders: number; sales: number; items: number; profit: number; average: number }
const METHOD: Record<string, string> = { cash: 'Cash', mtn: 'MTN MoMo', airtel: 'Airtel Money', card: 'Card', bank: 'Bank', credit: 'Credit', deposit: 'Deposit' };
const n = (v: number) => v.toLocaleString('en-US');

export function Dashboard() {
  const { me } = useMe();
  const [counts, setCounts] = useState<{ staff: number; tills: number } | null>(null);
  const [setupDone, setSetupDone] = useState(true);
  const [d, setD] = useState<Dash | null>(null);
  useEffect(() => {
    if (!me) return;
    if (can(me, 'settings.manage')) api<{ setup?: { done: boolean } }>('/settings').then((s) => setSetupDone(!!s.setup?.done)).catch(() => {});
    if (can(me, 'reports.view')) { const load = () => api<Dash>('/dashboard').then(setD).catch(() => {}); void load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }
    Promise.all([
      can(me, 'staff.manage') ? api<{ staff: unknown[] }>('/staff') : Promise.resolve({ staff: [] }),
      can(me, 'settings.manage') ? api<{ devices: unknown[] }>('/devices') : Promise.resolve({ devices: [] }),
    ]).then(([s, dv]) => setCounts({ staff: s.staff.length, tills: dv.devices.length })).catch(() => setCounts({ staff: 0, tills: 0 }));
  }, [me]);
  useEffect(() => {
    if (!me || !can(me, 'reports.view')) return;
    Promise.all([
      can(me, 'staff.manage') ? api<{ staff: unknown[] }>('/staff') : Promise.resolve({ staff: [] }),
      can(me, 'settings.manage') ? api<{ devices: unknown[] }>('/devices') : Promise.resolve({ devices: [] }),
    ]).then(([s, dv]) => setCounts({ staff: s.staff.length, tills: dv.devices.length })).catch(() => setCounts({ staff: 0, tills: 0 }));
  }, [me]);
  if (!me) return null;
  const days = trialDaysLeft(me);
  const firstNight = !setupDone || (counts && (counts.staff <= 1 || counts.tills === 0)) || (d && d.month.orders === 0);
  const change = d && d.yesterday.sales ? Math.round(((d.today.sales - d.yesterday.sales) / d.yesterday.sales) * 100) : null;
  const max7 = Math.max(1, ...(d?.last7.map((x) => x.sales) ?? [1]));
  const payTotal = d?.payments.reduce((a, p) => a + p.total, 0) ?? 0;

  return (<>
    <PageHero title={`${greeting()}, ${me.user.name.split(' ')[0]}`} sub={`${me.business.name} · ${me.branches[0]?.name ?? ''}${d ? ` · business day ${new Date(d.day + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}` : ''}`}>
      {can(me, 'reports.view') && <Link to="/app/reports" className="btn-ghost-dark" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Reports</Link>}
      {can(me, 'sell') && <Link to="/app/pos" className="btn-orange" style={{ color: '#fff' }}><Icon name="plus" size={16} color="#fff" />New Order</Link>}
    </PageHero>
    {!setupDone && (
      <div className="glass animate-rise" style={{ borderRadius: 20, padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', border: '1.5px solid rgba(242,100,25,.35)' }}>
        <div><p style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Finish setting up</p><p style={muted}>Tables, menu, staff, receipt and payments. About 10 minutes.</p></div>
        <Link to="/setup" className="btn-orange" style={{ color: '#fff' }}>Continue setup</Link>
      </div>
    )}
    {days !== null && days <= 7 && <div className="glass rounded-2xl px-5 py-3 text-sm"><strong>{days} {days === 1 ? 'day' : 'days'}</strong> left of your free trial. <Link to="/app/billing" className="font-semibold text-orange-700">Choose a plan →</Link></div>}

    {can(me, 'reports.view') && (<>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat i={0} label="Today's sales" value={d?.today.sales ?? 0} sub={change === null ? 'No sales yesterday to compare' : `Sales are ${change >= 0 ? 'up' : 'down'} ${Math.abs(change)}% on yesterday`} />
        <Stat i={1} label="Total orders" value={d?.today.orders ?? 0} money={false} sub={d ? `${d.today.items} items sold · avg UGX ${n(d.today.average)}` : undefined} />
        <Stat i={2} label="Total profit" value={d?.today.profit ?? 0} sub="today, on items with a cost" />
        <Link to="/app/credit" className="block"><Stat i={3} label="Outstanding (owed to us)" value={d?.credit.owed ?? 0} sub={d ? `${d.credit.bills} credit ${d.credit.bills === 1 ? 'bill' : 'bills'}${d.open.bills ? ` · ${d.open.bills} open tables (${n(d.open.value)})` : ''}` : undefined} /></Link>
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <Card title="Sales overview · last 7 days">
          {!d ? <div className="skeleton h-40" /> : (
            <div className="flex h-44 items-end gap-2">{d.last7.map((x, i) => (
              <div key={x.day} title={`${x.day}: UGX ${n(x.sales)} · ${x.orders} orders`} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                <span className="text-[11px] tabular-nums text-stone-500">{x.sales ? Math.round(x.sales / 1000) + 'k' : ''}</span>
                <div className="bar w-full max-w-[38px] rounded-t-lg" style={{ ['--i' as string]: i, height: `${Math.max(x.sales ? 4 : 2, (x.sales / max7) * 120)}px`, background: i === d.last7.length - 1 ? 'linear-gradient(180deg,#ff8a3d,#e2470c)' : 'rgba(242,100,25,.35)' }} />
                <span className="text-[11px] text-stone-400">{new Date(x.day + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short' })}</span>
              </div>))}</div>
          )}
        </Card>
        <Card title="Payment summary · today">
          {!d ? <div className="skeleton h-40" /> : !d.payments.length ? <p style={muted}>No payments yet today.</p> : (
            <div className="space-y-2.5">{d.payments.map((p) => (
              <div key={p.method}>
                <div className="flex justify-between text-sm"><span className="font-medium">{METHOD[p.method] ?? p.method} <span className="text-stone-400">· {p.count}</span></span><span className="font-semibold tabular-nums">{n(p.total)}</span></div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-stone-100"><div className="bar h-full rounded-full bg-orange-500" style={{ width: `${(p.total / Math.max(1, payTotal)) * 100}%` }} /></div>
              </div>))}
              <div className="flex justify-between border-t border-stone-900/10 pt-2 text-sm font-bold"><span>Total collected</span><span className="tabular-nums">{n(payTotal)}</span></div>
            </div>
          )}
        </Card>
        <Card title="Top selling products · 7 days">
          {!d ? <div className="skeleton h-40" /> : !d.top.length ? <p style={muted}>No sales yet.</p> : (
            <ol className="m-0 space-y-2 p-0">{d.top.map((p, i) => (
              <li key={p.name} className="flex items-center gap-2.5 text-sm"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-orange-50 text-xs font-bold text-orange-700">{i + 1}</span><span className="min-w-0 flex-1 truncate font-medium">{p.name}</span><span className="tabular-nums text-stone-500">{p.sold} sold</span></li>
            ))}</ol>
          )}
        </Card>
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <div className="lg:col-span-2"><Card title="Recent orders" right={<Link to="/app/sales" className="text-sm font-semibold text-orange-700">All sales →</Link>}>
          {!d ? <div className="skeleton h-32" /> : !d.recent.length ? <p style={muted}>No orders yet.</p> : (
            <table className="w-full text-sm"><tbody>{d.recent.map((o) => (
              <tr key={o.id} className="border-t border-stone-900/5 first:border-0">
                <td className="py-2 font-semibold">{o.table_label ? `Table ${o.table_label}` : o.receipt_no}<span className="block text-xs font-normal text-stone-500">{o.receipt_no} · {o.waiter}</span></td>
                <td className="text-stone-500">{o.closed_at ? new Date(o.closed_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''}</td>
                <td>{o.status === 'void' ? <Pill tone="red">Cancelled</Pill> : o.status === 'walkout' ? <Pill tone="red">Walk-out</Pill> : o.status === 'credit' ? <Pill tone="orange">Credit</Pill> : <Pill tone="green">Completed</Pill>}</td>
                <td className="text-stone-500">{o.methods.map((m) => METHOD[m] ?? m).join(' + ')}</td>
                <td className="text-right font-semibold tabular-nums">{n(o.total)}</td>
              </tr>))}</tbody></table>
          )}
        </Card></div>
        <Card title="Low stock alerts" right={<Link to="/app/menu" className="text-sm font-semibold text-orange-700">Inventory →</Link>}>
          {!d ? <div className="skeleton h-32" /> : !d.low.length ? <p style={muted}>Everything's well stocked.</p> : (
            <ul className="m-0 space-y-2 p-0">{d.low.slice(0, 6).map((l) => (
              <li key={l.id} className="flex items-center justify-between text-sm"><span className="font-medium">{l.name}</span><Pill tone={l.stock <= 0 ? 'red' : 'orange'}>{l.stock <= 0 ? 'Out of stock' : `${l.stock} left`}</Pill></li>
            ))}</ul>
          )}
          {d && d.low.length > 6 && <Link to="/app/menu" className="mt-2 block text-sm font-semibold text-orange-700">and {d.low.length - 6} more →</Link>}
        </Card>
      </div>
      <Card title="Business summary · this month">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[['Total sales', d ? `UGX ${n(d.month.sales)}` : '–'], ['Total orders', d ? n(d.month.orders) : '–'], ['Items sold', d ? n(d.month.items) : '–'], ['Total profit', d ? `UGX ${n(d.month.profit)}` : '–']].map(([l, v]) => (
            <div key={l}><p className="m-0 text-xs font-semibold uppercase tracking-wide text-stone-500">{l}</p><p className="m-0 mt-1 text-xl font-bold tabular-nums">{v}</p></div>
          ))}
        </div>
      </Card>
    </>)}

    {firstNight && (
      <Card title="Get ready for your first night">
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          <Step done title="Create your business" text={`Your account, the main branch and a 30-day trial are set up${days !== null ? ` (${days} days left)` : ''}.`} />
          <Step done={(counts?.staff ?? 0) > 1} title="Add your staff" text="Each person gets a role and a PIN for the till." to="/app/staff" action="Add staff" />
          <Step done={(counts?.tills ?? 0) > 0} title="Turn a phone, tablet or computer into a till" text="Do this on the device itself, from Admin." to="/app/admin" action="Set up a till" />
          <Step done={setupDone} title="Set up tables, menu, receipt and payments" text="The setup wizard walks you through it." to="/setup" action="Open setup" />
        </ul>
      </Card>
    )}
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

