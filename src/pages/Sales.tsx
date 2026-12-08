import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatMoney } from '../shared';
import { api } from '../lib/api';
import { can, useMe } from '../lib/me';
import { daysAgo, downloadCsv, monthStart, nice, time, today } from '../lib/dates';
import { PageHero } from '../components/AppShell';
import { Modal, Pill, Stat, useToast } from '../components/ui';
import { PrintPortal, ReceiptPaper, receiptFromServer, type ReceiptData, type ServerOrder } from '../components/Receipt';

const METHOD: Record<string, string> = { cash: 'Cash', mtn: 'MTN MoMo', airtel: 'Airtel Money', card: 'Card', bank: 'Bank', credit: 'Credit' };
const ugx = (n: number) => n.toLocaleString('en-US');
const th = { padding: '10px 10px', fontWeight: 600, fontSize: 12, textTransform: 'uppercase' as const, letterSpacing: '.05em', color: '#6b6878', whiteSpace: 'nowrap' as const };

interface SaleRow { id: string; receipt_no: string; table_label: string | null; status: string; total: number; refunded: number; customer_name: string | null; closed_at: string | null; void_reason: string | null; waiter: string; day: string; items: number; methods: string[] }
interface SalesData { from: string; to: string; waiters: { id: string; name: string }[]; summary: { orders: number; sales: number; average: number; voids: number; refunds: number }; sales: SaleRow[] }

const methodsText = (m: string[]) => (m.length > 1 ? m.map((x) => (x === 'mtn' || x === 'airtel' ? 'MoMo' : METHOD[x])).filter((v, i, a) => a.indexOf(v) === i).join(' + ') : METHOD[m[0] ?? ''] ?? '—');

