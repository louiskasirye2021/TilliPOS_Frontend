import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { daysAgo, downloadCsv, monthStart, nice, time, today } from '../lib/dates';
import { PageHero } from '../components/AppShell';
import { Stat, Tabs } from '../components/ui';

interface Report {
  from: string; to: string;
  summary: { sales: number; orders: number; average: number; discounts: number; refunds: number; grossProfit: number; profitCoverage: number; voids: { count: number; value: number } };
  byHour: number[]; byDay: { day: string; sales: number; orders: number }[];
  products: { name: string; sold: number; sales: number; cost: number | null; profit: number | null }[];
  staff: { name: string; orders: number; sales: number; discounts: number }[];
  payments: { method: string; kind: string; total: number; count: number }[];
  cancellations: { kind: 'item' | 'bill'; name?: string; receipt_no: string; table_label?: string; quantity?: number; value: number; reason: string; at: string; by: string | null }[];
  refunds: { receipt_no: string; amount: number; method: string; reason: string; at: string; by: string }[];
}
type Tab = 'sales' | 'products' | 'staff' | 'payments' | 'cancellations';
const METHOD: Record<string, string> = { cash: 'Cash', mtn: 'MTN MoMo', airtel: 'Airtel Money', card: 'Card', bank: 'Bank', credit: 'Credit' };
const ugx = (n: number) => n.toLocaleString('en-US');
const th = { padding: '10px', fontWeight: 600, fontSize: 12, textTransform: 'uppercase' as const, letterSpacing: '.05em', color: '#6b6878', whiteSpace: 'nowrap' as const };
const td = { padding: '11px 10px', borderTop: '1px solid rgba(22,20,31,.06)' };

function Bars({ values, labels, unit = 1000 }: { values: number[]; labels: string[]; unit?: number }) {
  const max = Math.max(1, ...values);
  return (
    <div role="img" aria-label="Bar chart" style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 180, padding: '8px 0 0' }}>
      {values.map((v, i) => (
        <div key={i} title={`${labels[i]}: UGX ${ugx(v)}`} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, height: '100%', justifyContent: 'flex-end' }}>
          {v > 0 && <span className="num" style={{ fontSize: 11, color: '#6b6878' }}>{Math.round(v / unit)}</span>}
          <div className="bar" style={{ width: '100%', maxWidth: 34, height: `${Math.max(v ? 4 : 0, (v / max) * 140)}px`, borderRadius: '8px 8px 4px 4px', background: v === max ? 'linear-gradient(180deg,#ff8a3d,#e2470c)' : 'rgba(242,100,25,.35)', ['--i' as string]: i }} />
          <span style={{ fontSize: 11, color: '#8a8799', whiteSpace: 'nowrap' }}>{labels[i]}</span>
        </div>
      ))}
    </div>
  );
}

