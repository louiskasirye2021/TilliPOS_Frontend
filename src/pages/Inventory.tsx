import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatMoney } from '../shared';
import { api } from '../lib/api';
import { can, useMe } from '../lib/me';
import { Card, PageHero } from '../components/AppShell';
import { Icon } from '../components/Icon';

interface Cat { id: string; name: string; station: string }
interface Item { id: string; category_id: string; name: string; price: number; base_price: number; cost: number | null; track_stock: boolean; unit: string; reorder_level: number | null; stock: number; active: boolean; vat_exempt: boolean }
const ugx = (n: number) => formatMoney(n).replace('UGX ', '');
const num = (s: string) => Number(s.replace(/[^\d]/g, '') || 0);
const STATIONS: [string, string][] = [['none', 'No ticket'], ['bar', 'Bar'], ['kitchen', 'Kitchen'], ['grill', 'Grill']];

function status(i: Item): [string, string, string] {
  if (!i.active) return ['Hidden', 'rgba(22,20,31,.06)', '#6b6878'];
  if (!i.track_stock) return ['Not counted', 'rgba(22,20,31,.06)', '#3a3848'];
  if (i.stock <= 0) return ['Out', '#fef2f2', '#b91c1c'];
  if (i.reorder_level != null && i.stock <= i.reorder_level) return ['Running low', '#fff7ed', '#c2410c'];
  return ['In stock', '#dcfce7', '#15803d'];
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={title} style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'grid', placeItems: 'center', padding: 16 }}>
      <div onClick={onClose} className="modal-backdrop" style={{ position: 'absolute', inset: 0, background: 'rgba(22,20,31,.38)', backdropFilter: 'blur(2px)' }} />
      <div className="glass-strong modal-panel" style={{ position: 'relative', width: '100%', maxWidth: 520, maxHeight: '90dvh', overflow: 'auto', borderRadius: 24, padding: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <h3 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>{title}</h3>
          <button onClick={onClose} aria-label="Close" style={{ border: 'none', background: 'none' }}><Icon name="x" size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Inventory() {
  const { me } = useMe();
  const [data, setData] = useState<{ branchId: string; categories: Cat[]; products: Item[] } | null>(null);
  const [cat, setCat] = useState('all');
  const [q, setQ] = useState('');
  const [modal, setModal] = useState<null | { kind: 'item'; item?: Item } | { kind: 'category' } | { kind: 'stock'; item: Item; move: 'received' | 'damaged' | 'count_adjust' }>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api<{ branchId: string; categories: Cat[]; products: Item[] }>('/menu').then(setData).catch((e) => setErr(e.message)), []);
  useEffect(() => { void load(); }, [load]);
  if (!me) return null;
  const canEdit = can(me, 'menu.edit'), canStock = can(me, 'stock.edit');
  const items = (data?.products ?? []).filter((p) => (cat === 'all' || p.category_id === cat) && (!q || p.name.toLowerCase().includes(q.toLowerCase())));
  const catName = (id: string) => data?.categories.find((c) => c.id === id)?.name ?? '';
  const low = (data?.products ?? []).filter((p) => p.track_stock && p.active && p.reorder_level != null && p.stock <= p.reorder_level);
  const value = (data?.products ?? []).reduce((a, p) => a + (p.track_stock && p.cost ? Math.max(0, p.stock) * p.cost : 0), 0);

  return (<>
    <PageHero title="Inventory" sub={data ? `${data.products.length} items in ${data.categories.length} categories · ${me.branches.find((b) => b.id === data.branchId)?.name ?? ''}` : 'Loading…'}>
      {canEdit && <button className="btn-ghost-dark" onClick={() => setModal({ kind: 'category' })}>+ Category</button>}
      {canEdit && <button className="btn-orange" onClick={() => setModal({ kind: 'item' })} disabled={!data?.categories.length} title={!data?.categories.length ? 'Add a category first' : undefined}><Icon name="plus" size={16} color="#fff" />Add item</button>}
    </PageHero>
    {err && <div className="err">{err}</div>}
    <div className="flex flex-col md:flex-row" style={{ gap: 10 }}>
      <div className="glass" style={{ borderRadius: 16, padding: 6, flex: '0 1 320px' }}><label htmlFor="ms" className="sr-only">Search items</label>
        <input id="ms" className="field" style={{ height: 40, border: 'none', background: 'transparent' }} placeholder={`Search ${data?.products.length ?? ''} items`} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <nav aria-label="Categories" className="nav-scroll" style={{ display: 'flex', gap: 6, overflowX: 'auto', alignItems: 'center' }}>
        {[{ id: 'all', name: 'All' }, ...(data?.categories ?? [])].map((c) => (
          <button key={c.id} aria-pressed={cat === c.id} onClick={() => setCat(c.id)} style={{ flex: 'none', height: 36, padding: '0 14px', borderRadius: 999, border: 'none', background: cat === c.id ? '#16141f' : 'rgba(255,255,255,.75)', color: cat === c.id ? '#fff' : '#16141f', fontSize: 14, fontWeight: 600, boxShadow: '0 0 0 1px rgba(22,20,31,.07)' }}>{c.name}</button>
        ))}
      </nav>
    </div>
    <section className="glass" aria-label="Items" style={{ borderRadius: 20, padding: '8px 16px', overflowX: 'auto' }}>
      {!data ? <div className="skeleton" style={{ height: 120, margin: 8 }} /> : !data.categories.length ? (
        <p style={{ fontSize: 14, color: '#6b6878' }}>Start with a category, like Beer, Spirits, Soft drinks or Food. Then add items to it.</p>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 720 }}>
          <thead><tr style={{ textAlign: 'left', color: '#6b6878', fontSize: 12, textTransform: 'uppercase', letterSpacing: '.05em' }}>
            {['Item', 'Category', 'Price (UGX)', 'Cost', 'In stock', 'Reorder at', 'Status', ''].map((h) => <th key={h} style={{ padding: '10px 8px', fontWeight: 600, textAlign: ['Price (UGX)', 'Cost', 'In stock', 'Reorder at'].includes(h) ? 'right' : 'left' }}>{h}</th>)}
          </tr></thead>
          <tbody>
            {items.map((i) => { const [label, bg, fg] = status(i); return (
              <tr key={i.id} style={{ borderTop: '1px solid rgba(22,20,31,.06)' }}>
                <td style={{ padding: '12px 8px' }}>{canEdit ? <button onClick={() => setModal({ kind: 'item', item: i })} style={{ border: 'none', background: 'none', padding: 0, fontWeight: 700, fontSize: 14, textAlign: 'left' }}>{i.name}</button> : <strong>{i.name}</strong>}</td>
                <td style={{ padding: 8 }}>{catName(i.category_id)}</td>
                <td className="num" style={{ padding: 8, textAlign: 'right' }}>{ugx(i.price)}{i.price !== i.base_price && <span title="Branch price" style={{ color: '#c2410c' }}> *</span>}</td>
                <td className="num" style={{ padding: 8, textAlign: 'right', color: '#6b6878' }}>{i.cost != null ? ugx(i.cost) : '—'}</td>
                <td className="num" style={{ padding: 8, textAlign: 'right', fontWeight: 600 }}>{i.track_stock ? i.stock : '—'}</td>
                <td className="num" style={{ padding: 8, textAlign: 'right', color: '#6b6878' }}>{i.track_stock && i.reorder_level != null ? i.reorder_level : '—'}</td>
                <td style={{ padding: 8 }}><span style={{ display: 'inline-flex', height: 24, alignItems: 'center', padding: '0 10px', borderRadius: 999, background: bg, color: fg, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>{label}</span></td>
                <td style={{ padding: 8, textAlign: 'right', whiteSpace: 'nowrap' }}>{canStock && i.track_stock && <>
                  <button onClick={() => setModal({ kind: 'stock', item: i, move: 'received' })} style={{ border: 'none', background: 'none', color: '#c2410c', fontWeight: 600, fontSize: 13 }}>Restock</button>
                  <button onClick={() => setModal({ kind: 'stock', item: i, move: 'damaged' })} style={{ border: 'none', background: 'none', color: '#6b6878', fontWeight: 600, fontSize: 13 }}>Damaged</button></>}</td>
              </tr>); })}
            {!items.length && <tr><td colSpan={8} style={{ padding: 16, color: '#6b6878' }}>No items{q ? ` matching “${q}”` : ' yet'}.</td></tr>}
          </tbody>
        </table>
      )}
    </section>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
      <Card title="Stock value at cost"><p className="num" style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{formatMoney(value)}</p></Card>
      <Card title="Running low"><p className="num" style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{low.length} {low.length === 1 ? 'item' : 'items'}</p>{low.length > 0 && <p style={{ margin: '4px 0 0', fontSize: 13, color: '#6b6878' }}>{low.slice(0, 4).map((l) => l.name).join(', ')}</p>}</Card>
    </div>

    {modal?.kind === 'category' && <CategoryForm onDone={() => { setModal(null); void load(); }} onClose={() => setModal(null)} />}
    {modal?.kind === 'item' && data && <ItemForm cats={data.categories} item={modal.item} onDone={() => { setModal(null); void load(); }} onClose={() => setModal(null)} />}
    {modal?.kind === 'stock' && data && <StockForm branchId={data.branchId} item={modal.item} move={modal.move} onDone={() => { setModal(null); void load(); }} onClose={() => setModal(null)} />}
  </>);
}

function CategoryForm({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [name, setName] = useState(''); const [station, setStation] = useState('none'); const [err, setErr] = useState<string | null>(null);
  const save = async (e: FormEvent) => { e.preventDefault(); try { await api('/categories', { body: { name, station } }); onDone(); } catch (e) { setErr((e as Error).message); } };
  return (
    <Modal title="New category" onClose={onClose}>
      <form onSubmit={save}>
        <label className="lbl" htmlFor="c-name">Name</label><input id="c-name" className="field" placeholder="e.g. Beer" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        <label className="lbl" htmlFor="c-st">Send orders to</label>
        <select id="c-st" className="field" value={station} onChange={(e) => setStation(e.target.value)}>{STATIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        {err && <div className="err">{err}</div>}
        <button className="btn-ink" style={{ marginTop: 20 }}>Save</button>
      </form>
    </Modal>
  );
}

function ItemForm({ cats, item, onDone, onClose }: { cats: Cat[]; item?: Item; onDone: () => void; onClose: () => void }) {
  const [f, setF] = useState({ name: item?.name ?? '', categoryId: item?.category_id ?? cats[0]!.id, price: item ? item.base_price.toLocaleString('en-US') : '', cost: item?.cost != null ? item.cost.toLocaleString('en-US') : '',
    unit: item?.unit ?? 'pc', trackStock: item?.track_stock ?? true, reorder: item?.reorder_level != null ? String(item.reorder_level) : '', opening: '', active: item?.active ?? true });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fmt = (v: string) => (v.replace(/[^\d]/g, '') ? num(v).toLocaleString('en-US') : '');
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    const body = { name: f.name, categoryId: f.categoryId, price: num(f.price), cost: f.cost ? num(f.cost) : null, unit: f.unit || 'pc', trackStock: f.trackStock, reorderLevel: f.reorder ? num(f.reorder) : null, active: f.active };
    try {
      if (item) await api(`/products/${item.id}`, { method: 'PATCH', body });
      else await api('/products', { body: { ...body, openingStock: f.trackStock && f.opening ? Number(f.opening) : undefined } });
      onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal title={item ? `Edit ${item.name}` : 'Add item'} onClose={onClose}>
      <form onSubmit={save}>
        <label className="lbl" htmlFor="i-name">Name</label><input id="i-name" className="field" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required autoFocus={!item} />
        <label className="lbl" htmlFor="i-cat">Category</label>
        <select id="i-cat" className="field" value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <div style={{ display: 'flex', gap: 10 }}>
          <div style={{ flex: 1 }}><label className="lbl" htmlFor="i-price">Price (UGX)</label><input id="i-price" className="field num" inputMode="numeric" value={f.price} onChange={(e) => setF({ ...f, price: fmt(e.target.value) })} required /></div>
          <div style={{ flex: 1 }}><label className="lbl" htmlFor="i-cost">Cost (optional)</label><input id="i-cost" className="field num" inputMode="numeric" value={f.cost} onChange={(e) => setF({ ...f, cost: fmt(e.target.value) })} /></div>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 16, fontSize: 14, fontWeight: 600 }}>
          <input type="checkbox" checked={f.trackStock} onChange={(e) => setF({ ...f, trackStock: e.target.checked })} style={{ width: 18, height: 18, accentColor: '#16141f' }} />Count stock for this item
        </label>
        {f.trackStock && <div style={{ display: 'flex', gap: 10 }}>
          <div style={{ flex: 1 }}><label className="lbl" htmlFor="i-unit">Unit</label><input id="i-unit" className="field" placeholder="bottle, tot, pc" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} /></div>
          <div style={{ flex: 1 }}><label className="lbl" htmlFor="i-re">Reorder at</label><input id="i-re" className="field num" inputMode="numeric" value={f.reorder} onChange={(e) => setF({ ...f, reorder: e.target.value.replace(/\D/g, '') })} /></div>
          {!item && <div style={{ flex: 1 }}><label className="lbl" htmlFor="i-open">In stock now</label><input id="i-open" className="field num" inputMode="decimal" value={f.opening} onChange={(e) => setF({ ...f, opening: e.target.value.replace(/[^\d.]/g, '') })} /></div>}
        </div>}
        {item && <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12, fontSize: 14, fontWeight: 600 }}>
          <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} style={{ width: 18, height: 18, accentColor: '#16141f' }} />Show on the till
        </label>}
        {err && <div className="err">{err}</div>}
        <button className="btn-ink" style={{ marginTop: 20 }} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </Modal>
  );
}

