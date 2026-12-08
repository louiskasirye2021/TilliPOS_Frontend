import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatMoney, uuidv7 } from '../shared';
import { api } from '../lib/api';
import { can, useMe } from '../lib/me';
import { daysAgo, monthStart, nice, time, today } from '../lib/dates';
import { PageHero } from '../components/AppShell';
import { Modal, Pill, Stat, useToast } from '../components/ui';
import { Btn, Chips, Field, Footer, Input, MoneyInput, Notice, Seg } from '../components/form';
import { Stepper } from '../components/OrderActions';
import { downloadPdf, downloadXlsx } from '../lib/exporters';
import { Ban, FileSpreadsheet, FileText, PencilLine, Plus, Printer, RotateCcw, Search, Undo2, UserRound, Wallet, X } from 'lucide-react';
import { PrintPortal, ReceiptPaper, receiptFromServer, type ReceiptData, type ServerOrder } from '../components/Receipt';

const METHOD: Record<string, string> = { cash: 'Cash', mtn: 'MTN MoMo', airtel: 'Airtel Money', card: 'Card', bank: 'Bank', credit: 'Credit', deposit: 'Deposit' };
const ugx = (n: number) => n.toLocaleString('en-US');
const th = { padding: '10px 10px', fontWeight: 600, fontSize: 12, textTransform: 'uppercase' as const, letterSpacing: '.05em', color: '#6b6878', whiteSpace: 'nowrap' as const };

interface SaleRow { id: string; receipt_no: string; table_label: string | null; status: string; total: number; refunded: number; customer_name: string | null; closed_at: string | null; void_reason: string | null; waiter: string; waiter_id: string; day: string; items: number; methods: string[]; walkout_value?: number | string | null }
interface SalesData { from: string; to: string; waiters: { id: string; name: string }[]; days: { id: string; day: string; status: string; closed_at: string | null }[]; summary: { orders: number; sales: number; average: number; voids: number; walkouts: number; walkoutValue: number; refunds: number }; sales: SaleRow[] }

const methodsText = (m: string[]) => (m.length > 1 ? m.map((x) => (x === 'mtn' || x === 'airtel' ? 'MoMo' : METHOD[x])).filter((v, i, a) => a.indexOf(v) === i).join(' + ') : METHOD[m[0] ?? ''] ?? '—');

type Preset = 'today' | 'yesterday' | '7' | '30' | 'month' | 'custom';
const PRESETS: [Preset, string][] = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['month', 'This month'], ['custom', 'Pick dates…']];
const selCls = 'h-10 rounded-xl border border-gray-300 bg-white px-3 text-sm font-medium text-stone-800 outline-none focus:border-orange-500/60 focus:ring-4 focus:ring-orange-500/15';

