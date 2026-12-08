/** The quick actions on an open bill: move, merge, split, item note/discount/void, custom item, cancel, walk-out. */
import { useState, type FormEvent } from 'react';
import { formatMoney, settle, uuidv7, type Tender } from '../shared';
import { useMe } from '../lib/me';
import { act, currentSnapshot, previewTotal, useTill, type Line, type Order } from '../lib/till';
import { useApproval } from './Approval';
import { Wallet, ArrowRightLeft, CheckCircle2, Combine, Footprints, Minus, Plus, Split, Tag, XCircle } from 'lucide-react';
import { Btn, Chips, DueBox, Field, Footer, Input, MoneyInput, Notice, Seg } from './form';
import { Modal, useToast } from './ui';

const ugx = (n: number) => n.toLocaleString('en-US');
const METHODS: [Tender['method'], string][] = [['cash', 'Cash'], ['mtn', 'MTN MoMo'], ['airtel', 'Airtel Money'], ['card', 'Card'], ['bank', 'Bank']];
export const tableLabel = (t: { name: string; colour: string | null }) => [t.name, t.colour].filter(Boolean).join(' ');
const num = (v: string) => Number(v.replace(/\D/g, '') || 0);

/** Change table or waiter (our earlier POS's "Move a table or change waiter"). */
export function MoveDialog({ order, onClose }: { order: Order; onClose: () => void }) {
  const { me } = useMe();
  const snap = useTill().snap!;
  const toast = useToast();
  const [tableId, setTableId] = useState<string | null>(order.table_id);
  const [label, setLabel] = useState(order.table_label ?? '');
  const [waiter, setWaiter] = useState(order.waiter_id);
  const [reason, setReason] = useState('');
  const busy = new Map(snap.orders.filter((o) => o.id !== order.id && o.table_id).map((o) => [o.table_id, o]));
  const waiters = snap.staff.filter((s) => s.permissions.includes('sell'));
  const unchanged = tableId === order.table_id && label === (order.table_label ?? '') && waiter === order.waiter_id;
  const save = async (close: () => void) => {
    const data: Record<string, unknown> = { orderId: order.id, reason: reason || undefined };
    if (tableId !== order.table_id || label !== (order.table_label ?? '')) { data.tableId = tableId; data.tableLabel = label || null; }
    if (waiter !== order.waiter_id) data.waiterId = waiter;
    await act('order.move', data, me!.user.id);
    toast(`Moved to ${label || 'no table'}${waiter !== order.waiter_id ? ` · ${waiters.find((w) => w.id === waiter)?.name}` : ''}`);
    close();
  };
  return (
    <Modal title="Change table or waiter" tone="orange" icon={<ArrowRightLeft />} sub={`${order.table_label ?? order.receipt_no} · ${order.waiter} · ${formatMoney(order.total)}`} onClose={onClose} width={620}>
      {(close) => (<div className="space-y-4">
        <Field label="Move to table">
          <div className="grid max-h-56 grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-1.5 overflow-auto p-0.5">
            {snap.tables.map((t) => {
              const on = tableId === t.id, other = busy.get(t.id);
              return <button key={t.id} type="button" onClick={() => { setTableId(t.id); setLabel(tableLabel(t)); }}
                className={`flex h-12 flex-col items-center justify-center rounded-xl text-sm font-semibold transition ${on ? 'bg-orange-600 text-white' : other ? 'bg-orange-50 text-stone-900 ring-1 ring-orange-200' : 'bg-white text-stone-900 ring-1 ring-stone-200 hover:ring-orange-300'}`}>
                {tableLabel(t)}{other && <span className={`text-[10px] font-medium ${on ? 'text-white/80' : 'text-orange-700'}`}>open bill</span>}</button>;
            })}
          </div>
        </Field>
        {tableId && busy.get(tableId) && <Notice tone="amber">That table has its own bill. To put them together, use Merge tables instead.</Notice>}
        <Field label="Waiter"><Chips label="Waiter" value={waiter} onChange={setWaiter} items={waiters.map((w) => [w.id, w.name])} /></Field>
        <Field label="Reason (optional)" htmlFor="mv-r"><Input id="mv-r" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Moved inside, rain" /></Field>
        <Footer hint={unchanged ? 'Pick a different table or waiter' : undefined}>
          <Btn onClick={close}>Cancel</Btn>
          <Btn variant="primary" disabled={unchanged} onClick={() => void save(close)}>Save change</Btn>
        </Footer>
      </div>)}
    </Modal>
  );
}

