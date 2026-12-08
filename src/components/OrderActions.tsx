/** The quick actions on an open bill: move, merge, split, item note/discount/void, custom item, cancel, walk-out. */
import { useState, type FormEvent } from 'react';
import { formatMoney, settle, uuidv7, type Tender } from '../shared';
import { useMe } from '../lib/me';
import { act, currentSnapshot, previewTotal, useTill, type Line, type Order } from '../lib/till';
import { useApproval } from './Approval';
import { Modal, useToast } from './ui';

const ugx = (n: number) => n.toLocaleString('en-US');
const METHODS: [Tender['method'], string][] = [['cash', 'Cash'], ['mtn', 'MTN MoMo'], ['airtel', 'Airtel Money'], ['card', 'Card'], ['bank', 'Bank']];
export const tableLabel = (t: { name: string; colour: string | null }) => [t.name, t.colour].filter(Boolean).join(' ');
const amountInput = (v: string) => (v.replace(/\D/g, '') ? Number(v.replace(/\D/g, '')).toLocaleString('en-US') : '');
const num = (v: string) => Number(v.replace(/\D/g, '') || 0);

/** Change table or waiter (Bampadde's "Move a table or change waiter"). */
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
  const save = async (close: () => void) => {
    const data: Record<string, unknown> = { orderId: order.id, reason: reason || undefined };
    if (tableId !== order.table_id || label !== (order.table_label ?? '')) { data.tableId = tableId; data.tableLabel = label || null; }
    if (waiter !== order.waiter_id) data.waiterId = waiter;
    await act('order.move', data, me!.user.id);
    toast(`Moved to ${label || 'no table'}${waiter !== order.waiter_id ? ` · ${waiters.find((w) => w.id === waiter)?.name}` : ''}`);
    close();
  };
  return (
    <Modal title="Change table or waiter" onClose={onClose} width={640}>
      {(close) => (<>
        <p style={{ margin: '0 0 10px', fontSize: 14, color: '#6b6878' }}>{order.table_label ?? order.receipt_no} · {order.waiter} · {formatMoney(order.total)}</p>
        <p className="lbl" style={{ marginTop: 0 }}>Move to table</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(84px, 1fr))', gap: 6, maxHeight: 220, overflow: 'auto' }}>
          {snap.tables.map((t) => {
            const on = tableId === t.id, other = busy.get(t.id);
            return <button key={t.id} onClick={() => { setTableId(t.id); setLabel(tableLabel(t)); }} className={on ? 'chip on' : 'chip'} style={{ height: 48, background: on ? undefined : other ? '#fff1e8' : undefined }}>
              {tableLabel(t)}{other && <span style={{ display: 'block', fontSize: 10, fontWeight: 600, color: on ? '#fff' : '#c2410c' }}>open bill</span>}</button>;
          })}
        </div>
        {tableId && busy.get(tableId) && <p style={{ margin: '8px 0 0', fontSize: 13, color: '#92400e' }}>That table has its own bill. To put them together, use Merge tables instead.</p>}
        <p className="lbl">Waiter</p>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{waiters.map((w) => <button key={w.id} className={waiter === w.id ? 'chip on' : 'chip'} onClick={() => setWaiter(w.id)}>{w.name}</button>)}</div>
        <label className="lbl" htmlFor="mv-r">Reason (optional)</label>
        <input id="mv-r" className="field" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Moved inside, rain" />
        <button className="btn-ink" style={{ marginTop: 18 }} onClick={() => void save(close)} disabled={tableId === order.table_id && waiter === order.waiter_id}>Save</button>
      </>)}
    </Modal>
  );
}