export function Reports() {
  const [range, setRange] = useState<'today' | '7' | 'month'>('today');
  const [tab, setTab] = useState<Tab>('sales');
  const [r, setR] = useState<Report | null>(null);
  const span = { today: [today(), today()], '7': [daysAgo(6), today()], month: [monthStart(), today()] }[range] as [string, string];
  useEffect(() => { setR(null); api<Report>(`/reports?from=${span[0]}&to=${span[1]}`).then(setR).catch(() => {}); }, [span[0], span[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  const hours = r ? r.byHour.map((v, h) => ({ v, h })).filter((x, i, a) => x.v > 0 || (i >= Math.min(...a.filter((y) => y.v).map((y) => y.h), 17) && i <= Math.max(...a.filter((y) => y.v).map((y) => y.h), 23))) : [];
  const busiest = r ? r.byHour.reduce((b, v, h) => (v > b.v ? { v, h } : b), { v: 0, h: -1 }) : null;

  const exportCsv = () => {
    if (!r) return;
    const name = `tilli-${tab}-${r.from}-to-${r.to}.csv`;
    if (tab === 'products') downloadCsv(name, [['Item', 'Sold', 'Sales', 'Cost', 'Profit'], ...r.products.map((p) => [p.name, p.sold, p.sales, p.cost, p.profit])]);
    else if (tab === 'staff') downloadCsv(name, [['Staff', 'Orders', 'Sales', 'Discounts'], ...r.staff.map((s) => [s.name, s.orders, s.sales, s.discounts])]);
    else if (tab === 'payments') downloadCsv(name, [['Method', 'Type', 'Count', 'Total'], ...r.payments.map((p) => [METHOD[p.method], p.kind === 'sale' ? 'Sale' : 'Credit paid back', p.count, p.total])]);
    else if (tab === 'cancellations') downloadCsv(name, [['When', 'Receipt', 'What', 'Value', 'Reason', 'By'], ...r.cancellations.map((c) => [c.at, c.receipt_no, c.kind === 'bill' ? 'Whole bill' : `${c.quantity} × ${c.name}`, c.value, c.reason, c.by])]);
    else downloadCsv(name, [['Business day', 'Orders', 'Sales'], ...r.byDay.map((d) => [d.day, d.orders, d.sales])]);
  };

  return (<>
    <PageHero title="Reports" sub={`${span[0] === span[1] ? nice(span[0]) : `${nice(span[0])} – ${nice(span[1])}`} · all branches`}>
      <button className="btn-ghost-dark" onClick={exportCsv} disabled={!r}>Download for Excel</button>
    </PageHero>
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
      <Tabs label="Period" value={range} onChange={setRange} items={[{ value: 'today', label: 'Today' }, { value: '7', label: '7 days' }, { value: 'month', label: 'This month' }]} />
      <Tabs label="Report" value={tab} onChange={setTab} items={[{ value: 'sales', label: 'Sales' }, { value: 'products', label: 'Products' }, { value: 'staff', label: 'Staff' }, { value: 'payments', label: 'Payments' }, { value: 'cancellations', label: 'Cancellations' }]} />
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
      <Stat i={0} label="Sales" value={r?.summary.sales ?? 0} sub={r?.summary.refunds ? `after ${ugx(r.summary.refunds)} refunded` : undefined} />
      <Stat i={1} label="Paid orders" value={r?.summary.orders ?? 0} money={false} sub={r ? `average UGX ${ugx(r.summary.average)}` : undefined} />
      <Stat i={2} label="Gross profit" value={r?.summary.grossProfit ?? 0} sub={r && r.summary.profitCoverage < 0.999 ? `items with a cost: ${Math.round(r.summary.profitCoverage * 100)}% of sales` : undefined} />
      <Stat i={3} label="Cancellations" value={r?.summary.voids.count ?? 0} money={false} sub={r ? `UGX ${ugx(r.summary.voids.value)}` : undefined} />
    </div>

    <section key={tab + range} className="glass page-swap" style={{ borderRadius: 22, padding: 20, overflowX: 'auto' }}>
      {!r ? <div className="skeleton" style={{ height: 200 }} /> : tab === 'sales' ? (<>
        <h2 style={{ margin: 0, fontSize: 17 }}>{range === 'today' ? 'Sales by hour' : 'Sales by day'}</h2>
        <p style={{ margin: '2px 0 8px', fontSize: 13, color: '#6b6878' }}>Thousands of UGX</p>
        {range === 'today'
          ? <Bars values={hours.map((x) => x.v)} labels={hours.map((x) => `${String(x.h).padStart(2, '0')}:00`)} />
          : <Bars values={r.byDay.map((d) => d.sales)} labels={r.byDay.map((d) => new Date(d.day + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))} />}
        {r.summary.orders === 0 && <p style={{ fontSize: 14, color: '#6b6878' }}>No sales in this period yet.</p>}
        {range === 'today' && busiest && busiest.v > 0 && <p style={{ margin: '10px 0 0', fontSize: 14 }}>Busiest hour: <strong>{String(busiest.h).padStart(2, '0')}:00</strong>, UGX {ugx(busiest.v)}.</p>}
        {r.summary.discounts > 0 && <p style={{ margin: '4px 0 0', fontSize: 14, color: '#55526a' }}>Discounts given: UGX {ugx(r.summary.discounts)}.</p>}
      </>) : tab === 'products' ? (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 560 }}>
          <thead><tr>{['Item', 'Sold', 'Sales', 'Cost', 'Profit'].map((h, i) => <th key={h} style={{ ...th, textAlign: i ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
          <tbody className="stagger">{r.products.map((p, i) => (
            <tr key={p.name} style={{ ['--i' as string]: Math.min(i, 12) }}><td style={{ ...td, fontWeight: 700 }}>{p.name}</td><td className="num" style={{ ...td, textAlign: 'right' }}>{p.sold}</td><td className="num" style={{ ...td, textAlign: 'right' }}>{ugx(p.sales)}</td>
              <td className="num" style={{ ...td, textAlign: 'right', color: '#6b6878' }}>{p.cost == null ? '—' : ugx(p.cost)}</td><td className="num" style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{p.profit == null ? '—' : ugx(p.profit)}</td></tr>
          ))}{!r.products.length && <tr><td colSpan={5} style={td}>No items sold yet.</td></tr>}</tbody>
        </table>
      ) : tab === 'staff' ? (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 480 }}>
          <thead><tr>{['Staff', 'Orders', 'Sales', 'Discounts'].map((h, i) => <th key={h} style={{ ...th, textAlign: i ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
          <tbody className="stagger">{r.staff.map((s, i) => (
            <tr key={s.name} style={{ ['--i' as string]: i }}><td style={{ ...td, fontWeight: 700 }}>{s.name}</td><td className="num" style={{ ...td, textAlign: 'right' }}>{s.orders}</td><td className="num" style={{ ...td, textAlign: 'right' }}>{ugx(s.sales)}</td><td className="num" style={{ ...td, textAlign: 'right' }}>{ugx(s.discounts)}</td></tr>
          ))}{!r.staff.length && <tr><td colSpan={4} style={td}>No sales yet.</td></tr>}</tbody>
        </table>
      ) : tab === 'payments' ? (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 480 }}>
          <thead><tr>{['Method', 'Type', 'Payments', 'Total'].map((h, i) => <th key={h} style={{ ...th, textAlign: i > 1 ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
          <tbody className="stagger">{r.payments.map((p, i) => (
            <tr key={p.method + p.kind} style={{ ['--i' as string]: i }}><td style={{ ...td, fontWeight: 700 }}>{METHOD[p.method]}</td><td style={td}>{p.kind === 'sale' ? 'Sale' : 'Credit paid back'}</td><td className="num" style={{ ...td, textAlign: 'right' }}>{p.count}</td><td className="num" style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{ugx(p.total)}</td></tr>
          ))}{!r.payments.length && <tr><td colSpan={4} style={td}>No payments yet.</td></tr>}</tbody>
        </table>
      ) : (<>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 640 }}>
          <thead><tr>{['When', 'Receipt', 'What', 'Value', 'Reason', 'By'].map((h) => <th key={h} style={{ ...th, textAlign: h === 'Value' ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
          <tbody className="stagger">{r.cancellations.map((c, i) => (
            <tr key={i} style={{ ['--i' as string]: Math.min(i, 12) }}><td className="num" style={td}>{range === 'today' ? time(c.at) : `${new Date(c.at).toLocaleDateString('en-GB')} ${time(c.at)}`}</td><td style={td}>{c.receipt_no}</td>
              <td style={{ ...td, fontWeight: 600 }}>{c.kind === 'bill' ? `Whole bill${c.table_label ? ` · ${c.table_label}` : ''}` : `${c.quantity} × ${c.name}`}</td><td className="num" style={{ ...td, textAlign: 'right' }}>{ugx(c.value)}</td><td style={td}>{c.reason}</td><td style={td}>{c.by?.split(' ')[0] ?? '—'}</td></tr>
          ))}{!r.cancellations.length && <tr><td colSpan={6} style={td}>No cancellations. </td></tr>}</tbody>
        </table>
        {r.refunds.length > 0 && <>
          <h3 style={{ margin: '20px 0 6px', fontSize: 15 }}>Refunds</h3>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}><tbody>{r.refunds.map((x, i) => (
            <tr key={i}><td className="num" style={td}>{time(x.at)}</td><td style={td}>{x.receipt_no}</td><td className="num" style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{ugx(x.amount)}</td><td style={td}>{METHOD[x.method]}</td><td style={td}>{x.reason}</td><td style={td}>{x.by.split(' ')[0]}</td></tr>
          ))}</tbody></table>
        </>}
      </>)}
    </section>
  </>);
}
