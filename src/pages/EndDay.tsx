import { Fragment, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { cashDifference, formatMoney } from '../shared';
import { api } from '../lib/api';
import { can, useMe } from '../lib/me';
import { sync } from '../lib/till';
import { Card, PageHero } from '../components/AppShell';
import { Modal } from '../components/ui';
import { Btn, Footer, Notice } from '../components/form';
import { downloadPdf, downloadXlsx } from '../lib/exporters';
import { AlertTriangle, FileSpreadsheet, FileText, ListChecks } from 'lucide-react';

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
  walkouts?: number; walkoutValue?: number;
  deposits?: { taken: number; takenInCash: number; refunded: number; refundedInCash: number; kept: number };
  expenses?: { fromTillCash: number; paid: number; count: number; list: { payee: string | null; category: string; what: string; amount: number; fromTill: boolean }[] };
}
interface DayExtras { products: { name: string; sold: number; sales: number }[]; cancellations: { kind: string; name?: string; quantity?: number; receipt_no: string; value: number; reason: string }[]; low: { name: string; stock: number; reorder_level: number | null; unit: string }[] }
const METHOD: Record<string, string> = { cash: 'Cash', mtn: 'MTN MoMo', airtel: 'Airtel Money', card: 'Card', bank: 'Bank', credit: 'Credit' };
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
  const [x, setX] = useState<DayExtras | null>(null);
  const [forceAsk, setForceAsk] = useState(false);
  const load = useCallback(() => api<{ current: DaySummary | null }>('/days/current').then((r) => setS(r.current)).catch((e) => setErr(e.message)), []);
  useEffect(() => { void sync().finally(load); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);
  const date = s?.day.date;
  useEffect(() => {
    if (!date || !me || !can(me, 'reports.view')) return;
    Promise.all([api<{ products: DayExtras['products']; cancellations: DayExtras['cancellations'] }>(`/reports?from=${date}&to=${date}`), api<{ low: DayExtras['low'] }>('/dashboard')])
      .then(([r, d]) => setX({ products: r.products, cancellations: r.cancellations, low: d.low })).catch(() => {});
  }, [date, me]);
  if (!me) return null;
  const report = (d: DaySummary, kind: 'pdf' | 'xlsx') => {
    const when = new Date(d.day.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const money = [['Starting float', d.day.startingFloat], ...Object.entries(d.byMethod).map(([m, v]) => [`${METHOD[m] ?? m} sales`, v]), ...(d.deposits?.takenInCash ? [['Deposits taken in cash', d.deposits.takenInCash]] : []), ...(d.deposits?.refundedInCash ? [['Deposits given back in cash', -d.deposits.refundedInCash]] : []), ...(d.expenses?.fromTillCash ? [['Expenses paid from the till', -d.expenses.fromTillCash]] : []), ['Expected cash in the drawer', d.expectedCash], ['Cash counted', d.day.countedCash ?? ''], ['Difference', d.difference ?? '']] as (string | number)[][];
    const staff = d.byStaff.map((p) => [p.name, p.cash, p.momo, p.other]);
    const best = (x?.products ?? []).slice(0, 15).map((p) => [p.name, p.sold, p.sales]);
    const cx = (x?.cancellations ?? []).map((c) => [c.receipt_no, c.kind === 'bill' ? 'Whole bill' : `${c.quantity} × ${c.name}`, c.value, c.reason]);
    const name = `End_of_Day_${d.day.date}`;
    if (kind === 'xlsx') return downloadXlsx(`${name}.xlsx`, [
      { name: 'Summary', head: ['Item', 'UGX'], rows: [['Business day', when], ['Bills', d.orders.closed], ['Sales', d.sales], ['Discounts', d.discounts], ...money] },
      { name: 'Staff', head: ['Staff', 'Cash', 'MoMo', 'Other'], rows: staff },
      { name: 'Best sellers', head: ['Item', 'Sold', 'Sales'], rows: best },
      { name: 'Cancelled', head: ['Receipt', 'What', 'Value', 'Reason'], rows: cx },
    ]);
    return downloadPdf(`${name}.pdf`, {
      business: me.business.name, title: 'End of day sales report', subtitle: when,
      figures: [['Sales', `UGX ${d.sales.toLocaleString('en-US')}`], ['Bills', String(d.orders.closed)], ['Expected cash', `UGX ${d.expectedCash.toLocaleString('en-US')}`], ['Difference', d.difference == null ? 'Not counted' : `UGX ${d.difference.toLocaleString('en-US')}`]],
      sections: [
        { heading: 'Money', head: ['Item', 'UGX'], rows: money, numeric: [1] },
        { heading: 'Who collected what', head: ['Staff', 'Cash', 'MoMo', 'Other'], rows: staff, numeric: [1, 2, 3] },
        ...(best.length ? [{ heading: 'Best sellers', head: ['Item', 'Sold', 'Sales'], rows: best, numeric: [1, 2] }] : []),
        ...(cx.length ? [{ heading: 'Cancelled & voided', head: ['Receipt', 'What', 'Value', 'Reason'], rows: cx, numeric: [2] }] : []),
      ],
      footer: `Generated by ${me.user.name} · ${new Date().toLocaleString('en-GB')}`,
    });
  };

  if (done) return (<>
    <PageHero title="Day ended" sub={`${new Date(done.day.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}`} />
    <Notice tone={done.difference === 0 ? 'green' : 'amber'}>{done.difference === 0 ? 'The till balances exactly.' : `The till is ${done.difference! < 0 ? 'short' : 'over'} by ${formatMoney(Math.abs(done.difference!))}. The note is saved with the report.`}</Notice>
    <Card title="Summary" right={<div className="flex gap-2"><Btn size="sm" onClick={() => void report(done, 'pdf')}><FileText />Download PDF</Btn><Btn size="sm" variant="primary" onClick={() => void report(done, 'xlsx')}><FileSpreadsheet />Download Excel</Btn></div>}>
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
    <PageHero title="End of Day" sub={`Business day ${new Date(s.day.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} · opened ${time(s.day.openedAt)}${s.day.openedBy ? ` by ${s.day.openedBy.split(' ')[0]}` : ''}`}>
      <Btn className="border-white/20 bg-white/10 text-white hover:bg-white/20" onClick={() => void report(s, 'pdf')}><FileText />PDF</Btn>
      <Btn className="border-white/20 bg-white/10 text-white hover:bg-white/20" onClick={() => void report(s, 'xlsx')}><FileSpreadsheet />Excel</Btn>
    </PageHero>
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
        {(s.deposits?.takenInCash ?? 0) > 0 && <Row label="+ Deposits taken in cash" value={s.deposits!.takenInCash.toLocaleString('en-US')} />}
        {(s.deposits?.refundedInCash ?? 0) > 0 && <Row label="− Deposits given back in cash" value={s.deposits!.refundedInCash.toLocaleString('en-US')} />}
        {(s.expenses?.fromTillCash ?? 0) > 0 && <Row label="− Expenses paid from the till" value={s.expenses!.fromTillCash.toLocaleString('en-US')} />}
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
        {(s.byMethod.deposit ?? 0) > 0 && <Row label="Paid from deposits" value={(s.byMethod.deposit ?? 0).toLocaleString('en-US')} />}
        {((s.creditRepaid?.mtn ?? 0) + (s.creditRepaid?.airtel ?? 0)) > 0 && <Row label="Credit paid back by MoMo" value={((s.creditRepaid!.mtn ?? 0) + (s.creditRepaid!.airtel ?? 0)).toLocaleString('en-US')} />}
        {(s.refundTotal ?? 0) > (s.refunds?.cash ?? 0) && <Row label="Refunds not in cash" value={((s.refundTotal ?? 0) - (s.refunds?.cash ?? 0)).toLocaleString('en-US')} />}
        {s.openBills.length > 0 && <div style={{ marginTop: 10, padding: 12, borderRadius: 14, background: '#fff7ed', fontSize: 14 }}>
          <strong>{s.openBills.length} {s.openBills.length === 1 ? 'table' : 'tables'} still open</strong> ({s.openBills.map((b) => b.table ?? b.receiptNo).join(', ')}) · <span className="num">{formatMoney(s.orders.openValue)}</span>. They move to the next day if you end now.
          <div className="mt-2"><Link to="/app/waiting" className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-orange-600 px-3 text-xs font-medium text-white hover:bg-orange-700"><ListChecks className="h-4 w-4" />Go to the Waiting List</Link></div>
          <p className="mt-1.5 text-xs text-stone-600">Take payment, record a walk-out or cancel them there.</p></div>}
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
      <section className="glass" style={{ borderRadius: 20, padding: 20 }}>
        <h3 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 650 }}>Expenses & deposits</h3>
        {!s.expenses?.list.length ? <p className="m-0 text-sm text-stone-500">No expenses recorded today. <Link to="/app/expenses" className="font-semibold text-orange-700">Record one</Link></p> : (
          <ul className="m-0 mb-2 space-y-1 p-0 text-[13px]">{s.expenses.list.map((e, i) => <li key={i} className="flex justify-between gap-3"><span className="min-w-0 truncate">{e.payee ?? e.category} · {e.what}{e.fromTill ? '' : ' · other funds'}</span><span className="tabular-nums">{e.amount.toLocaleString('en-US')}</span></li>)}</ul>
        )}
        {(s.expenses?.paid ?? 0) > 0 && <Row label="Expenses paid today" value={formatMoney(s.expenses!.paid)} />}
        {(s.deposits?.taken ?? 0) > 0 && <Row label="Deposits taken" value={formatMoney(s.deposits!.taken)} />}
        {(s.deposits?.refunded ?? 0) > 0 && <Row label="Deposits given back" value={formatMoney(s.deposits!.refunded)} />}
        {(s.deposits?.kept ?? 0) > 0 && <Row label="Deposits kept by the business" value={formatMoney(s.deposits!.kept)} />}
      </section>
      <section className="glass" style={{ borderRadius: 20, padding: 20 }}>
        <h3 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 650 }}>Walk-outs, cancellations & refunds</h3>
        <Row label="Cancelled bills" value={String(s.orders.voided)} />
        <Row label={`Walk-outs${s.walkouts ? ` · ${s.walkouts}` : ''}`} value={formatMoney(s.walkoutValue ?? 0)} />
        <Row label="Refunds" value={formatMoney(s.refundTotal ?? 0)} />
        {x && x.cancellations.length > 0 && (
          <ul className="mt-2 space-y-1 text-[13px] text-stone-600">{x.cancellations.slice(0, 5).map((c, i) => <li key={i}>{c.receipt_no} · {c.kind === 'bill' ? 'whole bill' : `${c.quantity} × ${c.name}`} · {c.value.toLocaleString('en-US')} · <em>{c.reason}</em></li>)}</ul>
        )}
      </section>
      {x && (
        <section className="glass" style={{ borderRadius: 20, padding: 20 }}>
          <h3 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 650 }}>Best sellers today</h3>
          {!x.products.length ? <p className="m-0 text-sm text-stone-500">No sales yet.</p> : (
            <ol className="m-0 space-y-1.5 p-0 text-sm">{x.products.slice(0, 5).map((p, i) => <li key={p.name} className="flex justify-between"><span><span className="mr-2 inline-grid h-5 w-5 place-items-center rounded-md bg-orange-50 text-[11px] font-bold text-orange-700">{i + 1}</span>{p.name}</span><span className="tabular-nums text-stone-600">{p.sold} sold · {p.sales.toLocaleString('en-US')}</span></li>)}</ol>
          )}
          {x.low.length > 0 && (<>
            <h4 className="mb-1.5 mt-4 flex items-center gap-1.5 text-sm font-semibold text-amber-800"><AlertTriangle className="h-4 w-4" />Worth a look before tomorrow</h4>
            <p className="m-0 text-[13px] text-stone-600">{x.low.filter((l) => l.stock <= 0).length > 0 && <><strong>Out of stock:</strong> {x.low.filter((l) => l.stock <= 0).map((l) => l.name).join(', ')}. </>}
              {x.low.filter((l) => l.stock > 0).length > 0 && <><strong>Running low:</strong> {x.low.filter((l) => l.stock > 0).map((l) => `${l.name} (${l.stock})`).join(', ')}.</>}</p>
            <Link to="/app/menu" className="mt-1.5 inline-block text-[13px] font-semibold text-orange-700">See the stock →</Link>
          </>)}
        </section>
      )}
    </div>
    {err && <div className="err">{err}</div>}
    <div className="glass-strong flex flex-col sm:flex-row" style={{ borderRadius: 20, padding: 16, gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
      <p style={{ margin: 0, fontSize: 14, color: '#55526a' }}>Ending the day saves the report and starts the next day with a fresh float.</p>
      <div style={{ display: 'flex', gap: 8 }}>
        {waiting.length > 0 && can(me, 'approve') && <Btn size="xl" className="border-red-200 text-red-700 hover:bg-red-50" onClick={() => setForceAsk(true)} disabled={!counted || busy}>End anyway</Btn>}
        <Btn size="xl" variant="primary" disabled={!counted || waiting.length > 0 || busy || !can(me, 'day.end')} onClick={() => void close()}>
          {waiting.length ? `End the day · waiting for ${waiting.map((w) => w.name).join(', ')}` : busy ? 'Ending…' : 'End the day'}
        </Btn>
      </div>
    </div>
    {!counted && <p className="-mt-1 text-right text-xs text-stone-500">Count the till first: enter the cash counted in step 2.</p>}
    {forceAsk && (
      <Modal title="End the day without that till?" tone="red" icon={<AlertTriangle />} sub={waiting.map((w) => `${w.name}: ${w.pending} waiting`).join(' · ')} onClose={() => setForceAsk(false)}>
        {(closeIt) => (<>
          <Notice tone="red">Sales still on the offline till are refused when it reconnects. Only do this if that device is lost or broken.</Notice>
          <Footer><Btn onClick={closeIt}>Wait for it</Btn><Btn variant="danger" onClick={() => { closeIt(); void close(true); }}>End the day anyway</Btn></Footer>
        </>)}
      </Modal>
    )}
  </>);
}
