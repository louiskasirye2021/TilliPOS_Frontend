import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { formatMoney, settle, uuidv7, type Tender } from '../shared';
import { api, store } from '../lib/api';
import { can, useMe } from '../lib/me';
import { act, currentSnapshot as tillSnap, nextReceiptNo, previewTotal, sync, useTill, useTillSync, type Order, type Product, type Table } from '../lib/till';
import { Card, PageHero } from '../components/AppShell';
import { Icon } from '../components/Icon';
import { useToast } from '../components/ui';
import { PrintPortal, ReceiptPaper, receiptFrom, recentReceipts, saveReceipt, type ReceiptData } from '../components/Receipt';

const ugx = (n: number) => formatMoney(n).replace('UGX ', '');
const fmtDay = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const since = (iso: string) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60}`; };

export function SyncPill() {
  const t = useTill();
  const tone = !t.online ? ['#fef3c7', '#92400e', '#f59e0b', 'Offline'] : t.pending ? ['rgba(255,255,255,.1)', '#fff', '#fbbf24', 'Sending'] : ['rgba(255,255,255,.1)', '#fff', '#34d399', 'Online'];
  return (
    <button onClick={() => void sync()} title={t.lastSync ? `Last synced ${new Date(t.lastSync).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : 'Not synced yet'}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 8, height: 36, padding: '0 12px', borderRadius: 999, border: '1px solid rgba(255,255,255,.12)', background: tone[0], color: tone[1], fontSize: 13, fontWeight: 600 }}>
      <span style={{ width: 8, height: 8, borderRadius: '50%', background: tone[2] }} />{tone[3]}{t.pending ? ` · ${t.pending} to send` : ''}
    </button>
  );
}

function NeedsTill() {
  const { me } = useMe();
  return (<>
    <PageHero title="Point of Sale" sub="Selling happens on a till" />
    <Card><p style={{ margin: 0, fontSize: 14, color: '#6b6878' }}>This device isn't a till yet. {can(me, 'settings.manage') ? <>Set it up in <Link to="/app/admin" style={{ fontWeight: 600 }}>Admin → Tills</Link>.</> : 'Ask the owner or a manager to set it up.'}</p></Card>
  </>);
}