/** Put several tables on one bill (Bampadde's "Merge Tables"). */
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
    <Modal title="Merge tables" onClose={onClose} width={600}>
      {(close) => list.length < 2 ? <p style={{ fontSize: 14 }}>Not enough open tables to merge.</p> : (<>
        <p style={{ margin: '0 0 10px', fontSize: 14, color: '#6b6878' }}>Choose the tables to put together, then which one keeps the bill.</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 300, overflow: 'auto' }}>
          {list.map((o) => {
            const on = picked.includes(o.id);
            return (
              <div key={o.id} className="row-hover" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 14, border: on ? '1.5px solid #16141f' : '1px solid rgba(22,20,31,.08)', background: '#fff' }}>
                <input type="checkbox" checked={on} onChange={() => toggle(o.id)} aria-label={`Merge ${o.table_label ?? o.receipt_no}`} style={{ width: 18, height: 18, accentColor: '#16141f' }} />
                <div style={{ flex: 1 }}><strong>{o.table_label ?? o.receipt_no}</strong><div style={{ fontSize: 12, color: '#6b6878' }}>{o.waiter} · {o.lines.filter((l) => !l.voided).length} items</div></div>
                <span className="num" style={{ fontWeight: 700 }}>{ugx(o.total)}</span>
                {on && <button className={master === o.id ? 'chip on' : 'chip'} onClick={() => setMaster(o.id)} style={{ height: 30 }}>{master === o.id ? 'Keeps the bill' : 'Keep this'}</button>}
              </div>
            );
          })}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 14, fontSize: 15, fontWeight: 700 }}><span>Combined total</span><span className="num">{formatMoney(sel.reduce((a, o) => a + o.total, 0))}</span></div>
        <button className="btn-ink" style={{ marginTop: 14 }} disabled={sel.length < 2 || !master} onClick={() => void merge(close)}>{sel.length < 2 ? 'Choose at least two tables' : `Merge ${sel.length} tables`}</button>
      </>)}
    </Modal>
  );
}