export function Sales() {
  const [range, setRange] = useState<'today' | 'yesterday' | '7' | 'month'>('today');
  const [method, setMethod] = useState('');
  const [waiter, setWaiter] = useState('');
  const [q, setQ] = useState('');
  const [data, setData] = useState<SalesData | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const span = { today: [today(), today()], yesterday: [daysAgo(1), daysAgo(1)], '7': [daysAgo(6), today()], month: [monthStart(), today()] }[range];

  const load = useCallback(() => {
    const p = new URLSearchParams({ from: span[0]!, to: span[1]! });
    if (method) p.set('method', method);
    if (waiter) p.set('waiter', waiter);
    if (q.trim()) p.set('q', q.trim());
    return api<SalesData>(`/sales?${p}`).then(setData).catch(() => {});
  }, [span[0], span[1], method, waiter, q]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);

  const exportCsv = () => data && downloadCsv(`tilli-sales-${data.from}-to-${data.to}.csv`, [
    ['Receipt', 'Business day', 'Time', 'Table', 'Waiter', 'Items', 'Payment', 'Amount (UGX)', 'Refunded', 'Status'],
    ...data.sales.map((s) => [s.receipt_no, s.day, time(s.closed_at), s.table_label, s.waiter, s.items, methodsText(s.methods), s.total, s.refunded, s.status]),
  ]);
  const sel = { height: 40, borderRadius: 12, border: '1px solid rgba(22,20,31,.12)', background: 'rgba(255,255,255,.85)', padding: '0 10px', fontSize: 14, fontWeight: 600 };

  return (<>
    <PageHero title="Sales" sub={`Every paid sale · ${span[0] === span[1] ? nice(span[0]!) : `${nice(span[0]!)} – ${nice(span[1]!)}`}`}>
      <button className="btn-ghost-dark" onClick={exportCsv} disabled={!data?.sales.length}>Download for Excel</button>
    </PageHero>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
      <Stat i={0} label="Paid sales" value={data?.summary.orders ?? 0} money={false} sub="orders" />
      <Stat i={1} label="Sales" value={data?.summary.sales ?? 0} sub={data?.summary.refunds ? `after ${ugx(data.summary.refunds)} refunded` : undefined} />
      <Stat i={2} label="Average order" value={data?.summary.average ?? 0} />
      <Stat i={3} label="Cancelled bills" value={data?.summary.voids ?? 0} money={false} sub="reasons on each sale" />
    </div>
    <div className="glass" style={{ borderRadius: 18, padding: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      <input aria-label="Search receipt, table, waiter or customer" className="field" style={{ height: 40, flex: '1 1 220px', maxWidth: 340 }} placeholder="Search receipt, table or waiter" value={q} onChange={(e) => setQ(e.target.value)} />
      <select aria-label="Day" style={sel} value={range} onChange={(e) => setRange(e.target.value as typeof range)}>
        <option value="today">Today</option><option value="yesterday">Yesterday</option><option value="7">Last 7 days</option><option value="month">This month</option>
      </select>
      <select aria-label="Payment method" style={sel} value={method} onChange={(e) => setMethod(e.target.value)}>
        <option value="">All methods</option>{Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <select aria-label="Waiter" style={sel} value={waiter} onChange={(e) => setWaiter(e.target.value)}>
        <option value="">Everyone</option>{data?.waiters.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
      </select>
    </div>
    <section className="glass" style={{ borderRadius: 20, padding: '8px 12px', overflowX: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '8px 10px 4px', gap: 12, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0, fontSize: 16 }}>Sales transactions</h3><span style={{ fontSize: 13, color: '#6b6878' }}>Tap a sale to see items, reprint, reopen or refund</span>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 760 }}>
        <thead><tr style={{ textAlign: 'left' }}>{['Receipt', 'Time', 'Table', 'Waiter', 'Items', 'Payment', 'Amount (UGX)', ''].map((h) => <th key={h} style={{ ...th, textAlign: h === 'Amount (UGX)' || h === 'Items' ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
        <tbody className="stagger">
          {data === null && <tr><td colSpan={8}><div className="skeleton" style={{ height: 120, margin: 8 }} /></td></tr>}
          {data?.sales.map((s, i) => (
            <tr key={s.id} className="row-hover" onClick={() => setOpen(s.id)} style={{ borderTop: '1px solid rgba(22,20,31,.06)', cursor: 'pointer', ['--i' as string]: Math.min(i, 12) }}>
              <td style={{ padding: '12px 10px', fontWeight: 700 }}>{s.receipt_no}</td>
              <td className="num" style={{ padding: 10 }}>{range === 'today' || range === 'yesterday' ? time(s.closed_at) : `${nice(s.day)} ${time(s.closed_at)}`}</td>
              <td style={{ padding: 10 }}>{s.table_label ?? '—'}</td>
              <td style={{ padding: 10 }}>{s.waiter.split(' ')[0]}</td>
              <td className="num" style={{ padding: 10, textAlign: 'right' }}>{s.items}</td>
              <td style={{ padding: 10 }}>{s.status === 'void' ? '—' : methodsText(s.methods)}</td>
              <td className="num" style={{ padding: 10, textAlign: 'right', fontWeight: 700, textDecoration: s.status === 'void' ? 'line-through' : 'none' }}>{ugx(s.total - s.refunded)}</td>
              <td style={{ padding: 10 }}>{s.status === 'void' ? <Pill tone="red">Cancelled</Pill> : s.status === 'credit' ? <Pill tone="amber">Credit</Pill> : s.refunded ? <Pill tone="orange">Refund</Pill> : null}</td>
            </tr>
          ))}
          {data?.sales.length === 0 && <tr><td colSpan={8} style={{ padding: 18, color: '#6b6878' }}>No sales for these filters.</td></tr>}
        </tbody>
      </table>
    </section>
    {open && <SaleDetail id={open} onClose={() => setOpen(null)} onChanged={() => void load()} />}
  </>);
}

interface Detail extends ServerOrder {
  id: string; status: string; refunded: number; customer_name: string | null; void_reason: string | null;
  lines: (ServerOrder['lines'][number] & { id: string; note: string | null })[];
  refunds: { id: string; amount: number; method: string; reason: string; lines: { lineId: string; name: string; quantity: number }[]; created_at: string; by: string }[];
}

function SaleDetail({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { me } = useMe();
  const toast = useToast();
  const [o, setO] = useState<Detail | null>(null);
  const [mode, setMode] = useState<'view' | 'refund' | 'reopen'>('view');
  const [printing, setPrinting] = useState<ReceiptData | null>(null);
  const [settings, setSettings] = useState<{ receipt?: { header?: string; footer?: string; showWaiter?: boolean; paperWidth?: string } }>({});
  const load = useCallback(() => api<Detail>(`/orders/${id}`).then(setO), [id]);
  useEffect(() => { void load(); api<typeof settings>('/settings').then(setSettings).catch(() => {}); }, [load]);

  const refundedQty = (lineId: string) => (o?.refunds ?? []).reduce((a, r) => a + r.lines.filter((l) => l.lineId === lineId).reduce((b, l) => b + l.quantity, 0), 0);
  const live = (o?.lines ?? []).filter((l) => !l.voided_at);
  const branch = me?.branches[0];
  const receipt = o && me ? receiptFromServer(o, { name: me.business.name, tin: me.business.tin, vat_registered: me.business.vat_registered, address: branch?.address, phone: branch?.phone }, settings.receipt) : null;

  return (
    <Modal title={o ? `Sale ${o.receipt_no}` : 'Sale'} onClose={onClose} width={mode === 'view' ? 720 : 520}>
      {(close) => !o ? <div className="skeleton" style={{ height: 200 }} /> : (<>
        <p style={{ margin: '0 0 12px', fontSize: 14, color: '#6b6878' }}>{o.table_label ?? 'No table'} · {o.waiter} · {o.closed_at ? `${new Date(o.closed_at).toLocaleDateString('en-GB')} ${time(o.closed_at)}` : 'open'}</p>
        {mode === 'view' && (
          <div className="flex flex-col md:flex-row" style={{ gap: 16 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              {o.status === 'void' && <div className="err" style={{ marginTop: 0 }}>Cancelled: {o.void_reason}</div>}
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, fontSize: 14 }}>
                {o.lines.map((l) => (
                  <li key={l.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderTop: '1px solid rgba(22,20,31,.06)', color: l.voided_at ? '#8a8799' : undefined, textDecoration: l.voided_at ? 'line-through' : 'none' }}>
                    <span>{l.quantity} × {l.name}{refundedQty(l.id) > 0 && <Pill tone="orange">{refundedQty(l.id)} refunded</Pill>}</span><span className="num">{ugx(l.quantity * Number(l.unit_price))}</span>
                  </li>
                ))}
              </ul>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderTop: '1px solid rgba(22,20,31,.12)', fontWeight: 700 }}><span>Total</span><span className="num">{formatMoney(Number(o.total))}</span></div>
              {o.payments.map((p, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, color: '#55526a' }}><span>{METHOD[p.method]}{p.reference ? ` · ${p.reference}` : ''}</span><span className="num">{ugx(Number(p.amount))}</span></div>)}
              {o.refunds.map((r) => <div key={r.id} style={{ marginTop: 8, padding: 10, borderRadius: 12, background: '#fff7ed', fontSize: 13 }}><strong>Refunded {formatMoney(Number(r.amount))}</strong> in {METHOD[r.method]} by {r.by} · {r.reason}</div>)}
              {o.status !== 'void' && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 16 }}>
                  {receipt && <button className="btn-ink" style={{ width: 'auto', padding: '0 18px', height: 44 }} onClick={() => setPrinting(receipt)}>Reprint receipt</button>}
                  {can(me, 'approve') && Number(o.refunded) < Number(o.total) && <button onClick={() => setMode('refund')} className="btn-outline">Refund</button>}
                  {can(me, 'approve') && Number(o.refunded) === 0 && <button onClick={() => setMode('reopen')} className="btn-outline">Reopen bill</button>}
                </div>
              )}
            </div>
            {receipt && o.status !== 'void' && <div className="md-only" style={{ flex: 'none', alignSelf: 'flex-start', boxShadow: '0 10px 30px -12px rgba(22,20,31,.3)', borderRadius: 4, transform: 'scale(.9)', transformOrigin: 'top right' }}><ReceiptPaper r={receipt} /></div>}
          </div>
        )}
        {mode === 'refund' && <RefundForm o={o} live={live} refundedQty={refundedQty} onCancel={() => setMode('view')} onDone={(amount) => { toast(`Refunded ${formatMoney(amount)}`); setMode('view'); void load(); onChanged(); }} />}
        {mode === 'reopen' && <ReopenForm id={o.id} onCancel={() => setMode('view')} onDone={() => { toast('Bill reopened. Find it in the Waiting List.'); onChanged(); close(); }} />}
        {printing && <PrintPortal r={printing} onDone={() => setPrinting(null)} />}
      </>)}
    </Modal>
  );
}

