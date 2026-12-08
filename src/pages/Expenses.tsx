/**
 * Expenses, like our earlier POS: record what the business spends, line by line.
 * A line picked from the menu adds stock (a delivery). Paid now, partly, or later;
 * from the till (counts in that day's cash-up) or from other funds.
 */
import { useCallback, useEffect, useState } from 'react';
import { Ban, FileSpreadsheet, FileText, Plus, Receipt, Search, Wallet, X } from 'lucide-react';
import { api } from '../lib/api';
import { useMe } from '../lib/me';
import { daysAgo, monthStart, nice, time, today } from '../lib/dates';
import { downloadPdf, downloadXlsx } from '../lib/exporters';
import { PageHero } from '../components/AppShell';
import { Modal, Pill, Stat, useToast } from '../components/ui';
import { Btn, DueBox, Field, Footer, Input, MoneyInput, Notice, Seg } from '../components/form';

interface Line { description: string; quantity: number; unitCost: number; productId?: string | null }
interface Expense { id: string; spent_on: string; category: string; payee: string | null; note: string | null; total: number; paid: number; balance: number; status: 'paid' | 'partial' | 'unpaid' | 'void'; from_till: boolean; created_by_name: string; created_at: string; void_reason: string | null; lines: Line[] | null }
interface Data { from: string; to: string; categories: string[]; payees: string[]; summary: { total: number; count: number; today: number; unpaid: number; pending: number; byCategory: [string, number][] }; expenses: Expense[] }
const ugx = (n: number) => Math.round(n).toLocaleString('en-US');
const METHOD: Record<string, string> = { cash: 'Cash', mtn: 'MTN MoMo', airtel: 'Airtel Money', card: 'Card', bank: 'Bank' };
const STATUS: Record<string, [string, 'green' | 'amber' | 'red' | 'gray']> = { paid: ['Paid', 'green'], partial: ['Partial', 'amber'], unpaid: ['Not paid', 'red'], void: ['Cancelled', 'gray'] };
const sel = 'h-10 rounded-xl border border-gray-300 bg-white px-3 text-sm font-medium';