/** Pay a bill person by person (Bampadde's "Split bill"). */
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
  const [err, setErr] = useState<string | null>(null);
  if (!o) return <Modal title="Split the bill" onClose={onClose}>{(close) => <><p style={{ fontSize: 15, fontWeight: 700, color: '#15803d' }}>Table fully paid.</p><button className="btn-ink" onClick={() => { close(); onFullyPaid(); }}>Done</button></>}</Modal>;
  const left = o.total - (o.paid ?? 0);
  const live = o.lines.filter((l) => !l.voided);
  const ratio = o.lines.reduce((a, l) => a + (l.voided ? 0 : l.unit_price * l.quantity - (l.discount ?? 0)), 0) ? o.total / o.lines.reduce((a, l) => a + (l.voided ? 0 : l.unit_price * l.quantity - (l.discount ?? 0)), 0) : 1;
  const itemsShare = Math.round(live.reduce((a, l) => a + (qty[l.id] ?? 0) * (l.unit_price - (l.discount ?? 0) / l.quantity), 0) * ratio);
  const share = Math.min(left, mode === 'rest' ? left : mode === 'amount' ? num(amount) : itemsShare);
  const cash = method === 'cash' ? Math.max(share, num(received)) : share;
  const take = async () => {
    setErr(null);
    if (share <= 0) return setErr('Choose what this person is paying for');
    if (method !== 'cash' && !ref.trim()) return setErr('Enter the transaction ID');
    await act('order.part', { orderId: o.id, label: name.trim() || null, tenders: [{ id: uuidv7(), method, amount: method === 'cash' ? cash : share, reference: method === 'cash' ? null : ref.trim() }] }, me!.user.id);
    setDone((d) => [...d, { name: name.trim() || `Person ${d.length + 1}`, amount: share }]);
    if (method === 'cash' && cash > share) toast(`Change: ${formatMoney(cash - share)}`);
    setName(''); setQty({}); setAmount(''); setReceived(''); setRef(''); setMode('items');
    if (share >= left) { toast('Table fully paid'); onFullyPaid(); }
  };
  return (
    <Modal title={`Split the bill · ${o.table_label ?? o.receipt_no}`} onClose={onClose} width={620}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 14 }}>
        {[['Total bill', o.total], ['Already paid', o.paid ?? 0], ['Still owed', left]].map(([l, v]) => (
          <div key={l as string} style={{ padding: 10, borderRadius: 12, background: 'rgba(22,20,31,.04)' }}><div style={{ fontSize: 12, color: '#6b6878' }}>{l}</div><div className="num" style={{ fontWeight: 800 }}>{ugx(v as number)}</div></div>
        ))}
      </div>
      {done.length > 0 && <p style={{ margin: '0 0 10px', fontSize: 13, color: '#15803d' }}>Paid now: {done.map((d) => `${d.name} ${ugx(d.amount)}`).join(' · ')}</p>}
      <label className="lbl" htmlFor="sp-n" style={{ marginTop: 0 }}>Who is paying</label>
      <input id="sp-n" className="field" placeholder="Their name (optional), helps if they ask later" value={name} onChange={(e) => setName(e.target.value)} />
      <div style={{ display: 'flex', gap: 6, margin: '14px 0 8px' }}>
        {([['items', 'Their items'], ['amount', 'An amount'], ['rest', 'Everything left']] as const).map(([m, l]) => <button key={m} className={mode === m ? 'chip on' : 'chip'} onClick={() => setMode(m)}>{l}</button>)}
      </div>
      {mode === 'items' && live.map((l) => {
        const n = qty[l.id] ?? 0;
        return (
          <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderTop: '1px solid rgba(22,20,31,.06)' }}>
            <span style={{ flex: 1, fontSize: 14 }}>{l.name} <span style={{ color: '#8a8799' }}>× {l.quantity}</span></span>
            <span className="num" style={{ fontSize: 13, color: '#6b6878', width: 70, textAlign: 'right' }}>{ugx(Math.round(l.unit_price - (l.discount ?? 0) / l.quantity))}</span>
            <button className="qty-btn" aria-label="One less" disabled={!n} onClick={() => setQty({ ...qty, [l.id]: n - 1 })}>−</button>
            <span className="num" style={{ width: 20, textAlign: 'center', fontWeight: 700 }}>{n}</span>
            <button className="qty-btn" aria-label="One more" disabled={n >= l.quantity} onClick={() => setQty({ ...qty, [l.id]: n + 1 })}>+</button>
          </div>
        );
      })}
      {mode === 'amount' && <input aria-label="Amount" className="field num" inputMode="numeric" placeholder="Amount" value={amount} onChange={(e) => setAmount(amountInput(e.target.value))} />}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 14 }}>
        {METHODS.filter(([m]) => !snap.settings?.payments || snap.settings.payments.methods.includes(m)).map(([m, l]) => <button key={m} className={method === m ? 'chip on' : 'chip'} onClick={() => setMethod(m)}>{l}</button>)}
      </div>
      {method === 'cash'
        ? <input aria-label="Cash received" className="field num" style={{ marginTop: 10 }} inputMode="numeric" placeholder="Cash received (optional, to work out change)" value={received} onChange={(e) => setReceived(amountInput(e.target.value))} />
        : <input aria-label="Transaction ID" className="field" style={{ marginTop: 10 }} placeholder="Transaction ID" value={ref} onChange={(e) => setRef(e.target.value)} />}
      {err && <div className="err">{err}</div>}
      <button className="btn-ink" style={{ marginTop: 16 }} disabled={share <= 0} onClick={() => void take()}>
        {share > 0 ? `Take ${formatMoney(share)}${method === 'cash' && cash > share ? ` · change ${ugx(cash - share)}` : ''}` : 'Choose what they pay for'}
      </button>
    </Modal>
  );
}