function RefundForm({ o, live, refundedQty, onCancel, onDone }: { o: Detail; live: Detail['lines']; refundedQty: (id: string) => number; onCancel: () => void; onDone: (amount: number) => void }) {
  const [qty, setQty] = useState<Record<string, number>>({});
  const [method, setMethod] = useState('cash');
  const [reason, setReason] = useState('');
  const [restock, setRestock] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = Object.entries(qty).filter(([, n]) => n > 0).map(([lineId, quantity]) => ({ lineId, quantity }));
  const gross = chosen.reduce((a, c) => a + c.quantity * Number(live.find((l) => l.id === c.lineId)!.unit_price), 0);
  const estimate = Math.min(gross - Math.round(gross * Number(o.discount_percent) / 100), Number(o.total) - Number(o.refunded));
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { const r = await api<{ amount: number }>(`/orders/${o.id}/refund`, { body: { lines: chosen, method, reason, restock } }); onDone(r.amount); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit}>
      <p style={{ margin: '0 0 8px', fontSize: 14, fontWeight: 600 }}>Which items are coming back?</p>
      {live.map((l) => {
        const left = l.quantity - refundedQty(l.id);
        const n = qty[l.id] ?? 0;
        return (
          <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid rgba(22,20,31,.06)', opacity: left ? 1 : 0.5 }}>
            <span style={{ flex: 1, fontSize: 14 }}>{l.name} <span style={{ color: '#8a8799' }}>· {left} of {l.quantity} left</span></span>
            <button type="button" aria-label="One less" disabled={!n} onClick={() => setQty({ ...qty, [l.id]: n - 1 })} className="qty-btn">−</button>
            <span className="num" style={{ width: 22, textAlign: 'center', fontWeight: 700 }}>{n}</span>
            <button type="button" aria-label="One more" disabled={n >= left} onClick={() => setQty({ ...qty, [l.id]: n + 1 })} className="qty-btn">+</button>
          </div>
        );
      })}
      <label className="lbl" htmlFor="rf-m">Give the money back as</label>
      <select id="rf-m" className="field" value={method} onChange={(e) => setMethod(e.target.value)}>{['cash', 'mtn', 'airtel', 'card', 'bank'].map((m) => <option key={m} value={m}>{METHOD[m]}</option>)}</select>
      <label className="lbl" htmlFor="rf-r">Why?</label>
      <input id="rf-r" className="field" placeholder="e.g. Warm beer, sent back" value={reason} onChange={(e) => setReason(e.target.value)} required />
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 12, fontSize: 14, fontWeight: 600 }}><input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} style={{ width: 18, height: 18, accentColor: '#16141f' }} />Put the items back in stock</label>
      {err && <div className="err">{err}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
        <button type="button" onClick={onCancel} className="btn-outline" style={{ flex: 1, height: 50 }}>Back</button>
        <button className="btn-ink" style={{ flex: 2 }} disabled={!chosen.length || busy}>{busy ? 'Refunding…' : chosen.length ? `Refund ${formatMoney(Math.max(0, estimate))}` : 'Choose items'}</button>
      </div>
      <p style={{ margin: '10px 0 0', fontSize: 13, color: '#6b6878' }}>A cash refund comes out of today's drawer, so End of Day expects less cash.</p>
    </form>
  );
}

function ReopenForm({ id, onCancel, onDone }: { id: string; onCancel: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api(`/orders/${id}/reopen`, { body: { reason } }); onDone(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit}>
      <p style={{ margin: '0 0 8px', fontSize: 14, lineHeight: 1.55, color: '#55526a' }}>The bill goes back to the Waiting List as unpaid, and its payments are cancelled. Use this when a sale was paid on the wrong bill or the wrong way, on the same day.</p>
      <label className="lbl" htmlFor="ro-r">Why?</label>
      <input id="ro-r" className="field" placeholder="e.g. Paid by MoMo, recorded as cash" value={reason} onChange={(e) => setReason(e.target.value)} required />
      {err && <div className="err">{err}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
        <button type="button" onClick={onCancel} className="btn-outline" style={{ flex: 1, height: 50 }}>Back</button>
        <button className="btn-ink" style={{ flex: 2 }} disabled={busy}>{busy ? 'Reopening…' : 'Reopen bill'}</button>
      </div>
    </form>
  );
}
