import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { daysAgo, monthStart, nice, time, today } from '../lib/dates';
import { useMe } from '../lib/me';
import { downloadPdf, downloadXlsx } from '../lib/exporters';
import { PageHero } from '../components/AppShell';
import { Stat, Tabs } from '../components/ui';
import { Btn } from '../components/form';
import { ChevronLeft, ChevronRight, FileSpreadsheet, FileText } from 'lucide-react';

interface Report {
  from: string; to: string;
  summary: { sales: number; orders: number; average: number; discounts: number; refunds: number; grossProfit: number; profitCoverage: number; voids: { count: number; value: number } };
  byHour: number[]; byDay: { day: string; sales: number; orders: number }[];
  products: { name: string; sold: number; sales: number; cost: number | null; profit: number | null }[];
  staff: { name: string; orders: number; sales: number; discounts: number }[];
  payments: { method: string; kind: string; total: number; count: number }[];
  cancellations: { kind: 'item' | 'bill'; name?: string; receipt_no: string; table_label?: string; quantity?: number; value: number; reason: string; at: string; by: string | null }[];
  refunds: { receipt_no: string; amount: number; method: string; reason: string; at: string; by: string }[];
  byCategory?: { name: string; sold: number; sales: number; profit: number | null }[]; vat?: number;
  splitPayments?: { id: string; receipt_no: string; table_label: string | null; total: number; at: string; waiter: string; parts: { method: string; amount: number; label: string | null }[] }[];
  transfers?: Move[]; merges?: Move[];
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
interface Move { action: string; at: string; by: string | null; details: Record<string, any> }
type Tab = 'sales' | 'categories' | 'products' | 'staff' | 'payments' | 'cancellations';
const METHOD: Record<string, string> = { cash: 'Cash', mtn: 'MTN MoMo', airtel: 'Airtel Money', card: 'Card', bank: 'Bank', credit: 'Credit', deposit: 'Deposit' };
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

type Period = 'today' | 'yesterday' | '7' | '30' | 'month' | '12m' | 'custom';
const PERIODS: [Period, string][] = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['month', 'This month'], ['12m', 'Last 12 months'], ['custom', 'Pick dates…']];
const shift = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00') + n * 86_400_000).toISOString().slice(0, 10);