export function Sales() {
  const { me } = useMe();
  const toast = useToast();
  const [preset, setPreset] = useState<Preset>('today');
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [dayId, setDayId] = useState('');
  const [method, setMethod] = useState('');
  const [waiter, setWaiter] = useState('');
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const [data, setData] = useState<SalesData | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [lastPick, setLastPick] = useState<number | null>(null);
  const [bulk, setBulk] = useState<null | 'method' | 'waiter'>(null);
  const span: [string, string] = preset === 'custom' ? [from, to] : ({ today: [today(), today()], yesterday: [daysAgo(1), daysAgo(1)], '7': [daysAgo(6), today()], '30': [daysAgo(29), today()], month: [monthStart(), today()] } as Record<string, [string, string]>)[preset]!;

  const load = useCallback(() => {
    const p = new URLSearchParams({ from: span[0], to: span[1], status });
    if (method) p.set('method', method);
    if (waiter) p.set('waiter', waiter);
    if (dayId) p.set('dayId', dayId);
    if (q.trim()) p.set('q', q.trim());
    return api<SalesData>(`/sales?${p}`).then((d) => { setData(d); setPicked((s) => new Set([...s].filter((id) => d.sales.some((x) => x.id === id)))); }).catch((e) => toast((e as Error).message, 'err'));
  }, [span[0], span[1], method, waiter, q, dayId, status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !open && !bulk) setPicked(new Set()); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [open, bulk]);

  const filtered = !!(method || waiter || dayId || q || status !== 'all' || preset !== 'today');
  const clear = () => { setMethod(''); setWaiter(''); setDayId(''); setQ(''); setStatus('all'); setPreset('today'); };
  const rows = data?.sales ?? [];
  const chosen = rows.filter((s) => picked.has(s.id));
  const toggle = (i: number, shift: boolean) => {
    const id = rows[i]!.id;
    setPicked((s) => {
      const n = new Set(s);
      if (shift && lastPick !== null) { const [a, b] = [Math.min(lastPick, i), Math.max(lastPick, i)]; for (let k = a; k <= b; k++) n.add(rows[k]!.id); }
      else if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
    setLastPick(i);
  };
  const label = span[0] === span[1] ? nice(span[0]) : `${nice(span[0])} – ${nice(span[1])}`;
  const sheetRows = (list: SaleRow[]) => list.map((s) => [s.receipt_no, s.day, time(s.closed_at), s.table_label ?? '', s.waiter, s.items, s.status === 'void' ? 'Cancelled' : methodsText(s.methods), s.total, s.refunded, STATUS[s.status] ?? s.status]);
  const HEAD = ['Receipt', 'Business day', 'Time', 'Table', 'Waiter', 'Items', 'Payment', 'Amount (UGX)', 'Refunded', 'Status'];
  const excel = (list = rows, selectedOnly = false) => downloadXlsx(`${selectedOnly ? 'Selected_Sales' : 'Sales'}_${span[0]}_to_${span[1]}.xlsx`, [{ name: 'Sales', head: HEAD, rows: sheetRows(list) }]);
  const pdf = () => data && downloadPdf(`Sales_${span[0]}_to_${span[1]}.pdf`, {
    business: me?.business.name ?? 'Tilli', title: 'Sales report', subtitle: label,
    figures: [['Paid sales', String(data.summary.orders)], ['Sales', `UGX ${ugx(data.summary.sales)}`], ['Average', `UGX ${ugx(data.summary.average)}`], ['Cancelled', String(data.summary.voids)]],
    sections: [{ head: ['Receipt', 'Day', 'Time', 'Table', 'Waiter', 'Items', 'Payment', 'Amount'], rows: rows.map((s) => [s.receipt_no, s.day, time(s.closed_at), s.table_label ?? '', s.waiter, s.items, s.status === 'void' ? 'Cancelled' : methodsText(s.methods), s.total - s.refunded]), numeric: [5, 7] }],
  });

  return (<>
    <PageHero title="Sales" sub={`View and check every completed sale · ${label}`}>
      <Btn className="border-white/20 bg-white/10 text-white hover:bg-white/20" onClick={() => void pdf()} disabled={!rows.length}><FileText />PDF</Btn>
      <Btn variant="primary" onClick={() => void excel()} disabled={!rows.length}><FileSpreadsheet />Excel</Btn>
    </PageHero>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat i={0} label="Total revenue" value={data?.summary.sales ?? 0} sub={data?.summary.refunds ? `after ${ugx(data.summary.refunds)} refunded` : undefined} />
      <Stat i={1} label="Total orders" value={data?.summary.orders ?? 0} money={false} sub="paid and credit" />
      <Stat i={2} label="Avg order value" value={data?.summary.average ?? 0} />
      <Stat i={3} label="Cancelled & walk-outs" value={(data?.summary.voids ?? 0) + (data?.summary.walkouts ?? 0)} money={false} sub={data?.summary.walkoutValue ? `UGX ${ugx(data.summary.walkoutValue)} walked out` : 'reasons on each sale'} />
    </div>

    <section className="glass rounded-[18px] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input aria-label="Search sales" className={`${selCls} w-full pl-9`} placeholder="Receipt, table, waiter or customer" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select aria-label="Dates" className={selCls} value={preset} onChange={(e) => { setPreset(e.target.value as Preset); setDayId(''); }}>{PRESETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        {preset === 'custom' && (<>
          <input type="date" aria-label="Start date" className={selCls} value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          <span className="text-sm text-stone-500">to</span>
          <input type="date" aria-label="End date" className={selCls} value={to} min={from} max={today()} onChange={(e) => setTo(e.target.value)} />
        </>)}
        {(data?.days.length ?? 0) > 1 && (
          <select aria-label="Business day" className={selCls} value={dayId} onChange={(e) => setDayId(e.target.value)}>
            <option value="">All business days</option>{data!.days.map((d) => <option key={d.id} value={d.id}>{nice(d.day)} · {d.status === 'open' ? 'open now' : `ended ${time(d.closed_at)}`}</option>)}
          </select>
        )}
        <select aria-label="Payment method" className={selCls} value={method} onChange={(e) => setMethod(e.target.value)}><option value="">All methods</option>{Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label="Waiter" className={selCls} value={waiter} onChange={(e) => setWaiter(e.target.value)}><option value="">All waiters</option>{data?.waiters.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
        <select aria-label="Status" className={selCls} value={status} onChange={(e) => setStatus(e.target.value)}>{[['all', 'All sales'], ['paid', 'Paid'], ['credit', 'Credit'], ['void', 'Cancelled'], ['walkout', 'Walk-outs']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        {filtered && <Btn variant="ghost" onClick={clear}><X />Clear filters</Btn>}
      </div>
    </section>

    <section className="glass overflow-x-auto rounded-[20px] px-3 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-3 px-2.5 pb-1 pt-2">
        <h3 className="m-0 text-base font-semibold">Sales transactions <span className="text-sm font-normal text-stone-500">· {rows.length}</span></h3>
        <span className="text-[13px] text-stone-500">Tick sales to change them together. Shift-click ticks a range. Tap a sale for its details.</span>
      </div>
      <table className="w-full min-w-[820px] border-collapse text-sm">
        <thead><tr className="text-left">
          <th style={th}><input type="checkbox" aria-label="Select all" className="h-4 w-4 accent-orange-600" checked={!!rows.length && chosen.length === rows.length} onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></th>
          {['Receipt', 'Date & time', 'Table', 'Waiter', 'Items', 'Payment', 'Amount (UGX)', ''].map((h) => <th key={h} style={{ ...th, textAlign: h === 'Amount (UGX)' || h === 'Items' ? 'right' : 'left' }}>{h}</th>)}
        </tr></thead>
        <tbody className="stagger">
          {data === null && <tr><td colSpan={9}><div className="skeleton" style={{ height: 120, margin: 8 }} /></td></tr>}
          {rows.map((s, i) => (
            <tr key={s.id} className={`row-hover cursor-pointer border-t border-stone-900/5 ${picked.has(s.id) ? 'bg-orange-50/70' : ''}`} onClick={() => setOpen(s.id)} style={{ ['--i' as string]: Math.min(i, 12) }}>
              <td className="px-2.5 py-3" onClick={(e) => { e.stopPropagation(); toggle(i, e.shiftKey); }}><input type="checkbox" aria-label={`Select ${s.receipt_no}`} className="h-4 w-4 accent-orange-600" checked={picked.has(s.id)} readOnly /></td>
              <td className="px-2.5 py-3 font-bold">{s.receipt_no}</td>
              <td className="num px-2.5">{span[0] === span[1] ? time(s.closed_at) : `${nice(s.day)} ${time(s.closed_at)}`}</td>
              <td className="px-2.5">{s.table_label ?? '—'}</td>
              <td className="px-2.5">{s.waiter.split(' ')[0]}</td>
              <td className="num px-2.5 text-right">{s.items}</td>
              <td className="px-2.5">{s.status === 'void' || s.status === 'walkout' ? '—' : methodsText(s.methods)}</td>
              <td className="num px-2.5 text-right font-bold" style={{ textDecoration: s.status === 'void' ? 'line-through' : 'none' }}>{ugx(s.status === 'walkout' ? Number(s.walkout_value ?? 0) : s.total - s.refunded)}</td>
              <td className="px-2.5">{s.status === 'void' ? <Pill tone="red">Cancelled</Pill> : s.status === 'walkout' ? <Pill tone="red">Walk-out</Pill> : s.status === 'credit' ? <Pill tone="amber">Credit</Pill> : s.refunded ? <Pill tone="orange">Refund</Pill> : null}</td>
            </tr>
          ))}
          {data?.sales.length === 0 && <tr><td colSpan={9} className="p-5 text-stone-500">No sales for these filters. {filtered && <button className="font-semibold text-orange-700" onClick={clear}>Clear filters</button>}</td></tr>}
        </tbody>
      </table>
    </section>

    {chosen.length > 0 && (
      <div className="sticky bottom-3 z-30 mx-auto flex w-fit max-w-full flex-wrap items-center gap-2 rounded-2xl bg-stone-900 px-3 py-2 text-white shadow-2xl animate-rise" role="region" aria-label="Selected sales">
        <span className="px-1 text-sm"><strong>{chosen.length}</strong> selected · UGX {ugx(chosen.reduce((a, s) => a + s.total - s.refunded, 0))}</span>
        {can(me, 'approve') && <Btn size="sm" className="border-white/20 bg-white/10 text-white hover:bg-white/20" onClick={() => setBulk('method')}><Wallet />Change payment</Btn>}
        {can(me, 'approve') && <Btn size="sm" className="border-white/20 bg-white/10 text-white hover:bg-white/20" onClick={() => setBulk('waiter')}><UserRound />Change waiter</Btn>}
        <Btn size="sm" variant="primary" onClick={() => void excel(chosen, true)}><FileSpreadsheet />Excel</Btn>
        <button aria-label="Clear selection" title="Clear selection (Esc)" onClick={() => setPicked(new Set())} className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
      </div>
    )}
    {bulk && data && <BulkDialog kind={bulk} sales={chosen} waiters={data.waiters} onClose={() => setBulk(null)} onDone={() => { setBulk(null); setPicked(new Set()); void load(); }} />}
    {open && <SaleDetail id={open} waiters={data?.waiters ?? []} onClose={() => setOpen(null)} onChanged={() => void load()} />}
  </>);
}

const STATUS: Record<string, string> = { paid: 'Paid', credit: 'Credit', void: 'Cancelled', walkout: 'Walk-out' };

function BulkDialog({ kind, sales, waiters, onClose, onDone }: { kind: 'method' | 'waiter'; sales: SaleRow[]; waiters: { id: string; name: string }[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [method, setMethod] = useState('cash');
  const [waiter, setWaiter] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const r = await api<{ changed: number; skipped: { receipt: string; why: string }[] }>('/sales/bulk', { body: { orderIds: sales.map((s) => s.id), ...(kind === 'method' ? { method } : { waiterId: waiter }), reason: reason || undefined } });
      toast(`${r.changed} sale${r.changed === 1 ? '' : 's'} changed${r.skipped.length ? ` · ${r.skipped.length} skipped (${r.skipped[0]!.receipt}: ${r.skipped[0]!.why})` : ''}`, r.skipped.length ? 'warn' : undefined);
      onDone();
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title={kind === 'method' ? 'Change payment method' : 'Change waiter'} tone="orange" icon={kind === 'method' ? <Wallet /> : <UserRound />}
      sub={`${sales.length} sale${sales.length === 1 ? '' : 's'} · UGX ${ugx(sales.reduce((a, s) => a + s.total, 0))}`} onClose={onClose}>
      {(close) => (<div className="space-y-4">
        {kind === 'method' ? (<>
          <Field label="They were actually paid with"><Seg label="New payment method" value={method} onChange={setMethod} items={['cash', 'mtn', 'airtel', 'card', 'bank'].map((m) => [m, METHOD[m]!])} /></Field>
          <Notice tone="blue">Sales paid more than one way, and credit sales, are skipped. Fix those one at a time with Correct sale.</Notice>
        </>) : (
          <Field label="Who served these tables"><Chips label="New waiter" value={waiter || null} onChange={setWaiter} items={waiters.map((w) => [w.id, w.name])} /></Field>
        )}
        <Field label={<>Reason <span className="font-normal text-gray-500">(optional)</span></>} htmlFor="bk-r"><Input id="bk-r" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={kind === 'method' ? 'e.g. Recorded as cash, was MoMo' : 'e.g. Sarah covered for Sam'} /></Field>
        <Footer hint={kind === 'waiter' && !waiter ? 'Pick the waiter' : undefined}>
          <Btn onClick={close}>Cancel</Btn>
          <Btn variant="primary" disabled={busy || (kind === 'waiter' && !waiter)} onClick={() => void go()}>{busy ? 'Saving…' : `Change ${sales.length} sale${sales.length === 1 ? '' : 's'}`}</Btn>
        </Footer>
      </div>)}
    </Modal>
  );
}

interface Detail extends ServerOrder {
  id: string; status: string; refunded: number; customer_name: string | null; void_reason: string | null;
  lines: (ServerOrder['lines'][number] & { id: string; note: string | null; product_id: string | null })[];
  waiter_id: string; repayments?: unknown[];
  refunds: { id: string; amount: number; method: string; reason: string; lines: { lineId: string; name: string; quantity: number }[]; created_at: string; by: string }[];
}

function SaleDetail({ id, waiters, onClose, onChanged }: { id: string; waiters: { id: string; name: string }[]; onClose: () => void; onChanged: () => void }) {
  const { me } = useMe();
  const toast = useToast();
  const [o, setO] = useState<Detail | null>(null);
  const [mode, setMode] = useState<'view' | 'refund' | 'reopen' | 'correct' | 'void'>('view');
  const [printing, setPrinting] = useState<ReceiptData | null>(null);
  const [settings, setSettings] = useState<{ receipt?: { header?: string; footer?: string; showWaiter?: boolean; paperWidth?: string } }>({});
  const load = useCallback(() => api<Detail>(`/orders/${id}`).then(setO), [id]);
  useEffect(() => { void load(); api<typeof settings>('/settings').then(setSettings).catch(() => {}); }, [load]);

  const refundedQty = (lineId: string) => (o?.refunds ?? []).reduce((a, r) => a + r.lines.filter((l) => l.lineId === lineId).reduce((b, l) => b + l.quantity, 0), 0);
  const live = (o?.lines ?? []).filter((l) => !l.voided_at);
  const editable = !!o && (o.status === 'paid' || o.status === 'credit') && can(me, 'approve') && Number(o.refunded) === 0 && !(o.repayments?.length);
  const branch = me?.branches[0];
  const receipt = o && me ? receiptFromServer(o, { name: me.business.name, tin: me.business.tin, vat_registered: me.business.vat_registered, address: branch?.address, phone: branch?.phone }, settings.receipt) : null;

  return (
    <Modal title={o ? ({ refund: `Refund ${o.receipt_no}`, reopen: `Reopen ${o.receipt_no}`, correct: `Correct sale ${o.receipt_no}`, void: `Void sale ${o.receipt_no}`, view: `Sale ${o.receipt_no}` })[mode] : 'Sale'} tone={mode === 'view' ? 'ink' : mode === 'void' || mode === 'refund' ? 'red' : 'orange'}
      sub={o ? `${o.table_label ?? 'No table'} · ${o.waiter} · ${o.closed_at ? `${new Date(o.closed_at).toLocaleDateString('en-GB')} ${time(o.closed_at)}` : 'open'}` : undefined} onClose={onClose} width={mode === 'view' ? 720 : mode === 'correct' ? 760 : 520}>
      {(close) => !o ? <div className="skeleton" style={{ height: 200 }} /> : (<>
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
            </div>
            {receipt && o.status !== 'void' && <div className="md-only" style={{ flex: 'none', alignSelf: 'flex-start', boxShadow: '0 10px 30px -12px rgba(22,20,31,.3)', borderRadius: 4, transform: 'scale(.9)', transformOrigin: 'top right' }}><ReceiptPaper r={receipt} /></div>}
          </div>
        )}
        {mode === 'view' && (
          <Footer>
            {editable && <Btn className="border-red-200 text-red-700 hover:bg-red-50" onClick={() => setMode('void')}><Ban />Void sale</Btn>}
            {editable && <Btn className="border-orange-300 text-orange-800 hover:bg-orange-50" onClick={() => setMode('correct')}><PencilLine />Correct sale</Btn>}
            {o.status !== 'void' && can(me, 'approve') && Number(o.refunded) === 0 && <Btn onClick={() => setMode('reopen')}><RotateCcw />Reopen bill</Btn>}
            {o.status !== 'void' && can(me, 'approve') && Number(o.refunded) < Number(o.total) && <Btn className="border-red-200 text-red-700 hover:bg-red-50" onClick={() => setMode('refund')}><Undo2 />Refund</Btn>}
            <Btn onClick={close}>Close</Btn>
            {receipt && o.status !== 'void' && <Btn variant="primary" onClick={() => setPrinting(receipt)}><Printer />Reprint receipt</Btn>}
          </Footer>
        )}
        {mode === 'refund' && <RefundForm o={o} live={live} refundedQty={refundedQty} onCancel={() => setMode('view')} onDone={(amount) => { toast(`Refunded ${formatMoney(amount)}`); setMode('view'); void load(); onChanged(); }} />}
        {mode === 'correct' && <CorrectForm o={o} waiters={waiters} onCancel={() => setMode('view')} onDone={(total) => { toast(`Sale corrected · new total ${formatMoney(total)}`); setMode('view'); void load(); onChanged(); }} />}
        {mode === 'void' && <VoidForm o={o} onCancel={() => setMode('view')} onDone={() => { toast('Sale voided. Stock is back.', 'warn'); onChanged(); close(); }} />}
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
      <p className="lbl">Give the money back as</p>
      <Seg label="Refund method" value={method} onChange={setMethod} items={['cash', 'mtn', 'airtel', 'card', 'bank'].map((m) => [m, METHOD[m]!])} />
      <label className="lbl" htmlFor="rf-r">Why?</label>
      <input id="rf-r" className="field" placeholder="e.g. Warm beer, sent back" value={reason} onChange={(e) => setReason(e.target.value)} required />
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 12, fontSize: 14, fontWeight: 600 }}><input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} style={{ width: 18, height: 18, accentColor: '#ea580c' }} />Put the items back in stock</label>
      {err && <div className="err">{err}</div>}
      <p style={{ margin: '10px 0 0', fontSize: 13, color: '#6b6878' }}>A cash refund comes out of today's drawer, so End of Day expects less cash.</p>
      <Footer hint={!chosen.length ? 'Tap + on the items coming back' : !reason.trim() ? 'Say why' : undefined}>
        <Btn onClick={onCancel}>Back</Btn>
        <Btn type="submit" variant="danger" disabled={!chosen.length || !reason.trim() || busy}>{busy ? 'Refunding…' : `Refund ${formatMoney(Math.max(0, chosen.length ? estimate : 0))}`}</Btn>
      </Footer>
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
      <Footer hint={!reason.trim() ? 'Say why' : undefined}>
        <Btn onClick={onCancel}>Back</Btn>
        <Btn type="submit" variant="primary" disabled={busy || !reason.trim()}>{busy ? 'Reopening…' : 'Reopen bill'}</Btn>
      </Footer>
    </form>
  );
}

interface MenuProduct { id: string; name: string; price: number; category_id: string }
type CLine = { key: string; lineId?: string; productId?: string | null; name: string; unitPrice: number; quantity: number; removed?: boolean };

/** Fix a sale after it was paid: items, prices, waiter, table, discount and how it was paid. */
function CorrectForm({ o, waiters, onCancel, onDone }: { o: Detail; waiters: { id: string; name: string }[]; onCancel: () => void; onDone: (total: number) => void }) {
  const live = o.lines.filter((l) => !l.voided_at);
  const [lines, setLines] = useState<CLine[]>(live.map((l) => ({ key: l.id, lineId: l.id, productId: l.product_id, name: l.name, unitPrice: Number(l.unit_price), quantity: l.quantity })));
  const [products, setProducts] = useState<MenuProduct[]>([]);
  const [find, setFind] = useState('');
  const [custom, setCustom] = useState({ name: '', price: '' });
  const [waiterId, setWaiterId] = useState(o.waiter_id);
  const [table, setTable] = useState(o.table_label ?? '');
  const [discount, setDiscount] = useState(String(Number(o.discount) || ''));
  const pays0 = o.payments.map((p) => ({ method: p.method, amount: Number(p.amount) }));
  const [mode, setMode] = useState<string>(new Set(pays0.map((p) => p.method)).size > 1 ? 'split' : pays0[0]?.method ?? 'cash');
  const [split, setSplit] = useState<Record<string, string>>(Object.fromEntries(pays0.map((p) => [p.method, String(p.amount)])));
  const [customer, setCustomer] = useState(o.customer_name ?? '');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ products: MenuProduct[] }>('/menu').then((m) => setProducts(m.products)).catch(() => {}); }, []);

  const kept = lines.filter((l) => !l.removed);
  const subtotal = kept.reduce((a, l) => a + l.unitPrice * l.quantity, 0);
  const disc = Math.min(Number(discount || 0), subtotal);
  const total = subtotal - disc;
  const splitTotal = Object.values(split).reduce((a, v) => a + Number(v || 0), 0);
  const upd = (key: string, p: Partial<CLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));
  const hits = find.trim() ? products.filter((p) => p.name.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 6) : [];
  const blocker = !kept.length ? 'A sale needs at least one item' : reason.trim().length < 3 ? 'Say why you are correcting it'
    : mode === 'split' && splitTotal !== total ? `The split adds up to ${ugx(splitTotal)}, the total is ${ugx(total)}`
    : mode === 'credit' && !customer.trim() ? "Type the customer's name" : '';
  const save = async () => {
    if (blocker) return;
    setBusy(true); setErr(null);
    try {
      const payments = mode === 'split' ? Object.entries(split).filter(([, v]) => Number(v) > 0).map(([m, v]) => ({ method: m, amount: Number(v) })) : [{ method: mode, amount: total }];
      const r = await api<{ total: number }>(`/orders/${o.id}/correct`, { body: {
        reason: reason.trim(), waiterId, tableLabel: table.trim() || null, discountAmount: disc, customerName: customer.trim() || undefined, payments,
        lines: kept.map((l) => (l.lineId ? { lineId: l.lineId, unitPrice: l.unitPrice, quantity: l.quantity } : l.productId ? { productId: l.productId, unitPrice: l.unitPrice, quantity: l.quantity } : { name: l.name, unitPrice: l.unitPrice, quantity: l.quantity })),
      } });
      onDone(r.total);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (<div className="space-y-4">
    <Notice tone="amber">Use this when the sale was rung up wrong. Stock moves to match, the day's totals change, and the old version is kept in the activity log.</Notice>
    <Field label="Items">
      <ul className="divide-y divide-stone-100 rounded-lg border border-gray-200 px-3">
        {lines.map((l) => (
          <li key={l.key} className={`flex items-center gap-2 py-2 ${l.removed ? 'opacity-50' : ''}`}>
            <span className={`min-w-0 flex-1 truncate text-sm ${l.removed ? 'line-through' : 'text-stone-800'}`}>{l.name}{!l.lineId && <span className="ml-1.5 rounded bg-green-50 px-1 text-[10px] font-medium text-green-700">New</span>}</span>
            {l.removed ? <Btn size="sm" onClick={() => upd(l.key, { removed: false })}>Put back</Btn> : (<>
              <MoneyInput aria-label={`Price of ${l.name}`} className="h-8 w-24 text-right text-sm" value={String(l.unitPrice)} onChange={(v) => upd(l.key, { unitPrice: Number(v || 0) })} />
              <Stepper n={l.quantity} max={999} label={l.name} onChange={(n) => (n < 1 ? upd(l.key, { removed: true }) : upd(l.key, { quantity: n }))} />
              <span className="w-20 text-right text-sm font-semibold tabular-nums">{ugx(l.unitPrice * l.quantity)}</span>
              <button type="button" aria-label={`Remove ${l.name}`} onClick={() => (l.lineId ? upd(l.key, { removed: true }) : setLines((ls) => ls.filter((x) => x.key !== l.key)))} className="rounded p-1 text-stone-300 hover:text-red-600"><X className="h-4 w-4" /></button>
            </>)}
          </li>
        ))}
      </ul>
    </Field>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Add an item from the menu">
        <div className="relative">
          <Input placeholder="Search the menu" value={find} onChange={(e) => setFind(e.target.value)} />
          {hits.length > 0 && (
            <div className="absolute inset-x-0 top-11 z-10 overflow-hidden rounded-xl bg-white shadow-xl ring-1 ring-black/10">
              {hits.map((p) => <button key={p.id} type="button" className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-orange-50" onClick={() => { setLines((ls) => [...ls, { key: uuidv7(), productId: p.id, name: p.name, unitPrice: Number(p.price), quantity: 1 }]); setFind(''); }}><span>{p.name}</span><span className="tabular-nums text-stone-500">{ugx(Number(p.price))}</span></button>)}
            </div>
          )}
        </div>
      </Field>
      <Field label="Or a custom line">
        <div className="flex gap-1.5">
          <Input placeholder="e.g. Corkage" value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} />
          <MoneyInput aria-label="Custom price" className="w-28" placeholder="Price" value={custom.price} onChange={(v) => setCustom({ ...custom, price: v })} />
          <Btn disabled={!custom.name.trim() || !Number(custom.price)} onClick={() => { setLines((ls) => [...ls, { key: uuidv7(), name: custom.name.trim(), unitPrice: Number(custom.price), quantity: 1 }]); setCustom({ name: '', price: '' }); }}><Plus />Add</Btn>
        </div>
      </Field>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Table" htmlFor="cs-t"><Input id="cs-t" value={table} onChange={(e) => setTable(e.target.value)} placeholder="e.g. 5 Brown" /></Field>
      <Field label="Discount (UGX)" htmlFor="cs-d"><MoneyInput id="cs-d" value={discount} onChange={setDiscount} placeholder="0" /></Field>
    </div>
    <Field label="Waiter"><Chips label="Waiter" value={waiterId} onChange={setWaiterId} items={waiters.map((w) => [w.id, w.name])} /></Field>
    <Field label="Paid with">
      <Seg label="Paid with" value={mode} onChange={setMode} items={[...['cash', 'mtn', 'airtel', 'card', 'bank', 'credit'].map((m) => [m, METHOD[m]!] as [string, string]), ['split', 'Split']]} />
    </Field>
    {mode === 'split' && (
      <div className="space-y-2 rounded-lg bg-gray-50 p-3">
        {['cash', 'mtn', 'airtel', 'card', 'bank', 'credit'].map((m) => (
          <div key={m} className="flex items-center gap-2"><span className="w-28 text-sm text-gray-700">{METHOD[m]}</span><MoneyInput aria-label={`${METHOD[m]} amount`} value={split[m] ?? ''} onChange={(v) => setSplit({ ...split, [m]: v })} placeholder="0" /></div>
        ))}
        <p className={`text-right text-sm font-semibold ${splitTotal === total ? 'text-green-700' : 'text-red-600'}`}>Entered {ugx(splitTotal)} of {ugx(total)}</p>
      </div>
    )}
    {(mode === 'credit' || (mode === 'split' && Number(split.credit || 0) > 0)) && <Field label="Customer name" htmlFor="cs-c"><Input id="cs-c" value={customer} onChange={(e) => setCustomer(e.target.value)} /></Field>}
    <Field label="Why are you correcting it?" htmlFor="cs-r"><Input id="cs-r" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Rang up 3 beers, they had 2" /></Field>
    <div className="flex items-center justify-between rounded-xl border border-orange-200 bg-orange-50 px-4 py-3">
      <span className="text-sm text-gray-600">Was {formatMoney(Number(o.total))} → corrected total</span>
      <span className="text-2xl font-bold tabular-nums text-orange-600">{formatMoney(total)}</span>
    </div>
    {err && <Notice tone="red">{err}</Notice>}
    <Footer hint={blocker}>
      <Btn onClick={onCancel} disabled={busy}>Back</Btn>
      <Btn variant="primary" disabled={!!blocker || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save correction'}</Btn>
    </Footer>
  </div>);
}

function VoidForm({ o, onCancel, onDone }: { o: Detail; onCancel: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr(null);
    try { await api(`/orders/${o.id}/void`, { body: { reason: reason.trim() } }); onDone(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (<div className="space-y-4">
    <Notice tone="red">The whole sale ({formatMoney(Number(o.total))}) is cancelled: its payments come off the day's totals and the items go back into stock. Use this for a sale that should never have been rung up.</Notice>
    <Field label="Why?" htmlFor="vd-r"><Input id="vd-r" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Rung on the wrong till, test sale" /></Field>
    {err && <Notice tone="red">{err}</Notice>}
    <Footer hint={reason.trim().length < 3 ? 'Say why (at least 3 letters)' : undefined}>
      <Btn onClick={onCancel} disabled={busy}>Back</Btn>
      <Btn variant="danger" disabled={busy || reason.trim().length < 3} onClick={() => void go()}><Ban />{busy ? 'Voiding…' : 'Void sale'}</Btn>
    </Footer>
  </div>);
}