/** A sent item: add a note, give a discount, or void it. */
export function LineDialog({ line, order, onClose }: { line: Line; order: Order; onClose: () => void }) {
  const { me } = useMe();
  const approve = useApproval();
  const toast = useToast();
  const [note, setNote] = useState(line.note ?? '');
  const [dMode, setDMode] = useState<'percent' | 'amount'>('percent');
  const [dVal, setDVal] = useState('');
  const [dWhy, setDWhy] = useState('');
  const [why, setWhy] = useState('');
  const gross = line.unit_price * line.quantity;
  const pct = dMode === 'percent' ? Math.min(100, Number(dVal || 0)) : gross ? (num(dVal) / gross) * 100 : 0;
  const myMax = me?.permissions.includes('discount.any') ? 100 : me?.permissions.includes('discount.small') ? (currentSnapshot()?.staff.find((s) => s.id === me.user.id)?.max_discount_percent ?? 0) : 0;
  return (
    <Modal title={`${line.quantity} × ${line.name}`} onClose={onClose}>
      {(close) => (<>
        <p style={{ margin: 0, fontSize: 14, color: '#6b6878' }}>{formatMoney(gross)}{line.discount ? ` · ${ugx(line.discount)} off` : ''} · {order.table_label ?? order.receipt_no}</p>
        <label className="lbl" htmlFor="ln-n">Note for the kitchen or bar</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input id="ln-n" className="field" placeholder="e.g. No pepper, well done" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn-outline" style={{ height: 50 }} onClick={async () => { await act('line.note', { lineId: line.id, note: note.trim() || null }, me!.user.id); toast('Note saved'); close(); }}>Save</button>
        </div>
        <p className="lbl">Discount this item</p>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div style={{ display: 'flex', gap: 4 }}>{(['percent', 'amount'] as const).map((m) => <button key={m} className={dMode === m ? 'chip on' : 'chip'} onClick={() => { setDMode(m); setDVal(''); }}>{m === 'percent' ? '%' : 'UGX'}</button>)}</div>
          <input aria-label="Discount" className="field num" inputMode="numeric" value={dVal} onChange={(e) => setDVal(dMode === 'percent' ? e.target.value.replace(/[^\d.]/g, '').slice(0, 5) : amountInput(e.target.value))} placeholder={dMode === 'percent' ? 'e.g. 10' : 'e.g. 2,000'} />
        </div>
        <input aria-label="Why" className="field" style={{ marginTop: 8 }} placeholder="Why (optional)" value={dWhy} onChange={(e) => setDWhy(e.target.value)} />
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button className="btn-outline" style={{ flex: 1 }} disabled={!dVal} onClick={async () => {
            const a = pct > myMax ? await approve('discount.any', `Give ${Math.round(pct)}% off ${line.name}`) : { ok: true };
            if (!a.ok) return;
            await act('line.discount', dMode === 'percent' ? { lineId: line.id, percent: pct, reason: dWhy || undefined } : { lineId: line.id, amount: num(dVal), reason: dWhy || undefined }, me!.user.id, a.approvedBy);
            toast('Discount added'); close();
          }}>Give discount</button>
          {!!line.discount && <button className="btn-outline" onClick={async () => { await act('line.discount', { lineId: line.id, amount: 0 }, me!.user.id); toast('Discount removed'); close(); }}>Remove discount</button>}
        </div>
        <p className="lbl">Void this item</p>
        <div style={{ display: 'flex', gap: 8 }}>
          <input aria-label="Reason for voiding" className="field" placeholder="Why? e.g. Ordered twice" value={why} onChange={(e) => setWhy(e.target.value)} />
          <button className="btn-outline" style={{ height: 50, color: '#b91c1c' }} disabled={why.trim().length < 2} onClick={async () => {
            const a = await approve('sale.void', `Void ${line.quantity} × ${line.name}`);
            if (!a.ok) return;
            await act('line.void', { lineId: line.id, reason: why.trim() }, me!.user.id, a.approvedBy);
            toast(`${line.name} voided`); close();
          }}>Void</button>
        </div>
      </>)}
    </Modal>
  );
}

