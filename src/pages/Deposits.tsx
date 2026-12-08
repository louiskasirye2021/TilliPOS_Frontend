/**
 * Deposits, like our earlier POS: money paid up front for bookings, parties and drinks.
 * Tables linked to a deposit are paid from it first. Left-over money is kept for next time,
 * given back, or kept by the business. Cash in or out counts in that day's cash-up.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Banknote, CircleCheck, FileSpreadsheet, Gift, Link2, Plus, Search, Undo2, Unlink, Wallet } from 'lucide-react';
import { api } from '../lib/api';
import { can, useMe } from '../lib/me';
import { nice, time, today } from '../lib/dates';
import { downloadXlsx } from '../lib/exporters';
import { PageHero } from '../components/AppShell';
import { Modal, Pill, Stat, Tabs, useToast } from '../components/ui';
import { Btn, DueBox, Field, Footer, Input, MoneyInput, Notice, OptionCards, Seg } from '../components/form';

interface DepositRow { id: string; customer_name: string; phone: string | null; purpose: string | null; event_date: string | null; status: 'open' | 'closed'; created_at: string; created_by_name: string; received: number; used: number; refunded: number; forfeited: number; balance: number; open_tables: number }
interface Detail extends DepositRow {
  entries: { id: string; type: 'topup' | 'use' | 'refund' | 'forfeit'; method: string | null; amount: number; reference: string | null; note: string | null; created_at: string; undone_at: string | null; undo_reason: string | null; by: string; receipt_no: string | null; table_label: string | null }[];
  tables: { id: string; receipt_no: string; table_label: string | null; total: number; status: string; waiter: string }[];
}
const ugx = (n: number) => n.toLocaleString('en-US');
const METHOD: Record<string, string> = { cash: 'Cash', mtn: 'MTN MoMo', airtel: 'Airtel Money', card: 'Card', bank: 'Bank' };
const ENTRY: Record<string, [string, string]> = { topup: ['Paid in', 'text-green-700'], use: ['Drinks', 'text-stone-800'], refund: ['Refunded', 'text-red-600'], forfeit: ['Kept by the business', 'text-amber-700'] };

export function Deposits() {
  const { me } = useMe();
  const toast = useToast();
  const [tab, setTab] = useState<'open' | 'closed' | 'all'>('open');
  const [q, setQ] = useState('');
  const [data, setData] = useState<{ deposits: DepositRow[]; summary: { held: number; open: number } } | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [d, setD] = useState<Detail | null>(null);
  const [dialog, setDialog] = useState<null | 'new' | 'add' | 'link' | 'settle'>(null);
  const load = useCallback(() => api<NonNullable<typeof data>>(`/deposits?status=${tab}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`).then(setData).catch((e) => toast((e as Error).message, 'err')), [tab, q, toast]);
  const loadDetail = useCallback((id: string) => api<Detail>(`/deposits/${id}`).then(setD).catch(() => {}), []);
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);
  useEffect(() => { if (sel) void loadDetail(sel); else setD(null); }, [sel, loadDetail]);
  const refresh = async () => { await load(); if (sel) await loadDetail(sel); };
  if (!me) return null;
  const rows = data?.deposits ?? [];

  return (<>
    <PageHero title="Deposits" sub="Money paid up front for bookings, parties and drinks">
      <Btn className="border-white/20 bg-white/10 text-white hover:bg-white/20" disabled={!rows.length} onClick={() => void downloadXlsx(`Deposits_${today()}.xlsx`, [{ name: 'Deposits', head: ['Customer', 'Phone', 'What for', 'Event date', 'Paid in', 'Used', 'Refunded', 'Kept', 'Left', 'Status'], rows: rows.map((x) => [x.customer_name, x.phone, x.purpose, x.event_date, x.received, x.used, x.refunded, x.forfeited, x.balance, x.status === 'open' ? 'Open' : 'Finished']) }])}><FileSpreadsheet />Excel</Btn>
      <Btn variant="primary" onClick={() => setDialog('new')}><Plus />New deposit</Btn>
    </PageHero>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      <Stat i={0} label="Held for customers" value={data?.summary.held ?? 0} sub={`${data?.summary.open ?? 0} open deposits`} />
      <Stat i={1} label="Tables on a deposit" value={rows.reduce((a, x) => a + x.open_tables, 0)} money={false} sub="open now" />
    </div>
    <div className="grid gap-3 lg:grid-cols-[minmax(0,380px)_1fr]">
      <section className="glass flex flex-col gap-2.5 rounded-[20px] p-3">
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" /><Input aria-label="Search deposits" className="pl-9" placeholder="Customer, phone or event" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Tabs label="Show" value={tab} onChange={setTab} items={[{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Finished' }, { value: 'all', label: 'All' }]} />
        <ul className="m-0 flex flex-col gap-1.5 p-0">
          {!data && <div className="skeleton h-24" />}
          {data && !rows.length && <p className="px-1 text-sm text-stone-500">{tab === 'open' ? 'No deposits held right now.' : 'Nothing here.'}</p>}
          {rows.map((x) => (
            <li key={x.id}>
              <button type="button" onClick={() => setSel(x.id)} className={`flex w-full items-center justify-between gap-3 rounded-xl border-2 px-3 py-2.5 text-left transition ${sel === x.id ? 'border-orange-600 bg-orange-50' : 'border-transparent bg-white hover:border-orange-200'}`}>
                <span className="min-w-0"><span className="block truncate font-semibold">{x.customer_name}</span><span className="block truncate text-xs text-stone-500">{[x.purpose, x.event_date && nice(x.event_date)].filter(Boolean).join(' · ') || `Since ${nice(x.created_at.slice(0, 10))}`}{x.open_tables ? ` · ${x.open_tables} open table${x.open_tables === 1 ? '' : 's'}` : ''}</span></span>
                <span className="text-right"><span className={`block font-bold tabular-nums ${x.balance > 0 ? 'text-green-700' : 'text-stone-400'}`}>{ugx(x.balance)}</span>{x.status === 'closed' && <Pill>Finished</Pill>}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section className="glass rounded-[20px] p-5">
        {!sel ? <p className="text-sm text-stone-500">Choose a deposit to see its tables and history.</p> : !d ? <div className="skeleton h-40" /> : (<div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h3 className="m-0 flex items-center gap-2 text-lg font-semibold">{d.customer_name}{d.status === 'closed' && <Pill>Finished</Pill>}</h3>
              <p className="m-0 text-sm text-stone-500">{[d.purpose, d.event_date && `event ${nice(d.event_date)}`, d.phone].filter(Boolean).join(' · ') || 'Deposit'} · taken by {d.created_by_name} on {nice(d.created_at.slice(0, 10))}</p></div>
            <div className="text-right"><p className="m-0 text-xs uppercase tracking-wide text-stone-500">Left on deposit</p><p className="m-0 text-2xl font-bold tabular-nums text-green-700">UGX {ugx(d.balance)}</p></div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[['Paid in', d.received], ['Used on drinks', d.used], ['Refunded', d.refunded], ['Kept by the business', d.forfeited]].map(([l, v]) => (
              <div key={l as string} className="rounded-xl border border-gray-200 bg-gray-50 p-2.5"><p className="text-[11px] uppercase tracking-wide text-gray-500">{l}</p><p className="text-base font-bold tabular-nums">{ugx(v as number)}</p></div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Btn variant="pay" onClick={() => setDialog('add')}><Plus />Add money</Btn>
            {d.status === 'open' && <Btn onClick={() => setDialog('link')}><Link2 />Link a table</Btn>}
            {d.balance > 0 && <Btn onClick={() => setDialog('settle')}><Wallet />Money left over…</Btn>}
            {d.status === 'open' && d.balance === 0 && !d.open_tables && <Btn onClick={async () => { try { await api(`/deposits/${d.id}/settle`, { body: { action: 'finish' } }); toast('Deposit finished'); await refresh(); } catch (e) { toast((e as Error).message, 'err'); } }}><CircleCheck />Mark finished</Btn>}
          </div>
          <div>
            <h4 className="mb-1.5 text-sm font-semibold">Open tables on this deposit</h4>
            {!d.tables.filter((t) => t.status === 'open').length ? <p className="m-0 text-sm text-stone-500">None. Link a table so its drinks are paid from the deposit.</p> : (
              <ul className="m-0 divide-y divide-stone-100 rounded-lg border border-gray-200 p-0 px-3 text-sm">{d.tables.filter((t) => t.status === 'open').map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 py-2"><span><strong>{t.table_label ?? t.receipt_no}</strong> · {t.waiter} · {ugx(t.total)}</span>
                  <Btn size="sm" onClick={async () => { await api(`/deposits/${d.id}/link`, { body: { orderId: t.id, link: false } }); toast('Unlinked'); await refresh(); }}><Unlink />Unlink</Btn></li>
              ))}</ul>
            )}
          </div>
          <div>
            <h4 className="mb-1.5 text-sm font-semibold">History</h4>
            <ul className="m-0 divide-y divide-stone-100 rounded-lg border border-gray-200 p-0 px-3 text-sm">
              {d.entries.map((e) => (
                <li key={e.id} className={`flex items-center justify-between gap-3 py-2 ${e.undone_at ? 'opacity-50' : ''}`}>
                  <span className="min-w-0"><span className={`font-medium ${e.undone_at ? 'line-through' : ''}`}>{ENTRY[e.type]![0]}{e.receipt_no ? ` · ${e.table_label ?? e.receipt_no}` : ''}</span>
                    <span className="block text-xs text-stone-500">{nice(e.created_at.slice(0, 10))} {time(e.created_at)} · {e.by}{e.method ? ` · ${METHOD[e.method]}` : ''}{e.reference ? ` · ${e.reference}` : ''}{e.undone_at ? ` · undone: ${e.undo_reason}` : ''}</span></span>
                  <span className="flex items-center gap-2"><span className={`font-semibold tabular-nums ${ENTRY[e.type]![1]}`}>{e.type === 'topup' ? '+' : '−'}{ugx(e.amount)}</span>
                    {!e.undone_at && e.type !== 'use' && can(me, 'approve') && <UndoEntry id={e.id} onDone={() => void refresh()} />}</span>
                </li>
              ))}
            </ul>
            <p className="m-0 mt-1.5 text-xs text-stone-500">Undo is only for something recorded by mistake today. Drinks paid from the deposit are undone by refunding or correcting that sale.</p>
          </div>
        </div>)}
      </section>
    </div>
    {dialog === 'new' && <NewDeposit onClose={() => setDialog(null)} onDone={(id) => { setDialog(null); toast('Deposit taken'); setTab('open'); setSel(id); void load(); }} />}
    {dialog === 'add' && d && <AddMoney d={d} onClose={() => setDialog(null)} onDone={() => { setDialog(null); toast('Money added'); void refresh(); }} />}
    {dialog === 'link' && d && <LinkTable d={d} onClose={() => setDialog(null)} onDone={() => { setDialog(null); toast('Table linked. Its drinks are paid from the deposit first.'); void refresh(); }} />}
    {dialog === 'settle' && d && <Settle d={d} canApprove={can(me, 'approve')} onClose={() => setDialog(null)} onDone={(m) => { setDialog(null); toast(m); void refresh(); }} />}
  </>);
}

function MethodRef({ method, setMethod, reference, setReference }: { method: string; setMethod: (m: string) => void; reference: string; setReference: (r: string) => void }) {
  return (<>
    <Field label="Paid by"><Seg label="Paid by" value={method} onChange={setMethod} items={Object.entries(METHOD)} /></Field>
    {method !== 'cash' && <Field label="Transaction ID" htmlFor="dp-ref"><Input id="dp-ref" className="font-mono uppercase" value={reference} onChange={(e) => setReference(e.target.value.toUpperCase())} /></Field>}
    {method === 'cash' && <p className="m-0 text-xs text-stone-500">Cash goes in the drawer and counts in today's cash-up.</p>}
  </>);
}

function NewDeposit({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const [f, setF] = useState({ name: '', phone: '', purpose: '', event: '', amount: '' });
  const [method, setMethod] = useState('cash'); const [reference, setReference] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const blocker = f.name.trim().length < 2 ? 'Enter who it is for' : !Number(f.amount) ? 'Enter the amount' : method !== 'cash' && !reference.trim() ? 'Type the transaction ID' : '';
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (blocker) return; setBusy(true); setErr(null);
    try { const r = await api<{ id: string }>('/deposits', { body: { customerName: f.name.trim(), phone: f.phone || undefined, purpose: f.purpose || undefined, eventDate: f.event || undefined, amount: Number(f.amount), method, reference: reference || undefined } }); onDone(r.id); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal title="New deposit" tone="orange" icon={<Wallet />} sub="For a booking, a party, or drinks paid in advance." onClose={onClose}>
      {(close) => (<form onSubmit={submit} className="space-y-4">
        <Field label="Customer or group" htmlFor="nd-n"><Input id="nd-n" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Nakato's birthday" /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={<>Phone <span className="font-normal text-gray-500">(optional)</span></>} htmlFor="nd-p"><Input id="nd-p" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label={<>Date of the event <span className="font-normal text-gray-500">(optional)</span></>} htmlFor="nd-e"><Input id="nd-e" type="date" value={f.event} onChange={(e) => setF({ ...f, event: e.target.value })} /></Field>
        </div>
        <Field label="What for" htmlFor="nd-w"><Input id="nd-w" value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} placeholder="e.g. Birthday, 20 people, drinks only" /></Field>
        <Field label="Amount (UGX)" htmlFor="nd-a"><MoneyInput id="nd-a" className="h-12 text-lg" value={f.amount} onChange={(v) => setF({ ...f, amount: v })} /></Field>
        <MethodRef method={method} setMethod={setMethod} reference={reference} setReference={setReference} />
        {err && <Notice tone="red">{err}</Notice>}
        <Footer hint={blocker}><Btn onClick={close}>Cancel</Btn><Btn type="submit" variant="pay" disabled={!!blocker || busy}>{busy ? 'Saving…' : `Take UGX ${ugx(Number(f.amount || 0))}`}</Btn></Footer>
      </form>)}
    </Modal>
  );
}

function AddMoney({ d, onClose, onDone }: { d: Detail; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(''); const [method, setMethod] = useState('cash'); const [reference, setReference] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title={`Add to ${d.customer_name}'s deposit`} tone="orange" icon={<Plus />} sub={`UGX ${ugx(d.balance)} left now`} onClose={onClose}>
      {(close) => (<div className="space-y-4">
        <Field label="Amount (UGX)" htmlFor="am-a"><MoneyInput id="am-a" autoFocus className="h-12 text-lg" value={amount} onChange={setAmount} /></Field>
        <MethodRef method={method} setMethod={setMethod} reference={reference} setReference={setReference} />
        {err && <Notice tone="red">{err}</Notice>}
        <Footer hint={!Number(amount) ? 'Enter the amount' : undefined}><Btn onClick={close}>Cancel</Btn>
          <Btn variant="pay" disabled={!Number(amount) || (method !== 'cash' && !reference)} onClick={async () => { try { await api(`/deposits/${d.id}/topup`, { body: { amount: Number(amount), method, reference: reference || undefined } }); onDone(); } catch (e) { setErr((e as Error).message); } }}>Add to the deposit</Btn></Footer>
      </div>)}
    </Modal>
  );
}

function LinkTable({ d, onClose, onDone }: { d: Detail; onClose: () => void; onDone: () => void }) {
  const [orders, setOrders] = useState<{ id: string; receipt_no: string; table_label: string | null; total: number; waiter: string; deposit_id: string | null }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api<{ orders: NonNullable<typeof orders> }>('/orders?status=open').then((r) => setOrders(r.orders.filter((o) => o.deposit_id !== d.id))).catch(() => setOrders([])); }, [d.id]);
  return (
    <Modal title={`Link a table to ${d.customer_name}`} tone="orange" icon={<Link2 />} sub="Its drinks will be paid from the deposit first." onClose={onClose}>
      {(close) => (<div className="space-y-3">
        {!orders ? <div className="skeleton h-24" /> : !orders.length ? <Notice tone="amber">No other open tables. Start an order for them first.</Notice> : (
          <ul className="m-0 space-y-1.5 p-0">{orders.map((o) => (
            <li key={o.id}><button type="button" onClick={async () => { try { await api(`/deposits/${d.id}/link`, { body: { orderId: o.id } }); onDone(); } catch (e) { setErr((e as Error).message); } }}
              className="flex w-full items-center justify-between rounded-xl border-2 border-gray-200 bg-white px-3 py-2.5 text-left hover:border-orange-300">
              <span><span className="block font-semibold">{o.table_label ?? o.receipt_no}</span><span className="block text-xs text-stone-500">{o.waiter} · {o.receipt_no}{o.deposit_id ? ' · on another deposit' : ''}</span></span><span className="font-semibold tabular-nums">{ugx(Number(o.total))}</span>
            </button></li>
          ))}</ul>
        )}
        {err && <Notice tone="red">{err}</Notice>}
        <Footer><Btn onClick={close}>Cancel</Btn></Footer>
      </div>)}
    </Modal>
  );
}

function Settle({ d, canApprove, onClose, onDone }: { d: Detail; canApprove: boolean; onClose: () => void; onDone: (msg: string) => void }) {
  const [choice, setChoice] = useState<'keep' | 'refund' | 'forfeit'>('keep');
  const [amount, setAmount] = useState(String(d.balance)); const [method, setMethod] = useState('cash'); const [reference, setReference] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const n = Number(amount || 0);
  const blocker = choice === 'keep' ? '' : !canApprove ? 'A manager has to do this' : n <= 0 || n > d.balance ? `Enter an amount up to ${ugx(d.balance)}` : choice === 'refund' && method !== 'cash' && !reference.trim() ? 'Type the transaction ID' : '';
  const go = async () => {
    if (choice === 'keep') return onDone(`UGX ${ugx(d.balance)} stays on ${d.customer_name}'s deposit`);
    setBusy(true); setErr(null);
    try { await api(`/deposits/${d.id}/settle`, { body: { action: choice, amount: n, method: choice === 'refund' ? method : undefined, reference: reference || undefined } }); onDone(choice === 'refund' ? `Refunded UGX ${ugx(n)}` : `The business keeps UGX ${ugx(n)}`); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Money left over" tone="orange" icon={<Wallet />} sub={`${d.customer_name} · UGX ${ugx(d.balance)} left`} onClose={onClose}>
      {(close) => (<div className="space-y-4">
        <OptionCards label="What happens to it" cols={3} value={choice} onChange={setChoice} items={[
          { value: 'keep', label: 'Keep for next visit', icon: <Wallet /> }, { value: 'refund', label: 'Give it back', icon: <Banknote /> }, { value: 'forfeit', label: 'Business keeps it', icon: <Gift /> }]} />
        {choice === 'keep' && <Notice tone="blue">UGX {ugx(d.balance)} stays on {d.customer_name}'s deposit.</Notice>}
        {choice !== 'keep' && (<>
          <DueBox label={choice === 'refund' ? 'Give back' : 'Counted as income'} amount={`UGX ${ugx(n)}`} tone={choice === 'refund' ? 'red' : 'orange'} />
          <Field label="Amount (UGX)" htmlFor="st-a"><MoneyInput id="st-a" value={amount} onChange={setAmount} /></Field>
          {choice === 'refund' && <MethodRef method={method} setMethod={setMethod} reference={reference} setReference={setReference} />}
        </>)}
        {err && <Notice tone="red">{err}</Notice>}
        <Footer hint={blocker}><Btn onClick={close} disabled={busy}>Later</Btn>
          <Btn variant={choice === 'refund' ? 'danger' : 'primary'} disabled={!!blocker || busy} onClick={() => void go()}>{choice === 'keep' ? 'Keep it' : choice === 'refund' ? `Refund UGX ${ugx(n)}` : `Business keeps UGX ${ugx(n)}`}</Btn></Footer>
      </div>)}
    </Modal>
  );
}

function UndoEntry({ id, onDone }: { id: string; onDone: () => void }) {
  const [open, setOpen] = useState(false); const [why, setWhy] = useState(''); const [err, setErr] = useState<string | null>(null);
  return (<>
    <button type="button" aria-label="Undo" title="Undo (recorded by mistake)" onClick={() => setOpen(true)} className="rounded p-1 text-stone-400 hover:bg-red-50 hover:text-red-600"><Undo2 className="h-3.5 w-3.5" /></button>
    {open && (
      <Modal title="Undo this entry?" tone="red" icon={<Undo2 />} sub="Use this only for something recorded by mistake." onClose={() => setOpen(false)}>
        {(close) => (<div className="space-y-4">
          <Field label="Why?" htmlFor="ue-w"><Input id="ue-w" autoFocus value={why} onChange={(e) => setWhy(e.target.value)} placeholder="e.g. Typed twice" /></Field>
          {err && <Notice tone="red">{err}</Notice>}
          <Footer hint={why.trim().length < 3 ? 'Say why' : undefined}><Btn onClick={close}>Keep it</Btn>
            <Btn variant="danger" disabled={why.trim().length < 3} onClick={async () => { try { await api(`/deposits/entries/${id}/undo`, { body: { reason: why.trim() } }); close(); onDone(); } catch (e) { setErr((e as Error).message); } }}>Undo</Btn></Footer>
        </div>)}
      </Modal>
    )}
  </>);
}