export function Expenses() {
  const { me } = useMe();
  const toast = useToast();
  const [range, setRange] = useState<'today' | '7' | 'month' | 'custom'>('month');
  const [from, setFrom] = useState(monthStart()); const [to, setTo] = useState(today());
  const [status, setStatus] = useState('all'); const [category, setCategory] = useState(''); const [payee, setPayee] = useState(''); const [q, setQ] = useState('');
  const [data, setData] = useState<Data | null>(null);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const span: [string, string] = range === 'custom' ? [from, to] : ({ today: [today(), today()], '7': [daysAgo(6), today()], month: [monthStart(), today()] } as Record<string, [string, string]>)[range]!;
  const load = useCallback(() => {
    const p = new URLSearchParams({ from: span[0], to: span[1], status });
    if (category) p.set('category', category); if (payee) p.set('payee', payee); if (q.trim()) p.set('q', q.trim());
    return api<Data>(`/expenses?${p}`).then(setData).catch((e) => toast((e as Error).message, 'err'));
  }, [span[0], span[1], status, category, payee, q, toast]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);
  if (!me) return null;
  const rows = data?.expenses ?? [];
  const what = (e: Expense) => (e.lines ?? []).map((l) => (l.quantity !== 1 ? `${l.quantity} × ${l.description}` : l.description)).join(', ');
  const HEAD = ['Date', 'Supplier / payee', 'Category', 'What', 'Total', 'Paid', 'Balance', 'Status', 'Paid from'];
  const asRows = () => rows.map((e) => [e.spent_on.slice(0, 10), e.payee, e.category, what(e), e.total, e.paid, e.balance, STATUS[e.status]![0], e.paid ? (e.from_till ? 'Till' : 'Other funds') : '']);
  const filtered = !!(status !== 'all' || category || payee || q);

  return (<>
    <PageHero title="Expenses" sub={`What the business spends · ${span[0] === span[1] ? nice(span[0]) : `${nice(span[0])} – ${nice(span[1])}`}`}>
      <Btn className="border-white/20 bg-white/10 text-white hover:bg-white/20" disabled={!rows.length} onClick={() => void downloadPdf(`Expenses_${span[0]}_${span[1]}.pdf`, {
        business: me.business.name, title: 'Expenses', subtitle: `${span[0]} to ${span[1]}`,
        figures: [['Total expenses', `UGX ${ugx(data!.summary.total)}`], ['Expenses', String(data!.summary.count)], ['Unpaid balance', `UGX ${ugx(data!.summary.unpaid)}`]],
        sections: [{ head: HEAD, rows: asRows(), numeric: [4, 5, 6] }, { heading: 'By category', head: ['Category', 'Total'], rows: data!.summary.byCategory, numeric: [1] }],
      })}><FileText />PDF</Btn>
      <Btn className="border-white/20 bg-white/10 text-white hover:bg-white/20" disabled={!rows.length} onClick={() => void downloadXlsx(`Expenses_${span[0]}_${span[1]}.xlsx`, [{ name: 'Expenses', head: HEAD, rows: asRows() }, { name: 'By category', head: ['Category', 'Total'], rows: data!.summary.byCategory }])}><FileSpreadsheet />Excel</Btn>
      <Btn variant="primary" onClick={() => setAdding(true)}><Plus />Record expense</Btn>
    </PageHero>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat i={0} label="Today's expenses" value={data?.summary.today ?? 0} />
      <Stat i={1} label="Total expenses" value={data?.summary.total ?? 0} sub={`${data?.summary.count ?? 0} in this period`} />
      <Stat i={2} label="Unpaid balance" value={data?.summary.unpaid ?? 0} sub={`${data?.summary.pending ?? 0} pending`} />
      <section className="glass rise rounded-[20px] p-4" style={{ ['--i' as string]: 3 }}><p className="m-0 text-[13px] font-semibold text-stone-500">Biggest categories</p>
        {data?.summary.byCategory.length ? data.summary.byCategory.slice(0, 3).map(([c, v]) => <p key={c} className="m-0 mt-1 flex justify-between text-sm"><span>{c}</span><span className="font-semibold tabular-nums">{ugx(v)}</span></p>) : <p className="m-0 mt-1 text-sm text-stone-500">Nothing yet</p>}</section>
    </div>
    <section className="glass rounded-[18px] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1 sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" /><Input aria-label="Search expenses" className="pl-9" placeholder="Supplier, item, note" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <select aria-label="Dates" className={sel} value={range} onChange={(e) => setRange(e.target.value as typeof range)}><option value="today">Today</option><option value="7">Last 7 days</option><option value="month">This month</option><option value="custom">Pick dates…</option></select>
        {range === 'custom' && <><input type="date" aria-label="From" className={sel} value={from} max={to} onChange={(e) => setFrom(e.target.value)} /><input type="date" aria-label="To" className={sel} value={to} min={from} onChange={(e) => setTo(e.target.value)} /></>}
        <select aria-label="Status" className={sel} value={status} onChange={(e) => setStatus(e.target.value)}><option value="all">All status</option><option value="paid">Paid</option><option value="partial">Partial</option><option value="unpaid">Not paid</option><option value="void">Cancelled</option></select>
        <select aria-label="Category" className={sel} value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{data?.categories.map((c) => <option key={c}>{c}</option>)}</select>
        <select aria-label="Supplier" className={sel} value={payee} onChange={(e) => setPayee(e.target.value)}><option value="">All suppliers</option>{data?.payees.map((c) => <option key={c}>{c}</option>)}</select>
        {filtered && <Btn variant="ghost" onClick={() => { setStatus('all'); setCategory(''); setPayee(''); setQ(''); }}><X />Clear</Btn>}
      </div>
    </section>
    <section className="glass overflow-x-auto rounded-[20px] px-3 py-2">
      <table className="w-full min-w-[820px] border-collapse text-sm">
        <thead><tr className="text-left text-xs uppercase tracking-wide text-stone-500">{['Date', 'Supplier / payee', 'What', 'Category', 'Total', 'Balance', 'Status', ''].map((h) => <th key={h} className={`px-2.5 py-2.5 font-semibold ${h === 'Total' || h === 'Balance' ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
        <tbody className="stagger">
          {!data && <tr><td colSpan={8}><div className="skeleton m-2 h-24" /></td></tr>}
          {rows.map((e, i) => (
            <tr key={e.id} className={`row-hover cursor-pointer border-t border-stone-900/5 ${e.status === 'void' ? 'opacity-60' : ''}`} style={{ ['--i' as string]: Math.min(i, 12) }} onClick={() => setOpen(e.id)}>
              <td className="px-2.5 py-3">{nice(e.spent_on.slice(0, 10))}</td>
              <td className="px-2.5 font-semibold">{e.payee ?? '—'}</td>
              <td className="max-w-[260px] truncate px-2.5 text-stone-600">{what(e)}</td>
              <td className="px-2.5">{e.category}</td>
              <td className="px-2.5 text-right font-semibold tabular-nums" style={{ textDecoration: e.status === 'void' ? 'line-through' : 'none' }}>{ugx(e.total)}</td>
              <td className="px-2.5 text-right tabular-nums">{e.balance ? ugx(e.balance) : '—'}</td>
              <td className="px-2.5"><Pill tone={STATUS[e.status]![1]}>{STATUS[e.status]![0]}</Pill>{e.paid > 0 && e.from_till && <span className="ml-1.5 text-xs text-stone-500">till</span>}</td>
              <td className="px-2.5 text-right" onClick={(ev) => ev.stopPropagation()}>{e.balance > 0 && <Btn size="sm" variant="pay" onClick={() => setOpen(e.id)}><Wallet />Pay</Btn>}</td>
            </tr>
          ))}
          {data && !rows.length && <tr><td colSpan={8} className="p-5 text-stone-500">{filtered ? 'No expenses match the current filters.' : 'No expenses recorded yet.'}</td></tr>}
        </tbody>
      </table>
    </section>
    {adding && <RecordExpense categories={data?.categories ?? []} payees={data?.payees ?? []} onClose={() => setAdding(false)} onDone={(t) => { setAdding(false); toast(`Expense of UGX ${ugx(t)} recorded`); void load(); }} />}
    {open && <ExpenseSheet id={open} onClose={() => setOpen(null)} onChanged={() => void load()} />}
  </>);
}

interface MenuItem { id: string; name: string; cost: number | null; unit: string; track_stock: boolean; active: boolean }

function RecordExpense({ categories, payees, onClose, onDone }: { categories: string[]; payees: string[]; onClose: () => void; onDone: (total: number) => void }) {
  const [date, setDate] = useState(today());
  const [category, setCategory] = useState('Stock purchase');
  const [payee, setPayee] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<(Line & { key: number })[]>([]);
  const [draft, setDraft] = useState({ description: '', productId: '' as string, quantity: '1', unitCost: '' });
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [paidNow, setPaidNow] = useState('');
  const [method, setMethod] = useState('cash'); const [fromTill, setFromTill] = useState(true); const [reference, setReference] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ products: MenuItem[] }>('/menu').then((m) => setMenu(m.products.filter((p) => p.active))).catch(() => {}); }, []);
  const hits = draft.description.trim() && !draft.productId ? menu.filter((p) => p.name.toLowerCase().includes(draft.description.trim().toLowerCase())).slice(0, 5) : [];
  const draftTotal = Number(draft.quantity || 0) * Number(draft.unitCost || 0);
  const queue = () => {
    if (!draft.description.trim() || !Number(draft.quantity) || draft.unitCost === '') return;
    setLines((l) => [...l, { key: Date.now(), description: draft.description.trim(), productId: draft.productId || null, quantity: Number(draft.quantity), unitCost: Number(draft.unitCost) }]);
    setDraft({ description: '', productId: '', quantity: '1', unitCost: '' });
  };
  const all = [...lines, ...(draft.description.trim() && draft.unitCost !== '' && Number(draft.quantity) ? [{ key: -1, description: draft.description.trim(), productId: draft.productId || null, quantity: Number(draft.quantity), unitCost: Number(draft.unitCost) }] : [])];
  const total = Math.round(all.reduce((a, l) => a + l.quantity * l.unitCost, 0));
  const paid = paidNow === '' ? total : Number(paidNow);
  const blocker = !all.length ? 'Add what was bought or paid for' : total <= 0 ? 'Enter the cost' : paid > total ? 'Paid now is more than the total' : paid > 0 && method !== 'cash' && !reference.trim() ? 'Type the transaction ID' : '';
  const save = async () => {
    if (blocker) return; setBusy(true); setErr(null);
    try {
      const r = await api<{ total: number }>('/expenses', { body: { spentOn: date, category, payee: payee.trim() || undefined, note: note.trim() || undefined,
        lines: all.map((l) => ({ description: l.description, productId: l.productId || undefined, quantity: l.quantity, unitCost: l.unitCost })), paidNow: paid, method, fromTill, reference: reference || undefined } });
      onDone(r.total);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Record expense" tone="orange" icon={<Receipt />} sub="Lines picked from the menu add stock as a delivery and update the item's cost." onClose={onClose} width={680}>
      {(close) => (<div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Date" htmlFor="ex-d"><Input id="ex-d" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Category" htmlFor="ex-c"><select id="ex-c" className={`${sel} w-full`} value={category} onChange={(e) => setCategory(e.target.value)}>{categories.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Supplier / payee" htmlFor="ex-p"><Input id="ex-p" list="ex-payees" value={payee} onChange={(e) => setPayee(e.target.value)} placeholder="e.g. Nile Breweries" /><datalist id="ex-payees">{payees.map((p) => <option key={p} value={p} />)}</datalist></Field>
        </div>
        <Field label="Item purchased" hint="Type a description, or pick a menu item to add it to stock.">
          <div className="grid gap-2 sm:grid-cols-[1fr_80px_130px_auto]">
            <div className="relative">
              <Input aria-label="Item purchased" placeholder="e.g. Electricity bill, or a menu item" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value, productId: '' })} onKeyDown={(e) => e.key === 'Enter' && queue()} />
              {draft.productId && <span className="absolute right-2 top-1/2 -translate-y-1/2"><Pill tone="blue">Updates stock</Pill></span>}
              {hits.length > 0 && (
                <div className="absolute inset-x-0 top-11 z-10 overflow-hidden rounded-xl bg-white shadow-xl ring-1 ring-black/10">
                  {hits.map((p) => <button key={p.id} type="button" className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-orange-50" onClick={() => setDraft({ ...draft, description: p.name, productId: p.track_stock ? p.id : '', unitCost: p.cost != null ? String(p.cost) : draft.unitCost })}><span>{p.name}</span><span className="text-stone-500">{p.track_stock ? `stock · cost ${p.cost != null ? ugx(p.cost) : '—'}` : 'not counted'}</span></button>)}
                </div>
              )}
            </div>
            <Input aria-label="Quantity" inputMode="decimal" placeholder="Qty" value={draft.quantity} onChange={(e) => setDraft({ ...draft, quantity: e.target.value.replace(/[^\d.]/g, '') })} />
            <MoneyInput aria-label="Cost per item" placeholder="Cost each" value={draft.unitCost} onChange={(v) => setDraft({ ...draft, unitCost: v })} />
            <Btn onClick={queue} disabled={!draft.description.trim() || draft.unitCost === ''}><Plus />Add line</Btn>
          </div>
          {draftTotal > 0 && <p className="m-0 text-xs text-stone-500">This line: UGX {ugx(draftTotal)}</p>}
        </Field>
        {lines.length > 0 && (
          <Field label={`Queued lines (${lines.length})`}>
            <ul className="m-0 divide-y divide-stone-100 rounded-lg border border-gray-200 p-0 px-3 text-sm">{lines.map((l) => (
              <li key={l.key} className="flex items-center justify-between gap-2 py-2"><span>{l.quantity} × {l.description}{l.productId && <span className="ml-1.5"><Pill tone="blue">Updates stock</Pill></span>}</span>
                <span className="flex items-center gap-2 tabular-nums">{ugx(l.quantity * l.unitCost)}<button type="button" aria-label={`Remove ${l.description}`} onClick={() => setLines((x) => x.filter((y) => y.key !== l.key))} className="text-stone-300 hover:text-red-600"><X className="h-4 w-4" /></button></span></li>
            ))}</ul>
          </Field>
        )}
        <DueBox label="Total cost" amount={`UGX ${ugx(total)}`} sub={paid < total ? `UGX ${ugx(total - paid)} left to pay later` : undefined} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount paid now (UGX)" htmlFor="ex-paid" hint="0 if on credit with the supplier."><MoneyInput id="ex-paid" value={paidNow === '' ? String(total || '') : paidNow} onChange={setPaidNow} placeholder="0" /></Field>
          {paid > 0 && <Field label="Paid with"><Seg label="Paid with" value={method} onChange={setMethod} items={Object.entries(METHOD)} /></Field>}
        </div>
        {paid > 0 && (<>
          {method !== 'cash' && <Field label="Transaction ID" htmlFor="ex-r"><Input id="ex-r" className="font-mono uppercase" value={reference} onChange={(e) => setReference(e.target.value.toUpperCase())} /></Field>}
          <Field label="Paid from" hint={fromTill ? (date === today() ? "Counted against today's cash drawer at end of day." : "Counted against that day's cash drawer.") : "Paid from money that didn't come from sales (owner's funds, a separate account). It won't affect the cash count."}>
            <Seg label="Paid from" value={fromTill ? 'till' : 'other'} onChange={(v) => setFromTill(v === 'till')} items={[['till', date === today() ? "Today's sales / till" : "That day's sales / till"], ['other', 'Other funds']]} />
          </Field>
        </>)}
        <Field label={<>Note <span className="font-normal text-gray-500">(optional)</span></>} htmlFor="ex-n"><Input id="ex-n" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Invoice number, what it was for" /></Field>
        {err && <Notice tone="red">{err}</Notice>}
        <Footer hint={blocker}><Btn onClick={close}>Cancel</Btn><Btn variant="primary" disabled={!!blocker || busy} onClick={() => void save()}>{busy ? 'Saving…' : `Record UGX ${ugx(total)}`}</Btn></Footer>
      </div>)}
    </Modal>
  );
}

function ExpenseSheet({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [e, setE] = useState<(Expense & { payments: { id: string; method: string; amount: number; from_till: boolean; reference: string | null; paid_at: string; by: string }[] }) | null>(null);
  const [mode, setMode] = useState<'view' | 'pay' | 'void'>('view');
  const [amount, setAmount] = useState(''); const [method, setMethod] = useState('cash'); const [fromTill, setFromTill] = useState(true); const [reference, setReference] = useState(''); const [why, setWhy] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api<NonNullable<typeof e>>(`/expenses/${id}`).then((x) => { setE(x); setAmount(String(x.balance)); }), [id]);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>, msg: string) => { setErr(null); try { await fn(); toast(msg); onChanged(); setMode('view'); await load(); } catch (x) { setErr((x as Error).message); } };
  return (
    <Modal title={e ? `${e.payee ?? e.category} · UGX ${ugx(e.total)}` : 'Expense'} tone={mode === 'void' ? 'red' : mode === 'pay' ? 'orange' : 'ink'} sub={e ? `${e.category} · ${nice(e.spent_on.slice(0, 10))} · recorded by ${e.created_by_name}` : undefined} onClose={onClose} width={560}>
      {(close) => !e ? <div className="skeleton h-40" /> : (<div className="space-y-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          {[['Total cost', e.total, 'border-gray-200 bg-gray-50 text-stone-900'], ['Paid', e.paid, 'border-green-200 bg-green-50 text-green-700'], ['Balance remaining', e.balance, 'border-orange-200 bg-orange-50 text-orange-600']].map(([l, v, c]) => (
            <div key={l as string} className={`rounded-xl border p-2.5 ${c}`}><p className="text-[11px] uppercase tracking-wide text-gray-500">{l}</p><p className="text-lg font-bold tabular-nums">{ugx(v as number)}</p></div>
          ))}
        </div>
        {e.status === 'void' && <Notice tone="red">Cancelled: {e.void_reason}</Notice>}
        {mode === 'view' && (<>
          <Field label="This purchase">
            <ul className="m-0 divide-y divide-stone-100 rounded-lg border border-gray-200 p-0 px-3 text-sm">{(e.lines ?? []).map((l, i) => (
              <li key={i} className="flex justify-between py-2"><span>{Number(l.quantity)} × {l.description}{l.productId && <span className="ml-1.5"><Pill tone="blue">Stock</Pill></span>}</span><span className="tabular-nums">{ugx(Number(l.quantity) * Number(l.unitCost))}</span></li>
            ))}</ul>
          </Field>
          {e.note && <p className="m-0 text-sm text-stone-600">Note: {e.note}</p>}
          <Field label="Payments">
            {!e.payments.length ? <p className="m-0 text-sm text-stone-500">Nothing paid yet.</p> : (
              <ul className="m-0 divide-y divide-stone-100 rounded-lg border border-gray-200 p-0 px-3 text-sm">{e.payments.map((p) => (
                <li key={p.id} className="flex justify-between gap-3 py-2"><span>{nice(p.paid_at.slice(0, 10))} {time(p.paid_at)} · {METHOD[p.method]} · {p.from_till ? 'from the till' : 'other funds'}{p.reference ? ` · ${p.reference}` : ''}<span className="block text-xs text-stone-500">by {p.by}</span></span><span className="font-semibold tabular-nums text-green-700">{ugx(p.amount)}</span></li>
              ))}</ul>
            )}
          </Field>
          <div className="-mx-6 -mb-6 mt-5 flex flex-wrap justify-between gap-2 rounded-b-3xl border-t border-stone-200/80 bg-white/60 px-6 pb-5 pt-3">
            {e.status !== 'void' ? <Btn className="border-red-200 text-red-700 hover:bg-red-50" onClick={() => setMode('void')}><Ban />Cancel expense</Btn> : <span />}
            <div className="flex gap-2"><Btn onClick={close}>Close</Btn>{e.balance > 0 && <Btn variant="pay" onClick={() => setMode('pay')}><Wallet />Record payment</Btn>}</div>
          </div>
        </>)}
        {mode === 'pay' && (<>
          <Field label="Amount paid now (UGX)" htmlFor="ep-a"><MoneyInput id="ep-a" className="h-12 text-lg" value={amount} onChange={setAmount} /></Field>
          <Field label="Paid with"><Seg label="Paid with" value={method} onChange={setMethod} items={Object.entries(METHOD)} /></Field>
          {method !== 'cash' && <Field label="Transaction ID" htmlFor="ep-r"><Input id="ep-r" className="font-mono uppercase" value={reference} onChange={(x) => setReference(x.target.value.toUpperCase())} /></Field>}
          <Field label="Paid from"><Seg label="Paid from" value={fromTill ? 'till' : 'other'} onChange={(v) => setFromTill(v === 'till')} items={[['till', "Today's sales / till"], ['other', 'Other funds']]} /></Field>
          {err && <Notice tone="red">{err}</Notice>}
          <Footer hint={!Number(amount) || Number(amount) > e.balance ? `Enter up to ${ugx(e.balance)}` : undefined}><Btn onClick={() => setMode('view')}>Back</Btn>
            <Btn variant="pay" disabled={!Number(amount) || Number(amount) > e.balance || (method !== 'cash' && !reference)} onClick={() => void run(() => api(`/expenses/${id}/pay`, { body: { amount: Number(amount), method, fromTill, reference: reference || undefined } }), 'Payment recorded')}>Pay UGX {ugx(Number(amount || 0))}</Btn></Footer>
        </>)}
        {mode === 'void' && (<>
          <Notice tone="red">The expense and its payments are cancelled. Money from the till goes back into the day's expected cash, and any stock it added comes back off.</Notice>
          <Field label="Why?" htmlFor="ev-w"><Input id="ev-w" autoFocus value={why} onChange={(x) => setWhy(x.target.value)} placeholder="e.g. Entered twice" /></Field>
          {err && <Notice tone="red">{err}</Notice>}
          <Footer hint={why.trim().length < 3 ? 'Say why' : undefined}><Btn onClick={() => setMode('view')}>Back</Btn><Btn variant="danger" disabled={why.trim().length < 3} onClick={() => void run(() => api(`/expenses/${id}/void`, { body: { reason: why.trim() } }), 'Expense cancelled')}>Cancel expense</Btn></Footer>
        </>)}
      </div>)}
    </Modal>
  );
}