function OpenDay() {
  const { me } = useMe();
  const [float, setFloat] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const t = useTill();
  const go = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api('/days/open', { body: { branchId: t.snap?.branch.id, startingFloat: Number(float.replace(/\D/g, '') || 0) } }); window.dispatchEvent(new Event('tilli:day')); await sync(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (<>
    <PageHero title="Point of Sale" sub={t.snap?.branch.name}><SyncPill /></PageHero>
    <Card title="Open the day">
      {can(me, 'day.end') ? (
        <form onSubmit={go} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', maxWidth: 520 }}>
          <div style={{ flex: '1 1 220px' }}><label className="lbl" htmlFor="float" style={{ marginTop: 0 }}>Starting float in the drawer (UGX)</label>
            <input id="float" className="field num" inputMode="numeric" value={float} onChange={(e) => setFloat(e.target.value.replace(/[^\d,]/g, ''))} placeholder="100,000" required /></div>
          <button className="btn-ink" style={{ width: 'auto', padding: '0 22px', height: 50 }} disabled={busy}>{busy ? 'Opening…' : 'Open day'}</button>
        </form>
      ) : <p style={{ margin: 0, fontSize: 14, color: '#6b6878' }}>No day is open at this branch. Ask a cashier or manager to open it.</p>}
      {err && <div className="err">{err}</div>}
      {!t.online && <p style={{ margin: '12px 0 0', fontSize: 13, color: '#92400e' }}>Opening a day needs the internet once. After that the till keeps selling offline.</p>}
    </Card>
  </>);
}

function TablePicker({ tables, orders, onPick, onClose }: { tables: Table[]; orders: Order[]; onPick: (t: Table | null, label: string) => void; onClose: () => void }) {
  const [other, setOther] = useState('');
  const busy = new Set(orders.map((o) => o.table_id));
  const areas = [...new Set(tables.map((t) => t.area ?? ''))];
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Choose a table" style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'grid', placeItems: 'center', padding: 16 }}>
      <div onClick={onClose} className="modal-backdrop" style={{ position: 'absolute', inset: 0, background: 'rgba(22,20,31,.38)', backdropFilter: 'blur(2px)' }} />
      <div className="glass-strong modal-panel" style={{ position: 'relative', width: '100%', maxWidth: 640, maxHeight: '85dvh', overflow: 'auto', borderRadius: 24, padding: 22 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Which table?</h3>
          <button onClick={onClose} aria-label="Close" style={{ border: 'none', background: 'none' }}><Icon name="x" size={20} /></button>
        </div>
        {areas.map((a) => (
          <div key={a} style={{ marginTop: 14 }}>
            {a && <p className="nav-group" style={{ color: '#8a8799', padding: 0 }}>{a}</p>}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: 8 }}>
              {tables.filter((t) => (t.area ?? '') === a).map((t) => {
                const label = [t.name, t.colour].filter(Boolean).join(' ');
                return <button key={t.id} onClick={() => onPick(t, label)} style={{ height: 56, borderRadius: 14, border: '1px solid rgba(22,20,31,.1)', background: busy.has(t.id) ? '#fff1e8' : 'rgba(255,255,255,.9)', fontSize: 15, fontWeight: 700, color: '#16141f' }}>
                  {label}{busy.has(t.id) && <span style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#c2410c' }}>open bill</span>}
                </button>;
              })}
            </div>
          </div>
        ))}
        <form onSubmit={(e) => { e.preventDefault(); if (other.trim()) onPick(null, other.trim()); }} style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <input className="field" placeholder="No table: Takeaway, Bar, a name…" value={other} onChange={(e) => setOther(e.target.value)} />
          <button className="btn-ink" style={{ width: 'auto', padding: '0 18px', height: 50 }}>Use</button>
        </form>
      </div>
    </div>
  );
}

type Draft = { productId: string; quantity: number };

function PaySheet({ order, onClose, userId }: { order: Order; onClose: (receipt: ReceiptData | null) => void; userId: string }) {
  const { me } = useMe();
  const [discount, setDiscount] = useState(0);
  const [rows, setRows] = useState<{ id: string; method: Tender['method']; amount: string; reference: string }[]>([{ id: uuidv7(), method: 'cash', amount: '', reference: '' }]);
  const [customer, setCustomer] = useState(order.customer_name ?? '');
  const [err, setErr] = useState<string | null>(null);
  const lines = order.lines.filter((l) => !l.voided).map((l) => ({ unitPrice: l.unit_price, quantity: l.quantity }));
  const due = previewTotal(lines, discount);
  const mine = useTill().snap?.staff.find((x) => x.id === userId);
  const maxPct = can(me, 'discount.any') ? 100 : can(me, 'discount.small') ? (mine?.max_discount_percent ?? 0) : 0;
  const tenders = rows.filter((r) => Number(r.amount.replace(/\D/g, '')) > 0).map((r) => ({ ...r, amount: Number(r.amount.replace(/\D/g, '')) }));
  let check: { applied: number[]; change: number } | null = null; let problem: string | null = null;
  try { check = settle(due, tenders); } catch (e) { problem = (e as Error).message; }
  const credit = tenders.some((t) => t.method === 'credit');
  const ps = useTill().snap?.settings?.payments;
  const METHODS = ([['cash', 'Cash'], ['mtn', 'MTN MoMo'], ['airtel', 'Airtel Money'], ['card', 'Card'], ['bank', 'Bank'], ['credit', 'Credit']] as [Tender['method'], string][])
    .filter(([m]) => !ps || ps.methods.includes(m));
  const needRef = ps?.requireReference !== false;
  const missingRef = needRef && tenders.some((t) => ['mtn', 'airtel', 'card', 'bank'].includes(t.method) && !t.reference.trim());

  const confirm = async () => {
    if (!check) return;
    if (credit && !customer.trim()) { setErr('A credit sale needs the customer\'s name'); return; }
    if (missingRef) { setErr('Enter the transaction ID for Mobile Money, card and bank payments'); return; }
    // The receipt is made from the till's own copy before the bill leaves the open list, so it prints offline too.
    const snap = tillSnap();
    const payments = tenders.map((t, i) => ({ method: t.method, tendered: t.amount, amount: check!.applied[i]!, reference: t.reference || null }));
    const receipt = snap ? receiptFrom(snap, order, { kind: 'receipt', discountPercent: discount, payments, change: check.change, cashier: snap.staff.find((x) => x.id === userId)?.name ?? null }) : null;
    await act('order.pay', { orderId: order.id, discountPercent: discount, customerName: customer.trim() || null, tenders: tenders.map((t) => ({ id: t.id, method: t.method, amount: t.amount, reference: t.reference || null })) }, userId);
    if (receipt) await saveReceipt(receipt);
    onClose(receipt);
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Pay" style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'grid', placeItems: 'center', padding: 16 }}>
      <div onClick={() => onClose(null)} className="modal-backdrop" style={{ position: 'absolute', inset: 0, background: 'rgba(22,20,31,.38)', backdropFilter: 'blur(2px)' }} />
      <div className="glass-strong modal-panel" style={{ position: 'relative', width: '100%', maxWidth: 520, maxHeight: '90dvh', overflow: 'auto', borderRadius: 24, padding: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <div><p style={{ margin: 0, fontSize: 13, color: '#6b6878' }}>{order.table_label ?? 'No table'} · {order.receipt_no}</p>
            <p className="num" style={{ margin: '2px 0 0', fontSize: 34, fontWeight: 800, letterSpacing: '-0.03em' }}>{formatMoney(due)}</p></div>
          <button onClick={() => onClose(null)} aria-label="Close" style={{ border: 'none', background: 'none' }}><Icon name="x" size={20} /></button>
        </div>
        {maxPct > 0 && (
          <div style={{ display: 'flex', gap: 6, marginTop: 14, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 13, fontWeight: 600, marginRight: 4 }}>Discount</span>
            {[0, 5, 10, 15, 20].filter((p) => p <= maxPct).map((p) => (
              <button key={p} onClick={() => setDiscount(p)} style={{ height: 32, padding: '0 12px', borderRadius: 10, border: discount === p ? '1.5px solid #16141f' : '1px solid rgba(22,20,31,.12)', background: discount === p ? '#16141f' : '#fff', color: discount === p ? '#fff' : '#16141f', fontSize: 13, fontWeight: 600 }}>{p ? `${p}%` : 'None'}</button>
            ))}
          </div>
        )}
        {rows.map((r, i) => (
          <div key={r.id} style={{ marginTop: 14, padding: 12, borderRadius: 16, background: 'rgba(22,20,31,.04)' }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {METHODS.map(([m, label]) => (
                <button key={m} onClick={() => setRows(rows.map((x, j) => (j === i ? { ...x, method: m } : x)))} style={{ height: 34, padding: '0 12px', borderRadius: 10, border: r.method === m ? '1.5px solid #16141f' : '1px solid rgba(22,20,31,.1)', background: r.method === m ? '#16141f' : '#fff', color: r.method === m ? '#fff' : '#16141f', fontSize: 13, fontWeight: 600 }}>{label}</button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <input className="field num" aria-label="Amount" inputMode="numeric" placeholder={ugx(Math.max(0, due - tenders.filter((t) => t.id !== r.id).reduce((a, t) => a + t.amount, 0)))} value={r.amount}
                onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value.replace(/[^\d]/g, '') ? Number(e.target.value.replace(/[^\d]/g, '')).toLocaleString('en-US') : '' } : x)))} />
              {r.method !== 'cash' && r.method !== 'credit' && <input className="field" aria-label="Reference" placeholder="Transaction ID" value={r.reference} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, reference: e.target.value } : x)))} />}
              <button onClick={() => setRows(rows.map((x, j) => (j === i ? { ...x, amount: Math.max(0, due - tenders.filter((t) => t.id !== r.id).reduce((a, t) => a + t.amount, 0)).toLocaleString('en-US') } : x)))}
                style={{ flex: 'none', height: 50, padding: '0 12px', borderRadius: 14, border: '1px solid rgba(22,20,31,.12)', background: '#fff', fontSize: 13, fontWeight: 600 }}>Exact</button>
            </div>
          </div>
        ))}
        <button onClick={() => setRows([...rows, { id: uuidv7(), method: 'mtn', amount: '', reference: '' }])} style={{ marginTop: 10, border: 'none', background: 'none', fontSize: 14, fontWeight: 600, color: '#c2410c' }}>+ Split the payment</button>
        {credit && <><label className="lbl" htmlFor="cust">Customer name (credit)</label><input id="cust" className="field" value={customer} onChange={(e) => setCustomer(e.target.value)} /></>}
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 16, fontSize: 16, fontWeight: 700 }}>
          <span>{check ? 'Change' : 'Still to pay'}</span>
          <span className="num" style={{ color: check && check.change > 0 ? '#15803d' : '#16141f' }}>{check ? formatMoney(check.change) : formatMoney(Math.max(0, due - tenders.reduce((a, t) => a + t.amount, 0)))}</span>
        </div>
        {(err || (problem && tenders.length > 0 && !/cover/.test(problem))) && <div className="err">{err ?? problem}</div>}
        <button className="btn-ink" style={{ marginTop: 16 }} disabled={!check} onClick={confirm}>Confirm payment</button>
      </div>
    </div>
  );
}