/** Put several tables on one bill. */
export function MergeDialog({ start, onClose }: { start?: Order; onClose: () => void }) {
  const { me } = useMe();
  const snap = useTill().snap!;
  const toast = useToast();
  const [picked, setPicked] = useState<string[]>(start ? [start.id] : []);
  const [master, setMaster] = useState<string | null>(start?.id ?? null);
  const list = snap.orders;
  const sel = list.filter((o) => picked.includes(o.id));
  const toggle = (id: string) => setPicked((p) => { const n = p.includes(id) ? p.filter((x) => x !== id) : [...p, id]; if (!n.includes(master ?? '')) setMaster(n[0] ?? null); return n; });
  const merge = async (close: () => void) => {
    if (!master || sel.length < 2) return;
    await act('order.merge', { targetOrderId: master, sourceOrderIds: picked.filter((x) => x !== master) }, me!.user.id);
    toast(`Merged into ${list.find((o) => o.id === master)?.table_label ?? 'one bill'}`);
    close();
  };
  return (
    <Modal title="Merge tables" tone="orange" icon={<Combine />} sub="Tick the tables to put together, then choose which one keeps the bill." onClose={onClose} width={580}>
      {(close) => list.length < 2 ? (<><Notice tone="amber">There aren't two open tables to merge.</Notice><Footer><Btn onClick={close}>Close</Btn></Footer></>) : (<>
        <div className="max-h-72 space-y-1.5 overflow-auto">
          {list.map((o) => {
            const on = picked.includes(o.id);
            return (
              <label key={o.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 px-3 py-2.5 transition ${on ? 'border-orange-600 bg-orange-50' : 'border-gray-200 bg-white hover:border-orange-300'}`}>
                <input type="checkbox" checked={on} onChange={() => toggle(o.id)} aria-label={`Merge ${o.table_label ?? o.receipt_no}`} className="h-4 w-4 accent-orange-600" />
                <span className="min-w-0 flex-1"><span className="block font-semibold text-stone-900">{o.table_label ?? o.receipt_no}</span><span className="block text-xs text-stone-500">{o.waiter} · {o.lines.filter((l) => !l.voided).length} items</span></span>
                <span className="font-semibold tabular-nums">{ugx(o.total)}</span>
                {on && <button type="button" onClick={(e) => { e.preventDefault(); setMaster(o.id); }}
                  className={`h-7 rounded-full px-2.5 text-xs font-medium ${master === o.id ? 'bg-orange-600 text-white' : 'bg-white text-orange-700 ring-1 ring-orange-300'}`}>{master === o.id ? 'Keeps the bill' : 'Keep this one'}</button>}
              </label>
            );
          })}
        </div>
        <div className="mt-3 flex justify-between rounded-lg bg-gray-50 p-3 text-sm"><span className="text-gray-600">Combined total</span><span className="font-semibold tabular-nums">{formatMoney(sel.reduce((a, o) => a + o.total, 0))}</span></div>
        <Footer hint={sel.length < 2 ? 'Tick at least two tables' : undefined}>
          <Btn onClick={close}>Cancel</Btn>
          <Btn variant="primary" disabled={sel.length < 2 || !master} onClick={() => void merge(close)}>Merge {sel.length >= 2 ? `${sel.length} tables` : 'tables'}</Btn>
        </Footer>
      </>)}
    </Modal>
  );
}

/** Pay a bill person by person. */
export function SplitDialog({ orderId, onClose, onFullyPaid }: { orderId: string; onClose: () => void; onFullyPaid: () => void }) {
  const { me } = useMe();
  const snap = useTill().snap!;
  const toast = useToast();
  const o = snap.orders.find((x) => x.id === orderId);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'items' | 'amount' | 'rest'>('items');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Tender['method']>('cash');
  const [received, setReceived] = useState('');
  const [ref, setRef] = useState('');
  const [done, setDone] = useState<{ name: string; amount: number }[]>([]);
  if (!o) return (
    <Modal title="Split the bill" tone="orange" onClose={onClose}>{(close) => <><Notice tone="green">The table is fully paid.</Notice><Footer><Btn variant="primary" onClick={() => { close(); onFullyPaid(); }}>Done</Btn></Footer></>}</Modal>
  );
  const left = o.total - (o.paid ?? 0);
  const live = o.lines.filter((l) => !l.voided);
  const gross = live.reduce((a, l) => a + l.unit_price * l.quantity - (l.discount ?? 0), 0);
  const ratio = gross ? o.total / gross : 1;
  const each = (l: Line) => l.unit_price - (l.discount ?? 0) / l.quantity;
  const itemsShare = Math.round(live.reduce((a, l) => a + (qty[l.id] ?? 0) * each(l), 0) * ratio);
  const share = Math.min(left, mode === 'rest' ? left : mode === 'amount' ? num(amount) : itemsShare);
  const cash = method === 'cash' ? num(received) : share;
  const blocker = share <= 0 ? (mode === 'items' ? 'Tap + on what this person had' : 'Enter the amount they are paying')
    : method === 'cash' && received && cash < share ? `Short by ${formatMoney(share - cash)}`
    : method !== 'cash' && !ref.trim() ? 'Type the transaction ID' : '';
  const take = async () => {
    if (blocker) return;
    const tendered = method === 'cash' ? Math.max(share, cash) : share;
    await act('order.part', { orderId: o.id, label: name.trim() || null, tenders: [{ id: uuidv7(), method, amount: tendered, reference: method === 'cash' ? null : ref.trim() }] }, me!.user.id);
    setDone((d) => [...d, { name: name.trim() || `Person ${d.length + 1}`, amount: share }]);
    if (method === 'cash' && tendered > share) toast(`Give change: ${formatMoney(tendered - share)}`);
    setName(''); setQty({}); setAmount(''); setReceived(''); setRef(''); setMode('items');
    if (share >= left) { toast('Table fully paid'); onFullyPaid(); }
  };
  const methods = METHODS.filter(([m]) => !snap.settings?.payments || snap.settings.payments.methods.includes(m));
  return (
    <Modal title="Split the bill" tone="orange" icon={<Split />} sub={`${o.table_label ?? o.receipt_no} · ${o.waiter}`} onClose={onClose} width={600}>
      {(close) => (<div className="space-y-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          {[['Total bill', o.total, 'bg-gray-50 border-gray-200 text-stone-900'], ['Already paid', o.paid ?? 0, 'bg-green-50 border-green-200 text-green-700'], ['Still owed', left, 'bg-orange-50 border-orange-200 text-orange-600']].map(([l, v, c]) => (
            <div key={l as string} className={`rounded-xl border p-2.5 ${c}`}><p className="text-[11px] uppercase tracking-wide text-gray-500">{l}</p><p className="text-lg font-bold tabular-nums">{ugx(v as number)}</p></div>
          ))}
        </div>
        {done.length > 0 && <Notice tone="green">Paid now: {done.map((d) => `${d.name} ${ugx(d.amount)}`).join(' · ')}</Notice>}
        <Field label={<>Who is paying <span className="font-normal text-gray-500">(optional)</span></>} htmlFor="sp-n"><Input id="sp-n" placeholder="Their name, helps if they ask later" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="What are they paying for?">
          <Seg label="Split by" value={mode} onChange={setMode} items={[['items', 'Their items'], ['amount', 'An amount'], ['rest', 'Everything left']]} />
        </Field>
        {mode === 'items' && (
          <ul className="divide-y divide-stone-100 rounded-lg border border-gray-200 px-3">
            {live.map((l) => {
              const n = qty[l.id] ?? 0;
              return (
                <li key={l.id} className="flex items-center gap-2 py-2">
                  <span className="min-w-0 flex-1 text-sm text-stone-800">{l.name} <span className="text-stone-400">× {l.quantity}</span></span>
                  <span className="w-16 text-right text-xs tabular-nums text-stone-500">{ugx(Math.round(each(l)))}</span>
                  <Stepper n={n} max={l.quantity} label={l.name} onChange={(v) => setQty({ ...qty, [l.id]: v })} />
                </li>
              );
            })}
          </ul>
        )}
        {mode === 'amount' && <MoneyInput aria-label="Amount" placeholder={`Up to ${ugx(left)}`} value={amount} onChange={setAmount} className="h-12 text-lg" />}
        {share > 0 && <DueBox label="This person pays" amount={formatMoney(share)} />}
        <Field label="How are they paying?">
          <Seg label="Payment method" value={method} onChange={setMethod} items={methods.map(([m, l]) => [m, l])} />
        </Field>
        {method === 'cash'
          ? <Field label="Cash received" htmlFor="sp-c" hint="Optional, to work out the change"><MoneyInput id="sp-c" aria-label="Cash received" value={received} onChange={setReceived} placeholder="What they handed over" /></Field>
          : <Field label="Transaction ID" htmlFor="sp-ref"><Input id="sp-ref" aria-label="Transaction ID" className="font-mono uppercase tracking-wide" value={ref} onChange={(e) => setRef(e.target.value.toUpperCase())} placeholder="From the customer's message" /></Field>}
        {method === 'cash' && received && cash >= share && share > 0 && (
          <div className="flex items-center justify-between rounded-lg border border-green-200 bg-green-50 p-3"><span className="text-sm text-gray-700">Give change</span><span className="text-xl font-bold tabular-nums text-green-700">{formatMoney(cash - share)}</span></div>
        )}
        <Footer hint={blocker}>
          <Btn onClick={close}>{done.length ? 'Done' : 'Cancel'}</Btn>
          <Btn variant="pay" disabled={!!blocker} onClick={() => void take()}><CheckCircle2 />Take {share > 0 ? formatMoney(share) : 'payment'}</Btn>
        </Footer>
      </div>)}
    </Modal>
  );
}

export function Stepper({ n, max, label, onChange }: { n: number; max: number; label: string; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center rounded-full bg-stone-100 p-0.5">
      <button type="button" aria-label={`One less ${label}`} disabled={n <= 0} onClick={() => onChange(n - 1)} className="flex h-8 w-8 items-center justify-center rounded-full text-stone-600 hover:bg-white hover:shadow-sm disabled:opacity-30"><Minus className="h-3.5 w-3.5" /></button>
      <span className="w-6 text-center text-sm font-semibold tabular-nums">{n}</span>
      <button type="button" aria-label={`One more ${label}`} disabled={n >= max} onClick={() => onChange(n + 1)} className="flex h-8 w-8 items-center justify-center rounded-full text-orange-600 hover:bg-white hover:shadow-sm disabled:opacity-30"><Plus className="h-3.5 w-3.5" /></button>
    </div>
  );
}

/** A sent item: add a note, give a discount, or void it. */
export function LineDialog({ line, order, onClose, start = 'note' }: { line: Line; order: Order; onClose: () => void; start?: 'note' | 'discount' | 'void' }) {
  const { me } = useMe();
  const approve = useApproval();
  const toast = useToast();
  const [tab, setTab] = useState<'note' | 'discount' | 'void'>(start);
  const [note, setNote] = useState(line.note ?? '');
  const [dMode, setDMode] = useState<'percent' | 'amount'>('percent');
  const [dVal, setDVal] = useState('');
  const [dWhy, setDWhy] = useState('');
  const [why, setWhy] = useState('');
  const gross = line.unit_price * line.quantity;
  const dNum = dMode === 'percent' ? Number(dVal || 0) : num(dVal);
  const pct = dMode === 'percent' ? Math.min(100, dNum) : gross ? (dNum / gross) * 100 : 0;
  const dErr = dMode === 'percent' && dNum > 100 ? "Can't be more than 100%" : dMode === 'amount' && dNum > gross ? `Can't be more than ${formatMoney(gross)}` : '';
  const myMax = me?.permissions.includes('discount.any') ? 100 : me?.permissions.includes('discount.small') ? (currentSnapshot()?.staff.find((s) => s.id === me.user.id)?.max_discount_percent ?? 0) : 0;
  const run = async (close: () => void) => {
    if (tab === 'note') { await act('line.note', { lineId: line.id, note: note.trim() || null }, me!.user.id); toast('Note saved'); return close(); }
    if (tab === 'discount') {
      const a = pct > myMax ? await approve('discount.any', `Give ${Math.round(pct)}% off ${line.name}`) : { ok: true, approvedBy: undefined };
      if (!a.ok) return;
      await act('line.discount', dMode === 'percent' ? { lineId: line.id, percent: pct, reason: dWhy || undefined } : { lineId: line.id, amount: dNum, reason: dWhy || undefined }, me!.user.id, a.approvedBy);
      toast('Discount added'); return close();
    }
    const a = await approve('sale.void', `Void ${line.quantity} × ${line.name}`);
    if (!a.ok) return;
    await act('line.void', { lineId: line.id, reason: why.trim() }, me!.user.id, a.approvedBy);
    toast(`${line.name} voided`, 'warn'); close();
  };
  const blocker = tab === 'discount' ? (!dNum ? 'Enter the discount' : dErr) : tab === 'void' ? (why.trim().length < 2 ? 'Say why it is being voided' : '') : '';
  return (
    <Modal title={`${line.quantity} × ${line.name}`} sub={<>{formatMoney(gross)}{line.discount ? <span className="text-green-700"> · {ugx(line.discount)} off</span> : ''} · {order.table_label ?? order.receipt_no}</>} onClose={onClose}>
      {(close) => (<div className="space-y-4">
        <Seg label="What to do" value={tab} onChange={setTab} items={[['note', 'Note'], ['discount', 'Discount'], ['void', 'Void']]} />
        {tab === 'note' && <Field label="Note for the kitchen or bar" htmlFor="ln-n"><Input id="ln-n" autoFocus placeholder="e.g. No pepper, well done" value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
        {tab === 'discount' && (
          <div className="space-y-2 rounded-lg border border-orange-200 bg-white p-3">
            <div className="flex items-center gap-2">
              <Seg label="Discount type" className="flex-1" value={dMode} onChange={(v) => { setDMode(v); setDVal(''); }} items={[['percent', '%'], ['amount', 'UGX']]} />
              {dMode === 'percent'
                ? <Input aria-label="Discount" className="h-8 w-24" inputMode="decimal" placeholder="%" value={dVal} onChange={(e) => setDVal(e.target.value.replace(/[^\d.]/g, '').slice(0, 5))} />
                : <MoneyInput aria-label="Discount" className="h-8 w-28" placeholder="Amount" value={dVal} onChange={setDVal} />}
            </div>
            {dErr && <p className="text-xs text-red-600">{dErr}</p>}
            {!dErr && pct > myMax && <p className="text-xs text-amber-700">More than you can give alone. A manager will confirm with their PIN.</p>}
            <Input aria-label="Why" placeholder="Reason (optional), e.g. flat beer, wrong order" value={dWhy} onChange={(e) => setDWhy(e.target.value)} />
            {!!line.discount && <button type="button" className="text-xs font-medium text-red-600 hover:underline" onClick={async () => { await act('line.discount', { lineId: line.id, amount: 0 }, me!.user.id); toast('Discount removed'); close(); }}>Remove the current discount</button>}
          </div>
        )}
        {tab === 'void' && (<>
          <Notice tone="red">The item comes off the bill and goes back into stock. A manager confirms if you can't void.</Notice>
          <Field label="Reason for voiding" htmlFor="ln-v"><Input id="ln-v" aria-label="Reason for voiding" autoFocus placeholder="e.g. Ordered twice" value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
        </>)}
        <Footer hint={blocker}>
          <Btn onClick={close}>Cancel</Btn>
          <Btn variant={tab === 'void' ? 'danger' : 'primary'} disabled={!!blocker} onClick={() => void run(close)}>
            {tab === 'note' ? 'Save note' : tab === 'discount' ? 'Apply discount' : 'Void item'}
          </Btn>
        </Footer>
      </div>)}
    </Modal>
  );
}

/** An item not on the menu. */
export function CustomItemDialog({ onAdd, onClose }: { onAdd: (c: { name: string; unitPrice: number; quantity: number; station: string }) => void; onClose: () => void }) {
  const [f, setF] = useState({ name: '', price: '', qty: '1', station: 'none' });
  const ok = !!f.name.trim() && num(f.price) > 0;
  const submit = (e: FormEvent, close: () => void) => { e.preventDefault(); if (!ok) return; onAdd({ name: f.name.trim(), unitPrice: num(f.price), quantity: Math.max(1, Number(f.qty) || 1), station: f.station }); close(); };
  return (
    <Modal title="Add a custom charge" tone="orange" icon={<Tag />} sub="For something not on the menu: corkage, service, a cake. It's recorded in the activity log." onClose={onClose} width={440}>
      {(close) => (
        <form onSubmit={(e) => submit(e, close)} className="space-y-4">
          <Field label="What is it?" htmlFor="ci-n"><Input id="ci-n" placeholder="e.g. Corkage" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
          <div className="flex gap-3">
            <Field className="flex-[2]" label="Price each (UGX)" htmlFor="ci-p"><MoneyInput id="ci-p" value={f.price} onChange={(v) => setF({ ...f, price: v })} placeholder="0" /></Field>
            <Field className="flex-1" label="How many" htmlFor="ci-q"><Input id="ci-q" inputMode="numeric" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/\D/g, '') })} /></Field>
          </div>
          <Field label="Send a ticket to"><Seg label="Send a ticket to" value={f.station} onChange={(v) => setF({ ...f, station: v })} items={[['none', 'Nobody'], ['bar', 'Bar'], ['kitchen', 'Kitchen'], ['grill', 'Grill']]} /></Field>
          <Footer hint={!ok ? 'Enter a name and a price' : undefined}>
            <Btn onClick={close}>Cancel</Btn>
            <Btn type="submit" variant="primary" disabled={!ok}>Add{ok ? ` · ${formatMoney(num(f.price) * Math.max(1, Number(f.qty) || 1))}` : ''}</Btn>
          </Footer>
        </form>
      )}
    </Modal>
  );
}

/** Cancel the order, or mark it as a walk-out; both need the void permission or a manager. */
export function CloseBillDialog({ order, kind, onClose, onDone }: { order: Order; kind: 'cancel' | 'walkout'; onClose: () => void; onDone: () => void }) {
  const { me } = useMe();
  const approve = useApproval();
  const toast = useToast();
  const [why, setWhy] = useState('');
  const left = order.total - (order.paid ?? 0);
  const partPaid = kind === 'cancel' && (order.paid ?? 0) > 0;
  const blocker = partPaid ? 'Part of this bill is paid' : why.trim().length < 2 ? 'Give a reason' : '';
  return (
    <Modal title={kind === 'cancel' ? 'Cancel this order?' : 'Walked out without paying?'} tone="red" icon={kind === 'cancel' ? <XCircle /> : <Footprints />}
      sub={`${order.table_label ?? order.receipt_no} · ${order.waiter}`} onClose={onClose} width={460}>
      {(close) => (<div className="space-y-4">
        <Notice tone={kind === 'cancel' ? 'red' : 'amber'}>
          {kind === 'cancel'
            ? <>Everything on this bill is cancelled and goes back into stock.</>
            : <>The bill is closed with <strong className="tabular-nums">{formatMoney(left)}</strong> unpaid. It shows on End of Day and in Reports as a walk-out.</>}
        </Notice>
        {partPaid && <Notice tone="amber">Part of this bill is paid. Take the rest, or mark it as a walk-out.</Notice>}
        <Field label={kind === 'cancel' ? 'Reason for cancelling' : 'What happened?'} htmlFor="cb-w">
          <Input id="cb-w" value={why} onChange={(e) => setWhy(e.target.value)} placeholder={kind === 'cancel' ? 'e.g. Customer changed their mind' : 'e.g. Left while we were busy'} autoFocus />
        </Field>
        <Footer hint={blocker}>
          <Btn onClick={close}>Keep it</Btn>
          <Btn variant="danger" disabled={!!blocker} onClick={async () => {
            const a = await approve('sale.void', kind === 'cancel' ? `Cancel ${order.table_label ?? order.receipt_no}` : `Mark ${order.table_label ?? order.receipt_no} as a walk-out`);
            if (!a.ok) return;
            await act(kind === 'cancel' ? 'order.void' : 'order.walkout', { orderId: order.id, reason: why.trim() }, me!.user.id, a.approvedBy);
            toast(kind === 'cancel' ? 'Order cancelled' : 'Walk-out recorded', 'warn');
            close(); onDone();
          }}>{kind === 'cancel' ? 'Cancel order' : 'Record walk-out'}</Btn>
        </Footer>
      </div>)}
    </Modal>
  );
}

/** Link a table to a customer's deposit, so its drinks are paid from the deposit first. */
export function LinkDepositDialog({ order, onClose }: { order: Order; onClose: () => void }) {
  const { me } = useMe();
  const snap = useTill().snap!;
  const toast = useToast();
  const [q, setQ] = useState('');
  const list = (snap.deposits ?? []).filter((d) => !q || `${d.customer_name} ${d.phone ?? ''} ${d.purpose ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  const current = order.deposit_id ? snap.deposits?.find((d) => d.id === order.deposit_id) : undefined;
  const link = async (depositId: string | null, close: () => void) => {
    await act('order.deposit', { orderId: order.id, depositId }, me!.user.id);
    toast(depositId ? `Linked to ${snap.deposits?.find((d) => d.id === depositId)?.customer_name}'s deposit` : 'Unlinked from the deposit');
    close();
  };
  return (
    <Modal title="Pay from a deposit" tone="orange" icon={<Wallet />} sub={`${order.table_label ?? order.receipt_no} · its drinks will be paid from the deposit first`} onClose={onClose} width={520}>
      {(close) => (<div className="space-y-4">
        {current && <Notice tone="green">Linked to <strong>{current.customer_name}</strong>'s deposit · {ugx(current.balance)} left. <button type="button" className="ml-1 font-semibold text-red-700 hover:underline" onClick={() => void link(null, close)}>Unlink</button></Notice>}
        <Input aria-label="Search deposits" placeholder="Customer, phone or event" value={q} onChange={(e) => setQ(e.target.value)} />
        {!list.length ? <Notice tone="amber">No open deposits{q ? ' match' : ''}. Take a new one on the Deposits page (it needs the internet).</Notice> : (
          <ul className="max-h-72 space-y-1.5 overflow-auto">
            {list.map((d) => (
              <li key={d.id}>
                <button type="button" disabled={d.id === order.deposit_id} onClick={() => void link(d.id, close)}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl border-2 px-3 py-2.5 text-left transition ${d.id === order.deposit_id ? 'border-orange-600 bg-orange-50' : 'border-gray-200 bg-white hover:border-orange-300'}`}>
                  <span><span className="block font-semibold">{d.customer_name}</span><span className="block text-xs text-stone-500">{[d.purpose, d.phone].filter(Boolean).join(' · ') || 'Deposit'}</span></span>
                  <span className={`font-bold tabular-nums ${d.balance > 0 ? 'text-green-700' : 'text-stone-400'}`}>{ugx(d.balance)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <Footer><Btn onClick={close}>Close</Btn></Footer>
      </div>)}
    </Modal>
  );
}

export const remaining = (o: Order) => o.total - (o.paid ?? 0);
export const linesTotal = (lines: Line[]) => previewTotal(lines.filter((l) => !l.voided).map((l) => ({ unitPrice: l.unit_price, quantity: l.quantity, discount: l.discount ?? 0 })));
export { settle };