export function Reports() {
  const { me } = useMe();
  const [period, setPeriod] = useState<Period>('today');
  const [day, setDay] = useState(today());
  const [from, setFrom] = useState(daysAgo(6));
  const [to, setTo] = useState(today());
  const [tab, setTab] = useState<Tab>('sales');
  const [r, setR] = useState<Report | null>(null);
  const span: [string, string] = period === 'today' || period === 'yesterday' ? [day, day] : period === 'custom' ? [from, to]
    : ({ '7': [daysAgo(6), today()], '30': [daysAgo(29), today()], month: [monthStart(), today()], '12m': [shift(today(), -364), today()] } as Record<string, [string, string]>)[period]!;
  useEffect(() => { setR(null); api<Report>(`/reports?from=${span[0]}&to=${span[1]}`).then(setR).catch(() => {}); }, [span[0], span[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const single = span[0] === span[1];
  const pick = (p: Period) => { setPeriod(p); if (p === 'today') setDay(today()); if (p === 'yesterday') setDay(daysAgo(1)); };

  const hours = r ? r.byHour.map((v, h) => ({ v, h })).filter((x, i, a) => x.v > 0 || (i >= Math.min(...a.filter((y) => y.v).map((y) => y.h), 17) && i <= Math.max(...a.filter((y) => y.v).map((y) => y.h), 23))) : [];
  const busiest = r ? r.byHour.reduce((b, v, h) => (v > b.v ? { v, h } : b), { v: 0, h: -1 }) : null;
  const months = r && period === '12m' ? Object.entries(r.byDay.reduce<Record<string, number>>((m, d) => { const k = d.day.slice(0, 7); m[k] = (m[k] ?? 0) + d.sales; return m; }, {})) : [];
  const label = single ? nice(span[0]) : `${nice(span[0])} – ${nice(span[1])}`;
  const net = r ? r.summary.sales - (r.vat ?? 0) : 0;

  const sheets = (x: Report) => [
    { name: 'Summary', head: ['Figure', 'Value'], rows: [['Period', label], ['Sales (UGX)', x.summary.sales], ['Paid orders', x.summary.orders], ['Average order', x.summary.average], ['Gross profit', x.summary.grossProfit], ['VAT collected', x.vat ?? 0], ['Discounts', x.summary.discounts], ['Refunds', x.summary.refunds], ['Cancellations', x.summary.voids.count], ['Cancelled value', x.summary.voids.value]] as (string | number)[][] },
    { name: 'By day', head: ['Business day', 'Orders', 'Sales'], rows: x.byDay.map((d) => [d.day, d.orders, d.sales]) },
    { name: 'By category', head: ['Category', 'Sold', 'Sales', 'Profit'], rows: (x.byCategory ?? []).map((c) => [c.name, c.sold, c.sales, c.profit]) },
    { name: 'Products', head: ['Item', 'Sold', 'Sales', 'Cost', 'Profit'], rows: x.products.map((p) => [p.name, p.sold, p.sales, p.cost, p.profit]) },
    { name: 'Staff', head: ['Staff', 'Orders', 'Sales', 'Discounts'], rows: x.staff.map((s) => [s.name, s.orders, s.sales, s.discounts]) },
    { name: 'Payments', head: ['Method', 'Type', 'Count', 'Total'], rows: x.payments.map((p) => [METHOD[p.method], p.kind === 'sale' ? 'Sale' : 'Credit paid back', p.count, p.total]) },
    { name: 'Split payments', head: ['Receipt', 'Table', 'Waiter', 'Total', 'Paid'], rows: (x.splitPayments ?? []).map((sp) => [sp.receipt_no, sp.table_label, sp.waiter, sp.total, sp.parts.map((pt) => `${METHOD[pt.method]} ${ugx(pt.amount)}`).join(' + ')]) },
    { name: 'Cancellations', head: ['When', 'Receipt', 'What', 'Value', 'Reason', 'By'], rows: x.cancellations.map((c) => [c.at, c.receipt_no, c.kind === 'bill' ? 'Whole bill' : `${c.quantity} × ${c.name}`, c.value, c.reason, c.by]) },
  ];
  const excel = () => r && downloadXlsx(`Report_${span[0]}_to_${span[1]}.xlsx`, sheets(r));
  const pdf = () => r && downloadPdf(`Report_${span[0]}_to_${span[1]}.pdf`, {
    business: me?.business.name ?? 'Tilli', title: 'Reports & analytics', subtitle: label,
    figures: [['Sales', `UGX ${ugx(r.summary.sales)}`], ['Orders', String(r.summary.orders)], ['Gross profit', `UGX ${ugx(r.summary.grossProfit)}`], ['Cancelled', String(r.summary.voids.count)]],
    sections: [
      { heading: 'Sales by category', head: ['Category', 'Sold', 'Sales', 'Profit'], rows: (r.byCategory ?? []).map((c) => [c.name, c.sold, c.sales, c.profit ?? '—']), numeric: [1, 2, 3] },
      { heading: 'Top selling products', head: ['Item', 'Sold', 'Sales', 'Profit'], rows: r.products.slice(0, 25).map((p) => [p.name, p.sold, p.sales, p.profit ?? '—']), numeric: [1, 2, 3] },
      { heading: 'Staff', head: ['Staff', 'Orders', 'Sales', 'Discounts'], rows: r.staff.map((x) => [x.name, x.orders, x.sales, x.discounts]), numeric: [1, 2, 3] },
      { heading: 'How customers paid', head: ['Method', 'Type', 'Count', 'Total'], rows: r.payments.map((p) => [METHOD[p.method], p.kind === 'sale' ? 'Sale' : 'Credit paid back', p.count, p.total]), numeric: [2, 3] },
      ...(r.cancellations.length ? [{ heading: 'Cancelled & voided', head: ['When', 'Receipt', 'What', 'Value', 'Reason'], rows: r.cancellations.map((c) => [new Date(c.at).toLocaleString('en-GB'), c.receipt_no, c.kind === 'bill' ? 'Whole bill' : `${c.quantity} × ${c.name}`, c.value, c.reason]), numeric: [3] }] : []),
    ],
  });

  return (<>
    <PageHero title="Reports & Analytics" sub={`${label} · all branches`}>
      <Btn className="border-white/20 bg-white/10 text-white hover:bg-white/20" onClick={() => void pdf()} disabled={!r}><FileText />PDF</Btn>
      <Btn variant="primary" onClick={() => void excel()} disabled={!r}><FileSpreadsheet />Excel</Btn>
    </PageHero>
    <div className="flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {single && period !== 'custom' && <Btn aria-label="Previous day" onClick={() => { setPeriod('today'); setDay(shift(day, -1)); }}><ChevronLeft /></Btn>}
        <select aria-label="Period" className="h-10 rounded-xl border border-gray-300 bg-white px-3 text-sm font-medium" value={period === 'today' && day !== today() ? 'today' : period} onChange={(e) => pick(e.target.value as Period)}>{PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        {single && period !== 'custom' && <Btn aria-label="Next day" disabled={day >= today()} onClick={() => { setPeriod('today'); setDay(shift(day, 1)); }}><ChevronRight /></Btn>}
        {period === 'custom' && (<>
          <input type="date" aria-label="Start date" className="h-10 rounded-xl border border-gray-300 bg-white px-3 text-sm" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          <span className="text-sm text-stone-500">to</span>
          <input type="date" aria-label="End date" className="h-10 rounded-xl border border-gray-300 bg-white px-3 text-sm" value={to} min={from} max={today()} onChange={(e) => setTo(e.target.value)} />
        </>)}
      </div>
      <Tabs label="Report" value={tab} onChange={setTab} items={[{ value: 'sales', label: 'Sales' }, { value: 'categories', label: 'Categories' }, { value: 'products', label: 'Products' }, { value: 'staff', label: 'Staff' }, { value: 'payments', label: 'Payments' }, { value: 'cancellations', label: 'Cancellations' }]} />
    </div>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Stat i={0} label="Total sales" value={r?.summary.sales ?? 0} sub={r?.summary.refunds ? `after ${ugx(r.summary.refunds)} refunded` : undefined} />
      <Stat i={1} label="Orders" value={r?.summary.orders ?? 0} money={false} sub={r ? `average UGX ${ugx(r.summary.average)}` : undefined} />
      <Stat i={2} label="Total profit" value={r?.summary.grossProfit ?? 0} sub={r && r.summary.profitCoverage < 0.999 ? `items with a cost: ${Math.round(r.summary.profitCoverage * 100)}% of sales` : r && r.summary.sales ? `margin ${Math.round((r.summary.grossProfit / r.summary.sales) * 100)}%` : undefined} />
      <Stat i={3} label={r?.vat ? 'VAT collected' : 'Net sales'} value={r?.vat ? r.vat : net} sub={r?.vat ? `net sales UGX ${ugx(net)}` : r?.summary.discounts ? `after UGX ${ugx(r.summary.discounts)} discounts` : undefined} />
      <Stat i={4} label="Cancelled & voided" value={r?.summary.voids.count ?? 0} money={false} sub={r ? `UGX ${ugx(r.summary.voids.value)}` : undefined} />
    </div>

    <section key={tab + span.join()} className="glass page-swap" style={{ borderRadius: 22, padding: 20, overflowX: 'auto' }}>
      {!r ? <div className="skeleton" style={{ height: 200 }} /> : tab === 'sales' ? (<>
        <h2 style={{ margin: 0, fontSize: 17 }}>{single ? 'Sales by hour' : period === '12m' ? 'Sales by month' : 'Sales by day'}</h2>
        <p style={{ margin: '2px 0 8px', fontSize: 13, color: '#6b6878' }}>Thousands of UGX</p>
        {single ? <Bars values={hours.map((x) => x.v)} labels={hours.map((x) => `${String(x.h).padStart(2, '0')}:00`)} />
          : period === '12m' ? <Bars values={months.map(([, v]) => v)} labels={months.map(([m]) => new Date(m + '-15').toLocaleDateString('en-GB', { month: 'short' }))} unit={1_000_000} />
          : <Bars values={r.byDay.map((d) => d.sales)} labels={r.byDay.map((d) => new Date(d.day + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))} />}
        {period === '12m' && <p className="m-0 text-xs text-stone-500">Millions of UGX per month.</p>}
        {r.summary.orders === 0 && <p style={{ fontSize: 14, color: '#6b6878' }}>No paid orders in this period.</p>}
        {single && busiest && busiest.v > 0 && <p style={{ margin: '10px 0 0', fontSize: 14 }}>Busiest hour: <strong>{String(busiest.h).padStart(2, '0')}:00</strong>, UGX {ugx(busiest.v)}.</p>}
        {r.summary.discounts > 0 && <p style={{ margin: '4px 0 0', fontSize: 14, color: '#55526a' }}>Discounts given: UGX {ugx(r.summary.discounts)}.</p>}
      </>) : tab === 'categories' ? (
        !(r.byCategory ?? []).length ? <p className="text-sm text-stone-500">No category data for this period.</p> : (<>
          <h2 style={{ margin: '0 0 10px', fontSize: 17 }}>Sales by category</h2>
          <div className="space-y-2.5">{r.byCategory!.map((c) => { const pct = r.summary.sales ? (c.sales / (r.summary.sales + r.summary.refunds)) * 100 : 0; return (
            <div key={c.name}>
              <div className="flex justify-between text-sm"><span className="font-semibold">{c.name} <span className="font-normal text-stone-500">· {c.sold} sold</span></span><span className="tabular-nums"><strong>UGX {ugx(c.sales)}</strong> <span className="text-stone-500">· {pct.toFixed(0)}%{c.profit != null ? ` · profit ${ugx(c.profit)}` : ''}</span></span></div>
              <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-stone-100"><div className="bar h-full rounded-full bg-gradient-to-r from-orange-400 to-orange-600" style={{ width: `${pct}%` }} /></div>
            </div>); })}</div>
        </>)
      ) : tab === 'products' ? (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 560 }}>
          <thead><tr>{['Item', 'Sold', 'Sales', 'Cost', 'Profit'].map((h, i) => <th key={h} style={{ ...th, textAlign: i ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
          <tbody className="stagger">{r.products.map((p, i) => (
            <tr key={p.name} style={{ ['--i' as string]: Math.min(i, 12) }}><td style={{ ...td, fontWeight: 700 }}>{p.name}</td><td className="num" style={{ ...td, textAlign: 'right' }}>{p.sold}</td><td className="num" style={{ ...td, textAlign: 'right' }}>{ugx(p.sales)}</td>
              <td className="num" style={{ ...td, textAlign: 'right', color: '#6b6878' }}>{p.cost == null ? '—' : ugx(p.cost)}</td><td className="num" style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{p.profit == null ? '—' : ugx(p.profit)}</td></tr>
          ))}{!r.products.length && <tr><td colSpan={5} style={td}>No items sold in this period.</td></tr>}</tbody>
        </table>
      ) : tab === 'staff' ? (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 480 }}>
          <thead><tr>{['Staff', 'Orders', 'Sales', 'Discounts'].map((h, i) => <th key={h} style={{ ...th, textAlign: i ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
          <tbody className="stagger">{r.staff.map((x, i) => (
            <tr key={x.name} style={{ ['--i' as string]: i }}><td style={{ ...td, fontWeight: 700 }}>{x.name}</td><td className="num" style={{ ...td, textAlign: 'right' }}>{x.orders}</td><td className="num" style={{ ...td, textAlign: 'right' }}>{ugx(x.sales)}</td><td className="num" style={{ ...td, textAlign: 'right' }}>{ugx(x.discounts)}</td></tr>
          ))}{!r.staff.length && <tr><td colSpan={4} style={td}>No sales in this period.</td></tr>}</tbody>
        </table>
      ) : tab === 'payments' ? (<>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 480 }}>
          <thead><tr>{['Method', 'Type', 'Payments', 'Total'].map((h, i) => <th key={h} style={{ ...th, textAlign: i > 1 ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
          <tbody className="stagger">{r.payments.map((p, i) => (
            <tr key={p.method + p.kind} style={{ ['--i' as string]: i }}><td style={{ ...td, fontWeight: 700 }}>{METHOD[p.method]}</td><td style={td}>{p.kind === 'sale' ? 'Sale' : 'Credit paid back'}</td><td className="num" style={{ ...td, textAlign: 'right' }}>{p.count}</td><td className="num" style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{ugx(p.total)}</td></tr>
          ))}{!r.payments.length && <tr><td colSpan={4} style={td}>No payments in this period.</td></tr>}</tbody>
        </table>
        <h3 style={{ margin: '22px 0 4px', fontSize: 15 }}>Split payment audit</h3>
        <p className="m-0 mb-2 text-[13px] text-stone-500">Bills paid in more than one part or more than one way.</p>
        {!(r.splitPayments ?? []).length ? <p className="text-sm text-stone-500">No split payments in this period.</p> : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 560 }}><tbody>{r.splitPayments!.map((x) => (
            <tr key={x.id}><td className="num" style={td}>{single ? time(x.at) : new Date(x.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td><td style={{ ...td, fontWeight: 600 }}>{x.receipt_no}{x.table_label ? ` · ${x.table_label}` : ''}</td><td style={td}>{x.waiter}</td>
              <td style={td}>{x.parts.map((pt, i) => <span key={i} className="mr-1.5 inline-block rounded bg-stone-100 px-1.5 py-0.5 text-xs">{pt.label ? `${pt.label}: ` : ''}{METHOD[pt.method]} {ugx(pt.amount)}</span>)}</td><td className="num" style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{ugx(x.total)}</td></tr>
          ))}</tbody></table>
        )}
      </>) : (<>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 640 }}>
          <thead><tr>{['When', 'Receipt', 'What', 'Value', 'Reason', 'By'].map((h) => <th key={h} style={{ ...th, textAlign: h === 'Value' ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
          <tbody className="stagger">{r.cancellations.map((c, i) => (
            <tr key={i} style={{ ['--i' as string]: Math.min(i, 12) }}><td className="num" style={td}>{single ? time(c.at) : `${new Date(c.at).toLocaleDateString('en-GB')} ${time(c.at)}`}</td><td style={td}>{c.receipt_no}</td>
              <td style={{ ...td, fontWeight: 600 }}>{c.kind === 'bill' ? `Whole bill${c.table_label ? ` · ${c.table_label}` : ''}` : `${c.quantity} × ${c.name}`}</td><td className="num" style={{ ...td, textAlign: 'right' }}>{ugx(c.value)}</td><td style={td}>{c.reason}</td><td style={td}>{c.by?.split(' ')[0] ?? '—'}</td></tr>
          ))}{!r.cancellations.length && <tr><td colSpan={6} style={td}>Nothing cancelled in this period.</td></tr>}</tbody>
        </table>
        {r.refunds.length > 0 && <>
          <h3 style={{ margin: '20px 0 6px', fontSize: 15 }}>Refunds</h3>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}><tbody>{r.refunds.map((x, i) => (
            <tr key={i}><td className="num" style={td}>{time(x.at)}</td><td style={td}>{x.receipt_no}</td><td className="num" style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{ugx(x.amount)}</td><td style={td}>{METHOD[x.method]}</td><td style={td}>{x.reason}</td><td style={td}>{x.by.split(' ')[0]}</td></tr>
          ))}</tbody></table>
        </>}
        {[['Transferred tables', r.transfers ?? []], ['Merged tables', r.merges ?? []]].map(([title, list]) => (
          <div key={title as string}>
            <h3 style={{ margin: '20px 0 6px', fontSize: 15 }}>{title as string}</h3>
            {!(list as Move[]).length ? <p className="text-sm text-stone-500">None in this period.</p> : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}><tbody>{(list as Move[]).map((m, i) => (
                <tr key={i}><td className="num" style={td}>{single ? time(m.at) : new Date(m.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                  <td style={td}>{m.action === 'order.moved' ? `${m.details.receipt ?? ''}: ${[m.details.to !== undefined && `${m.details.from ?? 'no table'} → ${m.details.to ?? 'no table'}`, m.details.waiter && `waiter ${m.details.waiter}`].filter(Boolean).join(', ') || 'moved'}` : `${Array.isArray(m.details.from) ? m.details.from.length : ''} bill(s) into ${m.details.into ?? ''}`}</td>
                  <td style={td}>{m.details.reason ?? ''}</td><td style={td}>Processed by {m.by ?? '—'}</td></tr>
              ))}</tbody></table>
            )}
          </div>
        ))}
      </>)}
    </section>
  </>);
}
