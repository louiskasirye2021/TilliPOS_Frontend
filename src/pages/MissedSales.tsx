/**
 * Add Missed Sales, like our earlier POS: key in sales that weren't put through on a busy night.
 * Each sale is filed into the chosen past day (its sales, reports and stock) and marked
 * "added later". What's typed but not saved is kept on this device per person.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarDays, Check, CheckCircle2, Footprints, GlassWater, Minus, Plus, Search, Smartphone, Banknote, X } from 'lucide-react';
import { api } from '../lib/api';
import { useMe } from '../lib/me';
import { daysAgo, nice, time, today } from '../lib/dates';
import { PageHero } from '../components/AppShell';
import { Modal, Pill, useToast } from '../components/ui';
import { Btn, DueBox, Field, Footer, Input, MoneyInput, Notice, Seg } from '../components/form';
import { Coaster, parseSearch } from './PosScreen';

interface Product { id: string; category_id: string; name: string; price: number; active: boolean }
interface Cat { id: string; name: string; active?: boolean }
interface DayInfo { day: { id: string; day: string; status: string; opened_by: string; opened_at: string; closed_at: string | null } | null; orders: { id: string; receipt_no: string; table_label: string | null; status: string; total: number; late: boolean; closed_at: string | null; waiter: string; items: string | null; methods: string[] }[] }
type Line = { key: string; productId?: string; name: string; price: number; quantity: number };
interface Draft { date: string; table: string; colour: string; waiterId: string; lines: Line[] }
const money = (n: number) => Math.round(n).toLocaleString('en-US');
const METHOD: Record<string, string> = { cash: 'Cash', mtn: 'MTN MoMo', airtel: 'Airtel Money', card: 'Card', bank: 'Bank', credit: 'Credit' };
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function MissedSales() {
  const { me } = useMe();
  const toast = useToast();
  const key = `tilli.missedDraft.${me?.user.id ?? ''}`;
  const saved = useMemo<Partial<Draft>>(() => { try { return JSON.parse(localStorage.getItem(key) ?? '{}'); } catch { return {}; } }, [key]);
  const [date, setDate] = useState(saved.date ?? daysAgo(1));
  const [table, setTable] = useState(saved.table ?? '');
  const [colour, setColour] = useState(saved.colour ?? '');
  const [waiterId, setWaiterId] = useState(saved.waiterId ?? '');
  const [lines, setLines] = useState<Line[]>(saved.lines ?? []);
  const [menu, setMenu] = useState<{ categories: Cat[]; products: Product[] } | null>(null);
  const [staff, setStaff] = useState<{ id: string; name: string; active: boolean }[]>([]);
  const [colours, setColours] = useState<string[]>([]);
  const [info, setInfo] = useState<DayInfo | null>(null);
  const [cat, setCat] = useState('');
  const [search, setSearch] = useState('');
  const [finish, setFinish] = useState<null | 'pay' | 'walkout'>(null);
  const [added, setAdded] = useState({ count: 0, total: 0 });
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify({ date, table, colour, waiterId, lines })); } catch { /* full */ } }, [key, date, table, colour, waiterId, lines]);
  useEffect(() => {
    api<{ categories: Cat[]; products: Product[] }>('/menu').then((m) => { setMenu(m); setCat(m.categories.find((c) => c.active !== false)?.id ?? ''); }).catch(() => {});
    api<{ staff: { id: string; name: string; active: boolean }[] }>('/staff').then((r) => setStaff(r.staff)).catch(() => {});
    api<{ tables: { colour: string | null }[] }>('/tables').then((r) => setColours([...new Set(r.tables.map((t) => t.colour).filter((c): c is string => !!c))])).catch(() => {});
  }, []);
  const loadDay = useCallback(() => api<DayInfo>(`/late-sales?date=${date}`).then(setInfo).catch(() => setInfo(null)), [date]);
  useEffect(() => { setInfo(null); void loadDay(); }, [loadDay]);
  if (!me) return null;

  const products = (menu?.products ?? []).filter((p) => p.active);
  const { qty, term } = parseSearch(search);
  const shown = term ? products.filter((p) => p.name.toLowerCase().includes(term.toLowerCase())) : products.filter((p) => p.category_id === cat);
  const add = (p: Product, n = 1) => setLines((ls) => { const x = ls.find((l) => l.productId === p.id); return x ? ls.map((l) => (l === x ? { ...l, quantity: l.quantity + n } : l)) : [...ls, { key: `${p.id}${Date.now()}`, productId: p.id, name: p.name, price: Number(p.price), quantity: n }]; });
  const total = lines.reduce((a, l) => a + l.price * l.quantity, 0);
  const isToday = date === today();
  const dayOpen = info?.day?.status === 'open';
  const label = [table.trim(), colour].filter(Boolean).join(' ');
  const blocker = isToday || dayOpen ? 'That day is still open. Use the Point of Sale.' : !lines.length ? 'Tap drinks to add them' : !waiterId ? 'Pick the waiter to continue' : '';
  const clear = () => { setLines([]); setTable(''); setColour(''); };
  const done = (t: number, what: string) => { setAdded((a) => ({ count: a.count + 1, total: a.total + t })); toast(`${what} added to ${nice(date)}`); clear(); setFinish(null); void loadDay(); };

  return (<>
    <PageHero title="Add Missed Sales" sub="Sales that weren't put through on the night. Each is filed into its day and marked “added later”." />
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-200px)] lg:flex-row">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[22px] bg-[#f6f2ed]/80 lg:overflow-y-auto lg:border lg:border-white/70">
        <div className="space-y-3 bg-[#1c1917] px-5 py-4 text-white [background-image:radial-gradient(90%_160%_at_0%_0%,rgba(242,100,25,0.2),transparent_55%)]">
          <div className="flex flex-wrap items-end gap-3">
            <div><p className="mb-1.5 text-xs font-medium text-white/50">Which day?</p>
              <div className="flex items-center gap-2">
                {[1, 2, 3].map((n) => <button key={n} type="button" onClick={() => setDate(daysAgo(n))} className={cx('h-10 rounded-full px-3.5 text-sm font-medium', date === daysAgo(n) ? 'bg-orange-500 text-white' : 'bg-white/[0.07] text-white/75 hover:bg-white/15')}>{n === 1 ? 'Yesterday' : nice(daysAgo(n)).split(' ')[0]}</button>)}
                <label className="flex h-10 items-center gap-2 rounded-xl bg-white/10 px-3 text-sm ring-1 ring-white/15"><CalendarDays className="h-4 w-4 text-orange-300" /><input type="date" aria-label="Day" className="bg-transparent text-white outline-none [color-scheme:dark]" value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
              </div></div>
            <div className="text-sm text-white/70">{!info ? 'Loading what’s recorded…' : info.day ? <>Adding to <strong className="text-white">{nice(date)}</strong> · begun by {info.day.opened_by} at {time(info.day.opened_at)}{info.day.status === 'open' ? ' · still open' : ''}</> : <>No day was begun on <strong className="text-white">{nice(date)}</strong>. Saving creates it, closed.</>}</div>
          </div>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            <div><p className="mb-1.5 text-xs font-medium text-white/50">Table</p>
              <input aria-label="Table number" value={table} onChange={(e) => setTable(e.target.value)} placeholder="No." className="h-12 w-24 rounded-xl bg-white/10 px-2 text-center text-2xl font-bold text-white ring-1 ring-white/15 placeholder:text-base placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-orange-400" /></div>
            {colours.length > 0 && <div><p className="mb-1.5 text-xs font-medium text-white/50">Colour{colour ? ` · ${colour}` : ''}</p>
              <div className="flex h-12 items-center gap-2" role="radiogroup" aria-label="Table colour">{colours.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={colour === c} aria-label={c} onClick={() => setColour(colour === c ? '' : c)} className={cx('relative flex h-10 w-10 items-center justify-center rounded-full transition', colour === c ? 'scale-105 ring-[3px] ring-orange-400 ring-offset-2 ring-offset-stone-900' : 'ring-1 ring-white/25')}>
                  <Coaster colour={c} className="h-10 w-10" />{colour === c && <Check className="absolute h-5 w-5 text-white mix-blend-difference" strokeWidth={3} />}</button>))}</div></div>}
            <div className="min-w-0 flex-1"><p className="mb-1.5 text-xs font-medium text-white/50">Waiter</p>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Waiter">{staff.filter((s) => s.active).map((w) => (
                <button key={w.id} type="button" role="radio" aria-checked={waiterId === w.id} aria-label={w.name} onClick={() => setWaiterId(w.id)} className={cx('h-10 rounded-full px-3.5 text-sm font-medium transition', waiterId === w.id ? 'bg-orange-500 text-white' : 'bg-white/[0.07] text-white/75 hover:bg-white/15')}>{w.name}</button>))}</div></div>
          </div>
        </div>
        {info?.day && info.orders.length > 0 && (
          <details className="border-b border-stone-200 bg-white px-5 py-2.5 text-sm">
            <summary className="cursor-pointer text-xs font-medium text-stone-500">Already recorded on {nice(date)}: {info.orders.length} bills · UGX {money(info.orders.filter((o) => o.status === 'paid' || o.status === 'credit').reduce((a, o) => a + o.total, 0))}</summary>
            <ul className="m-0 mt-2 divide-y divide-stone-100 p-0">{info.orders.map((o) => (
              <li key={o.id} className="flex justify-between gap-3 py-1.5"><span className="min-w-0 truncate"><strong>{o.table_label ?? o.receipt_no}</strong> · {o.waiter} · {o.items}{o.late && <span className="ml-1.5"><Pill tone="blue">Added later</Pill></span>}{o.status === 'walkout' && <span className="ml-1.5"><Pill tone="red">Walk-out</Pill></span>}</span><span className="shrink-0 tabular-nums">{money(o.total)}</span></li>
            ))}</ul>
          </details>
        )}
        <div className="sticky top-0 z-10 space-y-2.5 border-b border-black/[0.06] bg-[#f6f2ed]/90 px-5 pb-2.5 pt-3 backdrop-blur-xl">
          <div className="relative"><Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-stone-400" />
            <input ref={searchRef} aria-label="Search products" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) { add(shown[0], qty); setSearch(''); } }} placeholder='Search. Type "3 nile" and press Enter'
              className="h-12 w-full rounded-xl bg-white pl-11 pr-4 text-base shadow-sm ring-1 ring-stone-200 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-orange-400" /></div>
          {!term && <div className="flex gap-1.5 overflow-x-auto">{(menu?.categories ?? []).filter((c) => c.active !== false).map((c) => <button key={c.id} type="button" onClick={() => setCat(c.id)} className={cx('h-9 shrink-0 rounded-full px-3.5 text-sm font-medium', cat === c.id ? 'bg-stone-900 text-white' : 'bg-white text-stone-700 ring-1 ring-stone-200')}>{c.name}</button>)}</div>}
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2.5 px-5 pb-6 pt-3">
          {shown.map((p) => { const n = lines.find((l) => l.productId === p.id)?.quantity ?? 0; return (
            <button key={p.id} type="button" onClick={() => { add(p); if (term) setSearch(''); }} className={cx('relative flex h-24 flex-col justify-between rounded-2xl p-3 text-left transition active:scale-[0.97]', n ? 'bg-orange-50 ring-2 ring-orange-500' : 'bg-white shadow-sm ring-1 ring-stone-200/80 hover:ring-stone-300')}>
              <span className="line-clamp-2 text-[15px] font-medium leading-snug">{p.name}</span><span className="text-lg font-bold tabular-nums">{money(Number(p.price))}</span>
              {n > 0 && <span className="absolute -right-1.5 -top-1.5 rounded-full bg-orange-600 px-2 text-sm font-bold text-white ring-2 ring-white">{n}</span>}
            </button>); })}
        </div>
      </div>

      <aside aria-label="Missed sale" className="flex shrink-0 flex-col rounded-[22px] border border-white/80 bg-white/95 shadow-[0_24px_60px_-22px_rgba(22,20,31,0.3)] lg:w-[23.5rem]">
        <div className="border-b border-stone-100 px-4 py-2.5"><Notice tone="orange">Adding to <strong>{nice(date)}</strong>{added.count ? ` · ${added.count} added this time, UGX ${money(added.total)}` : ''}</Notice></div>
        <div className="flex items-center gap-3 px-4 py-3">
          {table && colour ? <Coaster colour={colour} className="h-9 w-9" /> : <span className="flex h-9 w-9 items-center justify-center rounded-full bg-stone-100 text-stone-400"><GlassWater className="h-4 w-4" /></span>}
          <div><p className="m-0 font-semibold">{label ? `Table ${label}` : 'No table'}</p><p className="m-0 text-sm text-stone-500">{staff.find((s) => s.id === waiterId)?.name ?? 'No waiter picked'}</p></div>
        </div>
        <ul className="m-0 min-h-[120px] flex-1 divide-y divide-stone-100 overflow-y-auto border-t border-stone-100 px-4">
          {!lines.length && <li className="py-8 text-center text-sm text-stone-500">Nothing yet. Tap drinks on the left.</li>}
          {lines.map((l) => (
            <li key={l.key} className="flex items-center gap-2 py-2.5">
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{l.name}</span><span className="text-xs text-stone-500">{money(l.price)} each</span></span>
              <div className="flex items-center rounded-full bg-stone-100 p-0.5">
                <button type="button" aria-label={`One less ${l.name}`} onClick={() => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, quantity: x.quantity - 1 } : x)).filter((x) => x.quantity > 0))} className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white"><Minus className="h-3.5 w-3.5" /></button>
                <span className="w-6 text-center text-sm font-semibold tabular-nums">{l.quantity}</span>
                <button type="button" aria-label={`One more ${l.name}`} onClick={() => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, quantity: x.quantity + 1 } : x)))} className="flex h-8 w-8 items-center justify-center rounded-full text-orange-600 hover:bg-white"><Plus className="h-3.5 w-3.5" /></button>
              </div>
              <span className="w-16 text-right text-sm font-semibold tabular-nums">{money(l.price * l.quantity)}</span>
              <button type="button" aria-label={`Remove ${l.name}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="text-stone-300 hover:text-red-600"><X className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
        <div className="space-y-2.5 border-t border-stone-200 bg-stone-50/60 p-4">
          <div className="flex items-baseline justify-between"><span className="text-sm text-stone-500">{lines.reduce((a, l) => a + l.quantity, 0)} items</span><span className="text-2xl font-bold tabular-nums"><span className="text-sm font-medium text-stone-400">UGX</span> {money(total)}</span></div>
          {blocker && <p className="m-0 text-center text-xs text-stone-500">{blocker}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={!!blocker} onClick={async () => { try { const r = await api<{ total: number; receiptNo: string }>('/late-sales', { body: { date, tableLabel: label || undefined, waiterId, lines: lines.map((l) => (l.productId ? { productId: l.productId, unitPrice: l.price, quantity: l.quantity } : { name: l.name, unitPrice: l.price, quantity: l.quantity })), payments: [{ method: 'cash', amount: total }] } }); done(r.total, `Cash sale ${r.receiptNo}`); } catch (e) { toast((e as Error).message, 'err'); } }}
              className="flex h-14 flex-col items-center justify-center rounded-xl bg-emerald-600 font-semibold text-white hover:bg-emerald-700 disabled:bg-stone-100 disabled:text-stone-400"><span className="flex items-center gap-1.5"><Banknote className="h-4 w-4" />Cash</span><span className="text-[11px] font-normal opacity-80">exact {money(total)}</span></button>
            <button type="button" disabled={!!blocker} onClick={() => setFinish('pay')} className="flex h-14 flex-col items-center justify-center rounded-xl bg-emerald-600 font-semibold text-white hover:bg-emerald-700 disabled:bg-stone-100 disabled:text-stone-400"><span className="flex items-center gap-1.5"><Smartphone className="h-4 w-4" />Mobile Money</span><span className="text-[11px] font-normal opacity-80">exact {money(total)}</span></button>
          </div>
          <button type="button" disabled={!!blocker} onClick={() => setFinish('pay')} className="h-9 w-full rounded-lg text-sm font-medium text-emerald-700 hover:bg-emerald-50 disabled:text-stone-300">Mixed payment, discount or credit</button>
          <button type="button" disabled={!!blocker} onClick={() => setFinish('walkout')} className="flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-red-200 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-40"><Footprints className="h-4 w-4" />Walked out without paying</button>
          <div className="flex justify-end border-t border-stone-100 pt-2 text-sm"><button type="button" onClick={clear} className="text-stone-500 hover:text-red-600">Clear order</button></div>
        </div>
      </aside>
    </div>
    {finish === 'pay' && <LatePay date={date} total={total} body={{ date, tableLabel: label || undefined, waiterId, lines: lines.map((l) => (l.productId ? { productId: l.productId, unitPrice: l.price, quantity: l.quantity } : { name: l.name, unitPrice: l.price, quantity: l.quantity })) }} onClose={() => setFinish(null)} onDone={(t, r) => done(t, `Sale ${r}`)} />}
    {finish === 'walkout' && <LateWalkout date={date} total={total} body={{ date, tableLabel: label || undefined, waiterId, lines: lines.map((l) => (l.productId ? { productId: l.productId, unitPrice: l.price, quantity: l.quantity } : { name: l.name, unitPrice: l.price, quantity: l.quantity })) }} onClose={() => setFinish(null)} onDone={(t) => done(t, 'Walk-out')} />}
  </>);
}

function LatePay({ date, total, body, onClose, onDone }: { date: string; total: number; body: Record<string, unknown>; onClose: () => void; onDone: (total: number, receipt: string) => void }) {
  const [mode, setMode] = useState<'cash' | 'mtn' | 'airtel' | 'card' | 'mixed' | 'credit'>('mtn');
  const [discount, setDiscount] = useState('');
  const [ref, setRef] = useState('');
  const [split, setSplit] = useState<Record<string, string>>({});
  const [customer, setCustomer] = useState(''); const [phone, setPhone] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const due = Math.max(0, total - Number(discount || 0));
  const splitTotal = Object.values(split).reduce((a, v) => a + Number(v || 0), 0);
  const blocker = Number(discount || 0) > total ? 'The discount is more than the bill' : mode === 'mixed' && splitTotal !== due ? `Entered ${money(splitTotal)} of ${money(due)}` : mode === 'credit' && !customer.trim() ? "Type the customer's name" : ['mtn', 'airtel', 'card'].includes(mode) && !ref.trim() ? 'Type the transaction ID' : '';
  const save = async () => {
    setBusy(true); setErr(null);
    const payments = mode === 'mixed' ? Object.entries(split).filter(([, v]) => Number(v) > 0).map(([m, v]) => ({ method: m, amount: Number(v), reference: m === 'cash' ? undefined : ref || undefined })) : [{ method: mode, amount: due, reference: ref || undefined }];
    try { const r = await api<{ total: number; receiptNo: string }>('/late-sales', { body: { ...body, discountAmount: Number(discount || 0), payments, customerName: customer || undefined, customerPhone: phone || undefined } }); onDone(r.total, r.receiptNo); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal title="How was it paid?" tone="orange" sub={`Missed sale for ${nice(date)}`} onClose={onClose} width={520}>
      {(close) => (<div className="space-y-4">
        <DueBox label="Amount" amount={`UGX ${money(due)}`} sub={Number(discount) ? `bill ${money(total)} · discount −${money(Number(discount))}` : undefined} />
        <Field label="Paid with"><Seg label="Paid with" value={mode} onChange={setMode} items={[['cash', 'Cash'], ['mtn', 'MTN'], ['airtel', 'Airtel'], ['card', 'Card'], ['mixed', 'Mixed'], ['credit', 'Credit']]} /></Field>
        {mode === 'mixed' && <div className="space-y-2 rounded-lg bg-gray-50 p-3">{['cash', 'mtn', 'airtel', 'card'].map((m) => <div key={m} className="flex items-center gap-2"><span className="w-28 text-sm">{METHOD[m]}</span><MoneyInput aria-label={`${METHOD[m]} amount`} value={split[m] ?? ''} onChange={(v) => setSplit({ ...split, [m]: v })} placeholder="0" /></div>)}</div>}
        {(['mtn', 'airtel', 'card'].includes(mode) || (mode === 'mixed' && Object.entries(split).some(([m, v]) => m !== 'cash' && Number(v) > 0))) && <Field label="Transaction ID" htmlFor="lp-r"><Input id="lp-r" className="font-mono uppercase" value={ref} onChange={(e) => setRef(e.target.value.toUpperCase())} /></Field>}
        {mode === 'credit' && <div className="grid gap-3 sm:grid-cols-2"><Field label="Customer name" htmlFor="lp-c"><Input id="lp-c" value={customer} onChange={(e) => setCustomer(e.target.value)} /></Field><Field label="Phone" htmlFor="lp-p"><Input id="lp-p" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field></div>}
        <Field label={<>Discount (UGX) <span className="font-normal text-gray-500">(optional)</span></>} htmlFor="lp-d"><MoneyInput id="lp-d" value={discount} onChange={setDiscount} placeholder="0" /></Field>
        {err && <Notice tone="red">{err}</Notice>}
        <Footer hint={blocker}><Btn onClick={close}>Cancel</Btn><Btn variant={mode === 'credit' ? 'primary' : 'pay'} disabled={!!blocker || busy} onClick={() => void save()}><CheckCircle2 />{mode === 'credit' ? `Add on credit` : `Add UGX ${money(due)}`}</Btn></Footer>
      </div>)}
    </Modal>
  );
}

function LateWalkout({ date, total, body, onClose, onDone }: { date: string; total: number; body: Record<string, unknown>; onClose: () => void; onDone: (total: number) => void }) {
  const [why, setWhy] = useState(''); const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title="Walked out without paying" tone="red" icon={<AlertTriangle />} sub={`${nice(date)} · UGX ${money(total)}`} onClose={onClose}>
      {(close) => (<div className="space-y-4">
        <Notice tone="amber">Recorded as a walk-out on that day. The stock comes off; no money is counted.</Notice>
        <Field label="What happened?" htmlFor="lw-w"><Input id="lw-w" autoFocus value={why} onChange={(e) => setWhy(e.target.value)} placeholder="e.g. Left while we were busy" /></Field>
        {err && <Notice tone="red">{err}</Notice>}
        <Footer hint={why.trim().length < 3 ? 'Say what happened' : undefined}><Btn onClick={close}>Keep</Btn>
          <Btn variant="danger" disabled={why.trim().length < 3} onClick={async () => { try { const r = await api<{ total: number }>('/late-sales', { body: { ...body, walkout: { reason: why.trim() } } }); onDone(r.total); } catch (e) { setErr((e as Error).message); } }}>Record walk-out</Btn></Footer>
      </div>)}
    </Modal>
  );
}
