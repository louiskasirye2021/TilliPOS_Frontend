import { Fragment, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { cashDifference, formatMoney } from '../shared';
import { api } from '../lib/api';
import { can, useMe } from '../lib/me';
import { sync } from '../lib/till';
import { Card, PageHero } from '../components/AppShell';

export interface DaySummary {
  day: { id: string; date: string; status: string; openedAt: string; closedAt: string | null; startingFloat: number; countedCash: number | null; openedBy: string | null; note: string | null };
  orders: { closed: number; open: number; voided: number; openValue: number };
  sales: number; discounts: number; expectedCash: number; difference: number | null;
  byMethod: Record<string, number>;
  creditRepaid?: Record<string, number>; refunds?: Record<string, number>; refundTotal?: number;
  byStaff: { name: string; cash: number; momo: number; other: number }[];
  openBills: { receiptNo: string; table: string | null; total: number }[];
  tills: { name: string; lastSyncAt: string | null; pending: number }[];
  carried?: { receiptNo: string; table: string | null; total: number }[];
}
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : 'never');
const Row = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderTop: strong ? '1px solid rgba(22,20,31,.1)' : undefined, fontSize: strong ? 16 : 14, fontWeight: strong ? 700 : 500 }}><span>{label}</span><span className="num">{value}</span></div>
);
const Step = ({ n, title }: { n: number; title: string }) => (
  <h3 style={{ margin: '0 0 12px', display: 'flex', alignItems: 'center', gap: 10, fontSize: 16, fontWeight: 650 }}><span style={{ width: 26, height: 26, borderRadius: 8, background: '#fff1e8', color: '#c2410c', display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 800 }}>{n}</span>{title}</h3>
);