export function Pos() {
  const { me } = useMe();
  const device = useMemo(() => store.device, []);
  useTillSync(!!device);
  const t = useTill();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [cat, setCat] = useState<string>('all');
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState<Draft[]>([]);
  const [target, setTarget] = useState<{ orderId?: string; tableId: string | null; label: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const [paying, setPaying] = useState<string | null>(null);
  const toast = useToast();
  const setFlash = (m: string | null) => { if (m) toast(m); };
  const [showReceipt, setShowReceipt] = useState<ReceiptData | null>(null);
  const [printing, setPrinting] = useState<ReceiptData | null>(null);
  const [history, setHistory] = useState<ReceiptData[] | null>(null);
  const snap = t.snap;

  // ?order=… opens an existing bill (from the Waiting List).
  useEffect(() => {
    const id = params.get('order');
    const o = id && snap?.orders.find((x) => x.id === id);
    if (o) { setTarget({ orderId: o.id, tableId: o.table_id, label: o.table_label ?? o.receipt_no }); setParams({}, { replace: true }); }
  }, [params, snap, setParams]);

  if (!device) return <NeedsTill />;
  if (!snap) return (<><PageHero title="Point of Sale" sub="Loading the till…"><SyncPill /></PageHero><Card><div className="skeleton" style={{ height: 200 }} /></Card></>);
  if (!snap.day) return <OpenDay />;
  if (!me) return null;

  const products = snap.products.filter((p) => (cat === 'all' || p.category_id === cat) && (!q || p.name.toLowerCase().includes(q.replace(/^\d+\s*[x×]?\s*/i, '').toLowerCase())));
  const order = target?.orderId ? snap.orders.find((o) => o.id === target.orderId) : undefined;
  const byId = (id: string) => snap.products.find((p) => p.id === id)!;
  const add = (p: Product, n = 1) => setDraft((d) => { const x = d.find((l) => l.productId === p.id); return x ? d.map((l) => (l === x ? { ...l, quantity: l.quantity + n } : l)) : [...d, { productId: p.id, quantity: n }]; });
  const roundTotal = previewTotal(draft.map((l) => ({ unitPrice: byId(l.productId).price, quantity: l.quantity })));
  const live = order?.lines.filter((l) => !l.voided) ?? [];
  const tableTotal = previewTotal([...live.map((l) => ({ unitPrice: l.unit_price, quantity: l.quantity })), ...draft.map((l) => ({ unitPrice: byId(l.productId).price, quantity: l.quantity }))], order?.discount_percent ?? 0);

  const quickAdd = (e: FormEvent) => {
    e.preventDefault();
    const m = q.match(/^(\d+)\s*[x×]?\s*/i);
    if (products.length === 1) { add(products[0]!, m ? Number(m[1]) : 1); setQ(''); }
  };

  /** Save the round: open the bill if new, then add the lines. Returns the order id. */
  const save = async (): Promise<string | null> => {
    if (!target) { setPicking(true); return null; }
    let orderId = target.orderId;
    if (!orderId) {
      orderId = uuidv7();
      await act('order.open', { orderId, dayId: snap.day!.id, tableId: target.tableId, tableLabel: target.label, receiptNo: await nextReceiptNo() }, me.user.id);
      setTarget({ ...target, orderId });
    }
    if (draft.length) {
      await act('order.lines', { orderId, lines: draft.map((l) => ({ id: uuidv7(), productId: l.productId, quantity: l.quantity, unitPrice: byId(l.productId).price })) }, me.user.id);
      setDraft([]);
    }
    return orderId;
  };

  return (<>
    <PageHero title="Point of Sale" sub={`${snap.branch.name} · business day ${fmtDay(snap.day.day)}`}>
      <SyncPill />
      <button className="btn-ghost-dark" onClick={async () => setHistory(await recentReceipts())}>Receipts</button>
      <Link to="/app/waiting" className="btn-ghost-dark" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Open tables · {snap.orders.length}</Link>
    </PageHero>
    {t.notes.length > 0 && <div className="glass" style={{ borderRadius: 14, padding: '10px 14px', fontSize: 13, color: '#92400e' }}>{t.notes[0]}</div>}

    <div className="flex flex-col md:flex-row" style={{ gap: 12, minHeight: 0, flex: 1 }}>
      <section aria-label="Menu" style={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <form onSubmit={quickAdd} className="glass" style={{ borderRadius: 16, padding: 8, display: 'flex', gap: 8 }}>
          <label htmlFor="q" className="sr-only">Search the menu</label>
          <input id="q" className="field" style={{ height: 44, border: 'none', background: 'transparent' }} placeholder="Search, or type “3 nile” and press Enter" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
          {products.length === 1 && q && <button className="btn-orange" style={{ flex: 'none', height: 44 }}>Add {(q.match(/^(\d+)/)?.[1] ?? '1')} × {products[0]!.name}</button>}
        </form>
        <nav aria-label="Categories" style={{ display: 'flex', gap: 6, overflowX: 'auto' }} className="nav-scroll">
          {[{ id: 'all', name: 'All' }, ...snap.categories].map((c) => (
            <button key={c.id} aria-pressed={cat === c.id} onClick={() => setCat(c.id)} style={{ flex: 'none', height: 36, padding: '0 14px', borderRadius: 999, border: 'none', background: cat === c.id ? '#16141f' : 'rgba(255,255,255,.75)', color: cat === c.id ? '#fff' : '#16141f', fontSize: 14, fontWeight: 600, boxShadow: '0 0 0 1px rgba(22,20,31,.07)' }}>{c.name}</button>
          ))}
        </nav>
        {snap.products.length === 0 && <Card><p style={{ margin: 0, fontSize: 14, color: '#6b6878' }}>No items yet. {can(me, 'menu.edit') ? <Link to="/app/menu" style={{ fontWeight: 600 }}>Add your menu in Inventory</Link> : 'Ask a manager to add the menu.'}</p></Card>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 8, alignContent: 'start' }}>
          {products.map((p) => {
            const inRound = draft.find((l) => l.productId === p.id)?.quantity;
            const out = p.track_stock && p.stock <= 0;
            return (
              <button key={p.id} onClick={() => add(p)} className="glass" style={{ textAlign: 'left', borderRadius: 16, padding: 12, minHeight: 82, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', border: inRound ? '1.5px solid #f26419' : undefined, opacity: out ? 0.55 : 1 }}>
                <span style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><span style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.25 }}>{p.name}</span>
                  {inRound && <span key={inRound} className="num bump" style={{ flex: 'none', minWidth: 22, height: 22, borderRadius: 999, background: '#f26419', color: '#fff', fontSize: 12, fontWeight: 700, display: 'grid', placeItems: 'center' }}>{inRound}</span>}</span>
                <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <span className="num" style={{ fontSize: 14, color: '#3a3848' }}>{ugx(p.price)}</span>
                  {p.track_stock && <span className="num" style={{ fontSize: 11, color: out ? '#b91c1c' : '#8a8799' }}>{out ? 'out' : p.stock}</span>}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <aside aria-label="Current order" className="glass-strong" style={{ width: '100%', maxWidth: 380, flex: 'none', borderRadius: 22, padding: 16, display: 'flex', flexDirection: 'column', gap: 10, alignSelf: 'flex-start' }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => setPicking(true)} style={{ flex: 1, height: 44, borderRadius: 14, border: '1px solid rgba(22,20,31,.1)', background: '#fff', fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px' }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: target ? '#f26419' : '#d1d5db' }} />{target ? (target.tableId ? `Table ${target.label}` : target.label) : 'Choose a table'}
          </button>
          {target && <button onClick={() => { setTarget(null); setDraft([]); }} style={{ height: 44, padding: '0 12px', borderRadius: 14, border: 'none', background: 'rgba(22,20,31,.05)', fontSize: 13, fontWeight: 600 }}>New bill</button>}
        </div>
        {order && <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase', color: '#8a8799' }}>{order.receipt_no} · {order.waiter} · open {since(order.opened_at)}</div>}
        {live.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingBottom: 8, borderBottom: '1px dashed rgba(22,20,31,.12)' }}>
            {live.map((l) => (
              <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#55526a' }}>
                <span>{l.quantity} × {l.name}{l.pending && <span title="Not sent yet" style={{ color: '#f59e0b' }}> •</span>}</span>
                <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span className="num">{ugx(l.unit_price * l.quantity)}</span>
                  {can(me, 'sale.void') && <button aria-label={`Void ${l.name}`} onClick={async () => { const reason = prompt(`Why void ${l.quantity} × ${l.name}?`); if (reason && reason.trim().length > 1) await act('line.void', { lineId: l.id, reason: reason.trim() }, me.user.id); }} style={{ border: 'none', background: 'none', color: '#b91c1c', fontSize: 12, padding: 0 }}>void</button>}
                </span>
              </div>
            ))}
          </div>
        )}
        {draft.length > 0 && <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase', color: '#c2410c' }}>{live.length ? 'New round' : 'This order'}</div>}
        {draft.map((l) => {
          const p = byId(l.productId);
          const set = (n: number) => setDraft((d) => (n <= 0 ? d.filter((x) => x !== l) : d.map((x) => (x === l ? { ...x, quantity: n } : x))));
          return (
            <div key={l.productId} className="line-in" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}><div className="truncate" style={{ fontSize: 14, fontWeight: 600 }}>{p.name}</div><div className="num" style={{ fontSize: 12, color: '#8a8799' }}>{ugx(p.price)} each</div></div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button aria-label="One less" onClick={() => set(l.quantity - 1)} style={{ width: 32, height: 32, borderRadius: 10, border: '1px solid rgba(22,20,31,.1)', background: '#fff', fontSize: 18 }}>−</button>
                <span className="num" style={{ minWidth: 20, textAlign: 'center', fontWeight: 700 }}>{l.quantity}</span>
                <button aria-label="One more" onClick={() => set(l.quantity + 1)} style={{ width: 32, height: 32, borderRadius: 10, border: '1px solid rgba(22,20,31,.1)', background: '#fff', fontSize: 18 }}>+</button>
              </div>
              <div className="num" style={{ width: 70, textAlign: 'right', fontSize: 14, fontWeight: 600 }}>{ugx(p.price * l.quantity)}</div>
            </div>
          );
        })}
        {!draft.length && !live.length && <p style={{ margin: '8px 0', fontSize: 14, color: '#8a8799' }}>Tap items to start an order.</p>}
        {draft.length > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 700, paddingTop: 8, borderTop: '1px solid rgba(22,20,31,.08)' }}><span>This round</span><span className="num">{formatMoney(roundTotal)}</span></div>}
        {(live.length > 0 || draft.length > 0) && <div style={{ fontSize: 13, color: '#55526a' }}>{draft.length && live.length ? 'Table total after this round' : 'Bill total'}: <strong className="num" style={{ color: '#16141f' }}>{formatMoney(tableTotal)}</strong></div>}
        {order && live.length > 0 && !draft.length && (
          <button onClick={() => setPrinting(receiptFrom(snap, order, { kind: 'bill' }))} style={{ alignSelf: 'flex-start', border: 'none', background: 'none', padding: 0, fontSize: 13, fontWeight: 600, color: '#c2410c' }}>Print bill for the table</button>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
          <button onClick={async () => { const id = await save(); if (id) { setFlash(`Saved to ${target!.label}`); setTarget(null); } }} disabled={!draft.length}
            style={{ flex: 1, height: 50, borderRadius: 14, border: '1px solid rgba(22,20,31,.14)', background: '#fff', fontSize: 15, fontWeight: 700 }}>Save to table</button>
          <button className="btn-ink" style={{ flex: 1 }} disabled={!draft.length && !live.length}
            onClick={async () => { const id = await save(); if (id) setPaying(id); }}>Pay</button>
        </div>
      </aside>
    </div>

    {picking && <TablePicker tables={snap.tables} orders={snap.orders} onClose={() => setPicking(false)} onPick={(tb, label) => {
      setPicking(false);
      const existing = tb && snap.orders.find((o) => o.table_id === tb.id);
      setTarget(existing ? { orderId: existing.id, tableId: tb!.id, label } : { tableId: tb?.id ?? null, label });
    }} />}
    {showReceipt && (
      <div className="modal" role="dialog" aria-modal="true" aria-label="Receipt" style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'grid', placeItems: 'center', padding: 16 }}>
        <div onClick={() => setShowReceipt(null)} className="modal-backdrop" style={{ position: 'absolute', inset: 0, background: 'rgba(22,20,31,.38)', backdropFilter: 'blur(2px)' }} />
        <div className="glass-strong modal-panel" style={{ position: 'relative', maxHeight: '92dvh', overflow: 'auto', borderRadius: 24, padding: 20, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
          <div style={{ fontSize: 18, fontWeight: 700, color: '#15803d' }}>Paid{showReceipt.change > 0 ? ` · change ${formatMoney(showReceipt.change)}` : ''}</div>
          <div style={{ boxShadow: '0 10px 30px -12px rgba(22,20,31,.3)', borderRadius: 4 }}><ReceiptPaper r={showReceipt} /></div>
          <div style={{ display: 'flex', gap: 8, width: '100%' }}>
            <button onClick={() => setShowReceipt(null)} style={{ flex: 1, height: 50, borderRadius: 14, border: '1px solid rgba(22,20,31,.14)', background: '#fff', fontSize: 15, fontWeight: 700 }}>Done</button>
            <button className="btn-ink" style={{ flex: 1 }} onClick={() => setPrinting(showReceipt)}>Print receipt</button>
          </div>
        </div>
      </div>
    )}
    {history && (
      <div className="modal" role="dialog" aria-modal="true" aria-label="Recent receipts" style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'grid', placeItems: 'center', padding: 16 }}>
        <div onClick={() => setHistory(null)} className="modal-backdrop" style={{ position: 'absolute', inset: 0, background: 'rgba(22,20,31,.38)', backdropFilter: 'blur(2px)' }} />
        <div className="glass-strong modal-panel" style={{ position: 'relative', width: '100%', maxWidth: 520, maxHeight: '85dvh', overflow: 'auto', borderRadius: 24, padding: 22 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Receipts on this till</h3>
            <button onClick={() => setHistory(null)} aria-label="Close" style={{ border: 'none', background: 'none' }}><Icon name="x" size={20} /></button>
          </div>
          {!history.length && <p style={{ fontSize: 14, color: '#6b6878' }}>No receipts yet.</p>}
          <ul style={{ listStyle: 'none', margin: '12px 0 0', padding: 0 }}>
            {history.map((r) => (
              <li key={r.receiptNo} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderTop: '1px solid rgba(22,20,31,.06)' }}>
                <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 600, fontSize: 14 }}>{r.receiptNo} · {r.table ?? 'No table'}</div>
                  <div style={{ fontSize: 12, color: '#6b6878' }}>{new Date(r.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · {formatMoney(r.total)}</div></div>
                <button onClick={() => setPrinting(r)} style={{ height: 36, padding: '0 14px', borderRadius: 10, border: '1px solid rgba(22,20,31,.12)', background: '#fff', fontSize: 13, fontWeight: 600 }}>Reprint</button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    )}
    {printing && <PrintPortal r={printing} onDone={() => setPrinting(null)} />}
    {paying && (() => { const o = snap.orders.find((x) => x.id === paying); return o ? <PaySheet order={o} userId={me.user.id} onClose={(receipt) => { setPaying(null); if (receipt) { setTarget(null); setShowReceipt(receipt); nav('/app/pos', { replace: true }); } }} /> : null; })()}
  </>);
}


export function WaitingList() {
  const device = useMemo(() => store.device, []);
  useTillSync(!!device);
  const t = useTill();
  const nav = useNavigate();
  if (!device) return <NeedsTill />;
  const orders = t.snap?.orders ?? [];
  const tableCounts = orders.reduce<Record<string, number>>((m, o) => { if (o.table_id) m[o.table_id] = (m[o.table_id] ?? 0) + 1; return m; }, {});
  return (<>
    <PageHero title="Waiting List" sub={`${orders.length} open ${orders.length === 1 ? 'bill' : 'bills'} · ${formatMoney(orders.reduce((a, o) => a + o.total, 0))}`}><SyncPill /></PageHero>
    {t.rejected.length > 0 && (
      <Card title="Not accepted by the server">
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: '#b91c1c' }}>{t.rejected.slice(0, 5).map((r) => <li key={r.id}>{new Date(r.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · {r.error}</li>)}</ul>
      </Card>
    )}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
      {orders.map((o) => (
        <button key={o.id} onClick={() => nav(`/app/pos?order=${o.id}`)} className="glass animate-rise" style={{ textAlign: 'left', borderRadius: 18, padding: 16, border: o.table_id && tableCounts[o.table_id]! > 1 ? '1.5px solid #f59e0b' : undefined }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ fontSize: 17, fontWeight: 700 }}>{o.table_label ?? 'No table'}</span><span style={{ fontSize: 12, color: '#8a8799' }}>{since(o.opened_at)}</span></div>
          <div style={{ fontSize: 13, color: '#6b6878', marginTop: 2 }}>{o.waiter} · {o.receipt_no}{o.pending ? ' · not sent yet' : ''}</div>
          <div className="num" style={{ marginTop: 10, fontSize: 18, fontWeight: 700 }}>{formatMoney(o.total)}</div>
          {o.table_id && tableCounts[o.table_id]! > 1 && <div style={{ marginTop: 6, fontSize: 12, fontWeight: 600, color: '#92400e' }}>This table has two bills. Check and merge.</div>}
        </button>
      ))}
    </div>
    {!orders.length && <Card><p style={{ margin: 0, fontSize: 14, color: '#6b6878' }}>No open bills.</p></Card>}
  </>);
}
