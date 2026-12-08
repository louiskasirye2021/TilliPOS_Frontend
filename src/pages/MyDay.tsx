import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatMoney } from '../shared';
import { api, store } from '../lib/api';
import { can, useMe } from '../lib/me';
import { ago, nice } from '../lib/dates';
import { useTill, useTillSync } from '../lib/till';
import { Card, PageHero } from '../components/AppShell';
import { CountUp, useToast } from '../components/ui';

interface Data { top?: { name: string; sold: number }[]; today?: { orders: number; sales: number }; days: { day: string; orders: number; sales: number }[]; ready: { id: string; name: string; quantity: number; note: string | null; prep_at: string; table_label: string | null; receipt_no: string }[] }
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

export function MyDay() {
  const { me } = useMe();
  const device = useMemo(() => store.device, []);
  useTillSync(!!device);
  const snap = useTill().snap;
  const nav = useNavigate();
  const toast = useToast();
  const [d, setD] = useState<Data | null>(null);
  const load = useCallback(() => api<Data>('/myday').then(setD).catch(() => {}), []);
  useEffect(() => { void load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);
  if (!me) return null;
  const mine = (snap?.orders ?? []).filter((o) => o.waiter_id === me.user.id);
  const week = d?.days ?? [];
  const max = Math.max(1, ...week.map((x) => x.sales));
  const total = week.reduce((a, x) => a + x.sales, 0);
  const served = async (ids: string[]) => {
    try { await api('/kitchen/status', { body: { lineIds: ids, status: 'served' } }); toast('Marked as served'); await load(); } catch (e) { toast((e as Error).message, 'err'); }
  };
  // Group ready items by table.
  const readyByTable = (d?.ready ?? []).reduce<Record<string, Data['ready']>>((m, r) => { (m[r.table_label ?? r.receipt_no] ??= []).push(r); return m; }, {});

  return (<>
    <PageHero title={`${greeting()}, ${me.user.name.split(' ')[0]}`} sub={`${me.role} · ${me.branches.find((b) => b.id === me.branchId)?.name ?? me.branches[0]?.name ?? ''}`}>
      {can(me, 'sell') && <Link to="/app/pos" className="btn-orange" style={{ color: '#fff' }}>Take an order</Link>}
      <Link to="/app/waiting" className="btn-ghost-dark" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Waiting list</Link>
    </PageHero>

    {Object.keys(readyByTable).length > 0 && (
      <section className="glass rise" style={{ borderRadius: 20, padding: 18, border: '1.5px solid rgba(22,163,74,.4)' }}>
        <h3 style={{ margin: '0 0 10px', fontSize: 16, color: '#15803d' }}>Ready in the kitchen. Take it to the table.</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
          {Object.entries(readyByTable).map(([table, items]) => (
            <div key={table} className="ticket" style={{ borderRadius: 16, padding: 14, background: '#fff', border: '1px solid rgba(22,20,31,.08)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><strong>{table}</strong><span style={{ fontSize: 12, color: '#6b6878' }}>ready {ago(items[0]!.prep_at)}</span></div>
              <ul style={{ listStyle: 'none', margin: '8px 0', padding: 0, fontSize: 14 }}>{items.map((i) => <li key={i.id}><strong>{i.quantity}×</strong> {i.name}{i.note && <span style={{ color: '#c2410c' }}> · {i.note}</span>}</li>)}</ul>
              <button className="btn-ink" style={{ height: 40, fontSize: 14 }} onClick={() => void served(items.map((i) => i.id))}>Served</button>
            </div>
          ))}
        </div>
      </section>
    )}

    {d?.today && (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <section className="glass rise rounded-[20px] p-4"><p className="m-0 text-[13px] font-semibold text-stone-500">I've sold today</p><p className="m-0 mt-1 text-2xl font-bold tabular-nums">UGX <CountUp value={d.today.sales} /></p><p className="m-0 text-xs text-stone-500">{d.today.orders} paid {d.today.orders === 1 ? 'bill' : 'bills'}</p></section>
        <section className="glass rise rounded-[20px] p-4" style={{ ['--i' as string]: 1 }}><p className="m-0 text-[13px] font-semibold text-stone-500">Open tables</p><p className="m-0 mt-1 text-2xl font-bold tabular-nums">{mine.length}</p><p className="m-0 text-xs text-stone-500">UGX {mine.reduce((a, o) => a + o.total - (o.paid ?? 0), 0).toLocaleString('en-US')} to collect</p></section>
        <section className="glass rise col-span-2 rounded-[20px] p-4 sm:col-span-1" style={{ ['--i' as string]: 2 }}><p className="m-0 text-[13px] font-semibold text-stone-500">Today you've sold most</p>
          {d.top?.length ? <p className="m-0 mt-1 text-base font-bold">{d.top.map((t) => `${t.name} (${t.sold})`).join(', ')}</p> : <p className="m-0 mt-1 text-sm text-stone-500">Nothing yet. Take an order to get going.</p>}</section>
      </div>
    )}
    <Card title={`My open tables · ${mine.length}`}>
      {!device ? <p style={{ margin: 0, fontSize: 14, color: '#6b6878' }}>Open tables show here on a till.</p> : !mine.length ? <p style={{ margin: 0, fontSize: 14, color: '#6b6878' }}>No open tables.</p> : (
        <div className="stagger" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 8 }}>
          {mine.map((o, i) => (
            <button key={o.id} className="glass" onClick={() => nav(`/app/pos?order=${o.id}`)} style={{ ['--i' as string]: i, textAlign: 'left', borderRadius: 14, padding: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><strong>{o.table_label ?? o.receipt_no}</strong><span style={{ fontSize: 12, color: '#8a8799' }}>{ago(o.opened_at)}</span></div>
              <div className="num" style={{ fontSize: 16, fontWeight: 800, marginTop: 6 }}>{formatMoney(o.total - (o.paid ?? 0))}</div>
              <div style={{ fontSize: 12, color: '#6b6878' }}>{o.lines.filter((l) => !l.voided).length} items{(o.paid ?? 0) > 0 ? ' · part paid' : ''}</div>
            </button>
          ))}
        </div>
      )}
    </Card>

    <Card title="My last 7 days" right={<span style={{ fontSize: 14, fontWeight: 700 }}>UGX <CountUp value={total} /></span>}>
      {!week.length ? <p style={{ margin: 0, fontSize: 14, color: '#6b6878' }}>No sales this week yet.</p> : (
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 150 }}>
          {week.map((x, i) => (
            <div key={x.day} title={`${nice(x.day)}: ${x.orders} bills, UGX ${x.sales.toLocaleString('en-US')}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, justifyContent: 'flex-end', height: '100%' }}>
              <span className="num" style={{ fontSize: 11, color: '#6b6878' }}>{Math.round(x.sales / 1000)}k</span>
              <div className="bar" style={{ ['--i' as string]: i, width: '100%', maxWidth: 40, height: Math.max(4, (x.sales / max) * 100), borderRadius: '8px 8px 4px 4px', background: 'linear-gradient(180deg,#ff8a3d,#e2470c)' }} />
              <span style={{ fontSize: 11, color: '#8a8799' }}>{new Date(x.day + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short' })}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  </>);
}