/** An item not on the menu (Bampadde's "Add Custom Item"). */
export function CustomItemDialog({ onAdd, onClose }: { onAdd: (c: { name: string; unitPrice: number; quantity: number; station: string }) => void; onClose: () => void }) {
  const [f, setF] = useState({ name: '', price: '', qty: '1', station: 'none' });
  const submit = (e: FormEvent, close: () => void) => { e.preventDefault(); if (!f.name.trim() || num(f.price) <= 0) return; onAdd({ name: f.name.trim(), unitPrice: num(f.price), quantity: Math.max(1, Number(f.qty) || 1), station: f.station }); close(); };
  return (
    <Modal title="Custom item" onClose={onClose} width={440}>
      {(close) => (
        <form onSubmit={(e) => submit(e, close)}>
          <p style={{ margin: 0, fontSize: 14, color: '#6b6878' }}>For something not on the menu. It's recorded in the activity log.</p>
          <label className="lbl" htmlFor="ci-n">What is it?</label><input id="ci-n" className="field" placeholder="e.g. Corkage, Birthday cake" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 2 }}><label className="lbl" htmlFor="ci-p">Price each (UGX)</label><input id="ci-p" className="field num" inputMode="numeric" value={f.price} onChange={(e) => setF({ ...f, price: amountInput(e.target.value) })} /></div>
            <div style={{ flex: 1 }}><label className="lbl" htmlFor="ci-q">How many</label><input id="ci-q" className="field num" inputMode="numeric" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/\D/g, '') })} /></div>
          </div>
          <p className="lbl">Send a ticket to</p>
          <div style={{ display: 'flex', gap: 6 }}>{[['none', 'Nobody'], ['bar', 'Bar'], ['kitchen', 'Kitchen'], ['grill', 'Grill']].map(([v, l]) => <button type="button" key={v} className={f.station === v ? 'chip on' : 'chip'} onClick={() => setF({ ...f, station: v! })}>{l}</button>)}</div>
          <button className="btn-ink" style={{ marginTop: 18 }} disabled={!f.name.trim() || num(f.price) <= 0}>Add {f.price && `· ${formatMoney(num(f.price) * Math.max(1, Number(f.qty) || 1))}`}</button>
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
  return (
    <Modal title={kind === 'cancel' ? 'Cancel this order?' : 'Walked out without paying?'} onClose={onClose} width={460}>
      {(close) => (<>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: '#55526a' }}>
          {kind === 'cancel'
            ? <>All items on {order.table_label ?? order.receipt_no} are cancelled and go back into stock.</>
            : <>{order.table_label ?? order.receipt_no} is closed with <strong className="num">{formatMoney(left)}</strong> unpaid. It shows on End of Day and in Reports as a walk-out.</>}
        </p>
        {kind === 'cancel' && (order.paid ?? 0) > 0 && <div className="err">Part of this bill is paid. Take the rest, or mark it as a walk-out.</div>}
        <label className="lbl" htmlFor="cb-w">{kind === 'cancel' ? 'Reason for cancelling' : 'What happened?'}</label>
        <input id="cb-w" className="field" value={why} onChange={(e) => setWhy(e.target.value)} placeholder={kind === 'cancel' ? 'e.g. Customer changed their mind' : 'e.g. Left while we were busy'} autoFocus />
        <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
          <button className="btn-outline" style={{ flex: 1, height: 50 }} onClick={close}>Keep it</button>
          <button className="btn-ink" style={{ flex: 2, background: '#b91c1c' }} disabled={why.trim().length < 2 || (kind === 'cancel' && (order.paid ?? 0) > 0)} onClick={async () => {
            const a = await approve('sale.void', kind === 'cancel' ? `Cancel ${order.table_label ?? order.receipt_no}` : `Mark ${order.table_label ?? order.receipt_no} as a walk-out`);
            if (!a.ok) return;
            await act(kind === 'cancel' ? 'order.void' : 'order.walkout', { orderId: order.id, reason: why.trim() }, me!.user.id, a.approvedBy);
            toast(kind === 'cancel' ? 'Order cancelled' : 'Walk-out recorded', 'warn');
            close(); onDone();
          }}>{kind === 'cancel' ? 'Cancel order' : 'Confirm walk-out'}</button>
        </div>
      </>)}
    </Modal>
  );
}

export const remaining = (o: Order) => o.total - (o.paid ?? 0);
export const linesTotal = (lines: Line[]) => previewTotal(lines.filter((l) => !l.voided).map((l) => ({ unitPrice: l.unit_price, quantity: l.quantity, discount: l.discount ?? 0 })));
export { settle };