export function EndDay() {
  const { me } = useMe();
  const [s, setS] = useState<DaySummary | null | undefined>(undefined);
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<DaySummary | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<{ current: DaySummary | null }>('/days/current').then((r) => setS(r.current)).catch((e) => setErr(e.message)), []);
  useEffect(() => { void sync().finally(load); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);
  if (!me) return null;

  if (done) return (<>
    <PageHero title="Day ended" sub={`${new Date(done.day.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}`} />
    <Card title="Summary">
      <Row label="Sales" value={formatMoney(done.sales)} /><Row label="Expected cash" value={formatMoney(done.expectedCash)} /><Row label="Counted" value={formatMoney(done.day.countedCash ?? 0)} />
      <Row strong label={done.difference! < 0 ? 'Short' : done.difference! > 0 ? 'Over' : 'Balanced'} value={formatMoney(done.difference!)} />
      {done.carried && done.carried.length > 0 && <p style={{ margin: '10px 0 0', fontSize: 14, color: '#6b6878' }}>{done.carried.length} open {done.carried.length === 1 ? 'bill moves' : 'bills move'} to the next day.</p>}
    </Card>
    <Link to="/app/pos" className="btn-ink" style={{ display: 'grid', placeItems: 'center', textDecoration: 'none', color: '#fff', maxWidth: 320 }}>Back to the till</Link>
  </>);
  if (s === undefined) return <Card><div className="skeleton" style={{ height: 160 }} /></Card>;
  if (s === null) return (<><PageHero title="End of Day" sub="No day is open" /><Card><p style={{ margin: 0, fontSize: 14, color: '#6b6878' }}>Open the day from the <Link to="/app/pos" style={{ fontWeight: 600 }}>Point of Sale</Link>.</p></Card></>);

  const waiting = s.tills.filter((t) => t.pending > 0);
  const c = Number(counted.replace(/[^\d]/g, '') || 0);
  const diff = counted ? cashDifference(c, s.expectedCash) : null;
  const momo = (s.byMethod.mtn ?? 0) + (s.byMethod.airtel ?? 0);
  const close = async (force = false) => {
    setBusy(true); setErr(null);
    try { setDone(await api<DaySummary>(`/days/${s.day.id}/close`, { body: { countedCash: c, note: note || undefined, force } })); window.dispatchEvent(new Event('tilli:day')); void sync(); }
    catch (e) { setErr((e as Error).message); void load(); } finally { setBusy(false); }
  };

  return (<>
    <PageHero title="End of Day" sub={`Business day ${new Date(s.day.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} · opened ${time(s.day.openedAt)}${s.day.openedBy ? ` by ${s.day.openedBy.split(' ')[0]}` : ''}`} />
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
      <section className="glass" style={{ borderRadius: 20, padding: 20 }}>
        <Step n={1} title="Every till synced" />
        {s.tills.map((t) => (
          <div key={t.name} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', fontSize: 14 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: t.pending ? '#f59e0b' : '#34d399' }} /><span style={{ flex: 1, fontWeight: 600 }}>{t.name}</span>
            <span style={{ color: t.pending ? '#92400e' : '#6b6878' }}>{t.pending ? `${t.pending} ${t.pending === 1 ? 'sale' : 'sales'} waiting` : `Synced ${time(t.lastSyncAt)}`}</span>
          </div>
        ))}
        {waiting.length > 0 && <p style={{ margin: '8px 0 0', fontSize: 13, color: '#6b6878' }}>Sales on a till that's offline are safe on that device. They send when it reconnects.</p>}
      </section>
      <section className="glass" style={{ borderRadius: 20, padding: 20 }}>
        <Step n={2} title="Count the cash" />
        <Row label="Starting float" value={s.day.startingFloat.toLocaleString('en-US')} />
        <Row label="+ Cash sales" value={(s.byMethod.cash ?? 0).toLocaleString('en-US')} />
        {(s.creditRepaid?.cash ?? 0) > 0 && <Row label="+ Credit paid back in cash" value={(s.creditRepaid!.cash!).toLocaleString('en-US')} />}
        {(s.refunds?.cash ?? 0) > 0 && <Row label="− Cash refunds" value={(s.refunds!.cash!).toLocaleString('en-US')} />}
        <Row strong label="Expected in drawer" value={formatMoney(s.expectedCash)} />
        <label className="lbl" htmlFor="counted">Cash counted <span style={{ color: '#c2410c' }}>*</span></label>
        <input id="counted" className="field num" inputMode="numeric" value={counted} onChange={(e) => setCounted(e.target.value.replace(/[^\d]/g, '') ? Number(e.target.value.replace(/[^\d]/g, '')).toLocaleString('en-US') : '')} />
        {diff !== null && <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10, fontSize: 15, fontWeight: 700, color: diff < 0 ? '#b91c1c' : diff > 0 ? '#15803d' : '#16141f' }}><span>{diff < 0 ? 'Short' : diff > 0 ? 'Over' : 'Balanced'}</span><span className="num">{formatMoney(diff)}</span></div>}
        <label className="lbl" htmlFor="note">Note on the difference</label>
        <input id="note" className="field" placeholder="e.g. change given wrongly on table 8" value={note} onChange={(e) => setNote(e.target.value)} />
      </section>
      <section className="glass" style={{ borderRadius: 20, padding: 20 }}>
        <Step n={3} title="Money not in the drawer" />
        <Row label="MTN MoMo" value={(s.byMethod.mtn ?? 0).toLocaleString('en-US')} />
        <Row label="Airtel Money" value={(s.byMethod.airtel ?? 0).toLocaleString('en-US')} />
        <Row strong label="Mobile Money total" value={formatMoney(momo)} />
        {(s.byMethod.card ?? 0) + (s.byMethod.bank ?? 0) > 0 && <Row label="Card and bank" value={((s.byMethod.card ?? 0) + (s.byMethod.bank ?? 0)).toLocaleString('en-US')} />}
        {(s.byMethod.credit ?? 0) > 0 && <Row label="On credit" value={(s.byMethod.credit ?? 0).toLocaleString('en-US')} />}
        {((s.creditRepaid?.mtn ?? 0) + (s.creditRepaid?.airtel ?? 0)) > 0 && <Row label="Credit paid back by MoMo" value={((s.creditRepaid!.mtn ?? 0) + (s.creditRepaid!.airtel ?? 0)).toLocaleString('en-US')} />}
        {(s.refundTotal ?? 0) > (s.refunds?.cash ?? 0) && <Row label="Refunds not in cash" value={((s.refundTotal ?? 0) - (s.refunds?.cash ?? 0)).toLocaleString('en-US')} />}
        {s.openBills.length > 0 && <div style={{ marginTop: 10, padding: 12, borderRadius: 14, background: '#fff7ed', fontSize: 14 }}>
          <strong>{s.openBills.length} {s.openBills.length === 1 ? 'table' : 'tables'} still open</strong> ({s.openBills.map((b) => b.table ?? b.receiptNo).join(', ')}) · <span className="num">{formatMoney(s.orders.openValue)}</span>. They move to the next day if you end now.</div>}
      </section>
      <section className="glass" style={{ borderRadius: 20, padding: 20 }}>
        <h3 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 650 }}>Who collected what</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: '8px 16px', fontSize: 14 }}>
          <span style={{ color: '#6b6878', fontSize: 12, textTransform: 'uppercase' }}>Staff</span><span style={{ color: '#6b6878', fontSize: 12, textTransform: 'uppercase', textAlign: 'right' }}>Cash</span><span style={{ color: '#6b6878', fontSize: 12, textTransform: 'uppercase', textAlign: 'right' }}>MoMo</span>
          {s.byStaff.map((p) => <Fragment key={p.name}><span style={{ fontWeight: 600 }}>{p.name}</span><span className="num" style={{ textAlign: 'right' }}>{p.cash.toLocaleString('en-US')}</span><span className="num" style={{ textAlign: 'right' }}>{p.momo.toLocaleString('en-US')}</span></Fragment>)}
          {!s.byStaff.length && <span style={{ gridColumn: '1 / -1', color: '#6b6878' }}>No payments yet.</span>}
        </div>
        <Row strong label={`Sales · ${s.orders.closed} bills`} value={formatMoney(s.sales)} />
      </section>
    </div>
    {err && <div className="err">{err}</div>}
    <div className="glass-strong flex flex-col sm:flex-row" style={{ borderRadius: 20, padding: 16, gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
      <p style={{ margin: 0, fontSize: 14, color: '#55526a' }}>Ending the day saves the report and starts the next day with a fresh float.</p>
      <div style={{ display: 'flex', gap: 8 }}>
        {waiting.length > 0 && can(me, 'approve') && <button onClick={() => { if (confirm('End the day without the sales still on the offline till? They will be refused when it reconnects.')) void close(true); }} disabled={!counted || busy} style={{ height: 50, padding: '0 16px', borderRadius: 14, border: '1px solid rgba(185,28,28,.3)', background: '#fff', color: '#b91c1c', fontWeight: 600 }}>End anyway</button>}
        <button className="btn-ink" style={{ width: 'auto', padding: '0 24px' }} disabled={!counted || waiting.length > 0 || busy || !can(me, 'day.end')} onClick={() => void close()}>
          {waiting.length ? `End the day · waiting for ${waiting.map((w) => w.name).join(', ')}` : busy ? 'Ending…' : 'End the day'}
        </button>
      </div>
    </div>
  </>);
}