function StockForm({ branchId, item, move, onDone, onClose }: { branchId: string; item: Item; move: 'received' | 'damaged' | 'count_adjust'; onDone: () => void; onClose: () => void }) {
  const [qty, setQty] = useState(''); const [reason, setReason] = useState(''); const [cost, setCost] = useState(item.cost != null ? item.cost.toLocaleString('en-US') : ''); const [err, setErr] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setErr(null);
    try { await api('/stock/movements', { body: { branchId, productId: item.id, kind: move, quantity: Number(qty), reason: reason || undefined, unitCost: move === 'received' && cost ? num(cost) : undefined } }); onDone(); }
    catch (e) { setErr((e as Error).message); }
  };
  return (
    <Modal title={`${move === 'received' ? 'Restock' : 'Damaged'}: ${item.name}`} onClose={onClose}>
      <p style={{ margin: '4px 0 0', fontSize: 14, color: '#6b6878' }}>{item.stock} {item.unit} in stock now.</p>
      <form onSubmit={save}>
        <label className="lbl" htmlFor="s-qty">{move === 'received' ? 'How many came in?' : 'How many are damaged?'}</label>
        <input id="s-qty" className="field num" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ''))} required autoFocus />
        {move === 'received' && <><label className="lbl" htmlFor="s-cost">Cost each (UGX)</label><input id="s-cost" className="field num" inputMode="numeric" value={cost} onChange={(e) => setCost(e.target.value.replace(/[^\d]/g, '') ? num(e.target.value).toLocaleString('en-US') : '')} /></>}
        <label className="lbl" htmlFor="s-why">{move === 'received' ? 'Note (optional)' : 'What happened?'}</label>
        <input id="s-why" className="field" placeholder={move === 'received' ? 'Supplier, invoice number…' : 'Broken in the crate'} value={reason} onChange={(e) => setReason(e.target.value)} required={move !== 'received'} />
        {err && <div className="err">{err}</div>}
        <button className="btn-ink" style={{ marginTop: 20 }}>Save</button>
      </form>
    </Modal>
  );
}
