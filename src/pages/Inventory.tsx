import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatMoney } from '../shared';
import { api } from '../lib/api';
import { can, useMe } from '../lib/me';
import { Card, PageHero } from '../components/AppShell';
import { Modal, Stat, useToast } from '../components/ui';
import { Btn, Field, Footer, Input, MoneyInput, Notice, Seg } from '../components/form';
import { downloadXlsx } from '../lib/exporters';
import { ArrowDown, ArrowUp, Eye, EyeOff, FileSpreadsheet, FolderTree, PackageMinus, PackagePlus, Pencil, Percent, Plus, RotateCcw, Scale, Search, Trash2, X } from 'lucide-react';

interface Cat { id: string; name: string; station: string; sort?: number; active?: boolean }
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


export function Inventory() {
  const { me } = useMe();
  const toast = useToast();
  const [data, setData] = useState<{ branchId: string; categories: Cat[]; products: Item[] } | null>(null);
  const [cat, setCat] = useState('all');
  const [show, setShow] = useState<'all' | 'low' | 'out' | 'hidden'>('all');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState<null | { kind: 'item'; item?: Item } | { kind: 'category' } | { kind: 'categories' } | { kind: 'bulk-price' } | { kind: 'bulk-edit' } | { kind: 'reset' } | { kind: 'details'; id: string }
    | { kind: 'stock'; item: Item; move: 'received' | 'damaged' | 'count_adjust' }>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api<{ branchId: string; categories: Cat[]; products: Item[] }>('/menu').then(setData).catch((e) => setErr(e.message)), []);
  useEffect(() => { void load(); }, [load]);
  if (!me) return null;
  const canEdit = can(me, 'menu.edit'), canStock = can(me, 'stock.edit');
  const all = data?.products ?? [];
  const isLow = (p: Item) => p.track_stock && p.active && p.stock > 0 && p.reorder_level != null && p.stock <= p.reorder_level;
  const isOut = (p: Item) => p.track_stock && p.active && p.stock <= 0;
  const items = all.filter((p) => (cat === 'all' || p.category_id === cat) && (!q || p.name.toLowerCase().includes(q.toLowerCase()))
    && (show === 'all' ? true : show === 'low' ? isLow(p) : show === 'out' ? isOut(p) : !p.active));
  const catName = (id: string) => data?.categories.find((c) => c.id === id)?.name ?? '';
  const low = all.filter(isLow), out = all.filter(isOut);
  const value = all.reduce((a, p) => a + (p.track_stock && p.cost ? Math.max(0, p.stock) * p.cost : 0), 0);
  const retail = all.reduce((a, p) => a + (p.track_stock ? Math.max(0, p.stock) * p.price : 0), 0);
  const byCat = (data?.categories ?? []).map((c) => {
    const ps = all.filter((p) => p.category_id === c.id && p.track_stock);
    return { name: c.name, items: ps.length, cost: ps.reduce((a, p) => a + (p.cost ? Math.max(0, p.stock) * p.cost : 0), 0), retail: ps.reduce((a, p) => a + Math.max(0, p.stock) * p.price, 0) };
  }).filter((c) => c.items);
  const chosen = items.filter((p) => picked.has(p.id));
  const exportXlsx = () => downloadXlsx(`Inventory_${new Date().toISOString().slice(0, 10)}.xlsx`, [
    { name: 'Items', head: ['Item', 'Category', 'Price (UGX)', 'Cost (UGX)', 'Margin %', 'Unit', 'In stock', 'Low-stock alert at', 'Stock value at cost', 'Status'],
      rows: all.map((p) => [p.name, catName(p.category_id), p.price, p.cost, p.cost && p.price ? Math.round(((p.price - p.cost) / p.price) * 100) : null, p.unit, p.track_stock ? p.stock : null, p.reorder_level, p.track_stock && p.cost ? Math.max(0, p.stock) * p.cost : null, status(p)[0]]) },
    { name: 'Stock value', head: ['Category', 'Items', 'Value at cost', 'Value at selling price'], rows: byCat.map((c) => [c.name, c.items, c.cost, c.retail]) },
  ]);
  const ghost = 'border-white/20 bg-white/10 text-white hover:bg-white/20';

  return (<>
    <PageHero title="Inventory Management" sub={data ? `${all.length} items in ${data.categories.length} categories · ${me.branches.find((b) => b.id === data.branchId)?.name ?? ''}` : 'Loading…'}>
      {canEdit && <Btn className={ghost} onClick={() => setModal({ kind: 'categories' })}><FolderTree />Manage categories</Btn>}
      {canEdit && <Btn className={ghost} onClick={() => setModal({ kind: 'bulk-price' })} disabled={!all.length}><Percent />Bulk price update</Btn>}
      <Btn className={ghost} onClick={() => void exportXlsx()} disabled={!all.length}><FileSpreadsheet />Excel</Btn>
      {canEdit && <Btn variant="primary" onClick={() => setModal({ kind: 'item' })} disabled={!data?.categories.length} title={!data?.categories.length ? 'Add a category first' : undefined}><Plus />Add new product</Btn>}
    </PageHero>
    {err && <div className="err">{err}</div>}
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat i={0} label="Stock value at cost" value={value} />
      <Stat i={1} label="At selling price" value={retail} sub={value ? `UGX ${ugx(retail - value)} profit in stock` : undefined} />
      <button className="text-left" onClick={() => setShow(show === 'low' ? 'all' : 'low')}><Stat i={2} label="Running low" value={low.length} money={false} sub={low.slice(0, 3).map((l) => l.name).join(', ') || 'All products are well stocked'} /></button>
      <button className="text-left" onClick={() => setShow(show === 'out' ? 'all' : 'out')}><Stat i={3} label="Out of stock" value={out.length} money={false} sub={out.slice(0, 3).map((l) => l.name).join(', ') || 'Nothing'} /></button>
    </div>
    <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
      <div className="relative md:w-80">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
        <Input id="ms" aria-label="Search items" className="h-11 pl-9" placeholder={`Search ${all.length} items`} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <nav aria-label="Categories" className="nav-scroll flex items-center gap-1.5 overflow-x-auto">
        {[{ id: 'all', name: 'All categories' }, ...(data?.categories ?? []).filter((c) => c.active !== false)].map((c) => (
          <button key={c.id} aria-pressed={cat === c.id} onClick={() => setCat(c.id)} className={`h-9 shrink-0 rounded-full px-3.5 text-sm font-medium transition ${cat === c.id ? 'bg-stone-900 text-white' : 'bg-white text-stone-700 ring-1 ring-stone-200 hover:ring-stone-300'}`}>{c.name}</button>
        ))}
      </nav>
      <select aria-label="Show" className="h-10 rounded-xl border border-gray-300 bg-white px-3 text-sm font-medium md:ml-auto" value={show} onChange={(e) => setShow(e.target.value as typeof show)}>
        <option value="all">All items</option><option value="low">Running low</option><option value="out">Out of stock</option><option value="hidden">Hidden from the till</option>
      </select>
    </div>
    <section className="glass" aria-label="Items" style={{ borderRadius: 20, padding: '8px 16px', overflowX: 'auto' }}>
      {!data ? <div className="skeleton" style={{ height: 120, margin: 8 }} /> : !data.categories.length ? (
        <p style={{ fontSize: 14, color: '#6b6878' }}>Start with a category, like Beer, Spirits, Soft drinks or Food. Then add items to it.</p>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 820 }}>
          <thead><tr style={{ textAlign: 'left', color: '#6b6878', fontSize: 12, textTransform: 'uppercase', letterSpacing: '.05em' }}>
            {canEdit && <th className="px-2 py-2.5"><input type="checkbox" aria-label="Select all" className="h-4 w-4 accent-orange-600" checked={!!items.length && chosen.length === items.length} onChange={(e) => setPicked(e.target.checked ? new Set(items.map((i) => i.id)) : new Set())} /></th>}
            {['Item', 'Category', 'Price (UGX)', 'Cost', 'Margin', 'In stock', 'Alert at', 'Status', ''].map((h) => <th key={h} style={{ padding: '10px 8px', fontWeight: 600, textAlign: ['Price (UGX)', 'Cost', 'Margin', 'In stock', 'Alert at'].includes(h) ? 'right' : 'left' }}>{h}</th>)}
          </tr></thead>
          <tbody>
            {items.map((i) => { const [label, bg, fg] = status(i); const margin = i.cost && i.price ? Math.round(((i.price - i.cost) / i.price) * 100) : null; return (
              <tr key={i.id} className={`row-hover cursor-pointer ${picked.has(i.id) ? 'bg-orange-50/70' : ''}`} style={{ borderTop: '1px solid rgba(22,20,31,.06)' }} onClick={() => setModal({ kind: 'details', id: i.id })}>
                {canEdit && <td className="px-2" onClick={(e) => { e.stopPropagation(); setPicked((s) => { const n = new Set(s); if (n.has(i.id)) n.delete(i.id); else n.add(i.id); return n; }); }}><input type="checkbox" aria-label={`Select ${i.name}`} className="h-4 w-4 accent-orange-600" checked={picked.has(i.id)} readOnly /></td>}
                <td style={{ padding: '12px 8px', fontWeight: 700 }}>{i.name}</td>
                <td style={{ padding: 8 }}>{catName(i.category_id)}</td>
                <td className="num" style={{ padding: 8, textAlign: 'right' }}>{ugx(i.price)}{i.price !== i.base_price && <span title="Branch price" style={{ color: '#c2410c' }}> *</span>}</td>
                <td className="num" style={{ padding: 8, textAlign: 'right', color: '#6b6878' }}>{i.cost != null ? ugx(i.cost) : '—'}</td>
                <td className="num" style={{ padding: 8, textAlign: 'right', color: margin != null && margin < 20 ? '#b91c1c' : '#6b6878' }}>{margin != null ? `${margin}%` : '—'}</td>
                <td className="num" style={{ padding: 8, textAlign: 'right', fontWeight: 600 }}>{i.track_stock ? i.stock : '—'}</td>
                <td className="num" style={{ padding: 8, textAlign: 'right', color: '#6b6878' }}>{i.track_stock && i.reorder_level != null ? i.reorder_level : '—'}</td>
                <td style={{ padding: 8 }}><span style={{ display: 'inline-flex', height: 24, alignItems: 'center', padding: '0 10px', borderRadius: 999, background: bg, color: fg, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>{label}</span></td>
                <td style={{ padding: 8 }} onClick={(e) => e.stopPropagation()}>
                  <div className="flex justify-end gap-1">
                    {canStock && i.track_stock && <Btn size="sm" className="border-orange-300 text-orange-800 hover:bg-orange-50" onClick={() => setModal({ kind: 'stock', item: i, move: 'received' })}><PackagePlus />Restock</Btn>}
                    {canEdit && <Btn size="sm" onClick={() => setModal({ kind: 'item', item: i })}><Pencil />Edit</Btn>}
                  </div>
                </td>
              </tr>); })}
            {!items.length && <tr><td colSpan={10} style={{ padding: 16, color: '#6b6878' }}>No items{q ? ` matching “${q}”` : show !== 'all' ? ' here' : ' yet'}.</td></tr>}
          </tbody>
        </table>
      )}
    </section>
    {byCat.length > 0 && (
      <Card title="Stock value by category" right={can(me, 'approve') && canStock ? <Btn size="sm" className="border-red-200 text-red-700 hover:bg-red-50" onClick={() => setModal({ kind: 'reset' })}><RotateCcw />Reset all stock to 0</Btn> : undefined}>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs uppercase tracking-wide text-stone-500"><th className="py-2">Category</th><th className="text-right">Items</th><th className="text-right">At cost</th><th className="text-right">At selling price</th><th className="text-right">Profit in stock</th></tr></thead>
          <tbody>{byCat.map((c) => <tr key={c.name} className="border-t border-stone-900/5"><td className="py-2 font-semibold">{c.name}</td><td className="text-right tabular-nums">{c.items}</td><td className="text-right tabular-nums">{ugx(c.cost)}</td><td className="text-right tabular-nums">{ugx(c.retail)}</td><td className="text-right font-semibold tabular-nums">{c.cost ? ugx(c.retail - c.cost) : '—'}</td></tr>)}
            <tr className="border-t-2 border-stone-900/10 font-bold"><td className="py-2">Total</td><td className="text-right tabular-nums">{byCat.reduce((a, c) => a + c.items, 0)}</td><td className="text-right tabular-nums">{ugx(value)}</td><td className="text-right tabular-nums">{ugx(retail)}</td><td className="text-right tabular-nums">{ugx(retail - value)}</td></tr></tbody>
        </table>
      </Card>
    )}

    {chosen.length > 0 && (
      <div className="sticky bottom-3 z-30 mx-auto flex w-fit max-w-full flex-wrap items-center gap-2 rounded-2xl bg-stone-900 px-3 py-2 text-white shadow-2xl animate-rise" role="region" aria-label="Selected items">
        <span className="px-1 text-sm"><strong>{chosen.length}</strong> selected</span>
        <Btn size="sm" className={ghost} onClick={() => setModal({ kind: 'bulk-edit' })}><Pencil />Edit details</Btn>
        <Btn size="sm" variant="primary" onClick={() => setModal({ kind: 'bulk-price' })}><Percent />Change prices</Btn>
        <button aria-label="Clear selection" onClick={() => setPicked(new Set())} className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
      </div>
    )}

    {modal?.kind === 'category' && <CategoryForm onDone={() => { setModal({ kind: 'categories' }); void load(); }} onClose={() => setModal(null)} />}
    {modal?.kind === 'categories' && data && <ManageCategories cats={data.categories} products={all} onNew={() => setModal({ kind: 'category' })} onChanged={() => void load()} onClose={() => setModal(null)} />}
    {modal?.kind === 'item' && data && <ItemForm cats={data.categories} item={modal.item} onDone={() => { setModal(null); void load(); }} onClose={() => setModal(null)} />}
    {modal?.kind === 'stock' && data && <StockForm branchId={data.branchId} item={modal.item} move={modal.move} onDone={() => { setModal(null); void load(); }} onClose={() => setModal(null)} />}
    {modal?.kind === 'bulk-price' && data && <BulkPrice cats={data.categories} products={all} selected={chosen.map((c) => c.id)} onDone={(n) => { toast(`${n} price${n === 1 ? '' : 's'} updated`); setModal(null); setPicked(new Set()); void load(); }} onClose={() => setModal(null)} />}
    {modal?.kind === 'bulk-edit' && data && <BulkEdit cats={data.categories} items={chosen} onDone={(n) => { toast(`${n} item${n === 1 ? '' : 's'} updated`); setModal(null); setPicked(new Set()); void load(); }} onClose={() => setModal(null)} />}
    {modal?.kind === 'reset' && data && <ResetStock branchId={data.branchId} count={all.filter((p) => p.track_stock && p.stock !== 0).length} onDone={(n) => { toast(`${n} items set to 0`, 'warn'); setModal(null); void load(); }} onClose={() => setModal(null)} />}
    {modal?.kind === 'details' && data && (() => { const it = all.find((p) => p.id === modal.id); return it ? (
      <ProductSheet item={it} catName={catName(it.category_id)} canEdit={canEdit} canStock={canStock}
        onAction={(a) => setModal(a === 'edit' ? { kind: 'item', item: it } : { kind: 'stock', item: it, move: a })}
        onChanged={(m) => { if (m) toast(m); setModal(null); void load(); }} onClose={() => setModal(null)} />) : null; })()}
  </>);
}

function CategoryForm({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [name, setName] = useState(''); const [station, setStation] = useState('none'); const [err, setErr] = useState<string | null>(null);
  const save = async (e: FormEvent) => { e.preventDefault(); try { await api('/categories', { body: { name, station } }); onDone(); } catch (e) { setErr((e as Error).message); } };
  return (
    <Modal title="New category" tone="orange" sub="Items are grouped by category on the till." onClose={onClose}>
      {(close) => (<form onSubmit={save}>
        <label className="lbl" htmlFor="c-name">Name</label><input id="c-name" className="field" placeholder="e.g. Beer" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        <label className="lbl" htmlFor="c-st">Send orders to</label>
        <select id="c-st" className="field" value={station} onChange={(e) => setStation(e.target.value)}>{STATIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        {err && <div className="err">{err}</div>}
        <Footer><Btn onClick={close}>Cancel</Btn><Btn type="submit" variant="primary" disabled={!name.trim()}>Save category</Btn></Footer>
      </form>)}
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
    <Modal title={item ? `Edit ${item.name}` : 'Add item'} tone="orange" sub={item ? 'Changes show on every till straight away.' : 'It shows on the till as soon as you save.'} onClose={onClose} width={560}>
      {(close) => (<form onSubmit={save}>
        <label className="lbl" htmlFor="i-name">Name</label><input id="i-name" className="field" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required autoFocus={!item} />
        <label className="lbl" htmlFor="i-cat">Category</label>
        <select id="i-cat" className="field" value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <div style={{ display: 'flex', gap: 10 }}>
          <div style={{ flex: 1 }}><label className="lbl" htmlFor="i-price">Price (UGX)</label><input id="i-price" className="field num" inputMode="numeric" value={f.price} onChange={(e) => setF({ ...f, price: fmt(e.target.value) })} required /></div>
          <div style={{ flex: 1 }}><label className="lbl" htmlFor="i-cost">Cost (optional)</label><input id="i-cost" className="field num" inputMode="numeric" value={f.cost} onChange={(e) => setF({ ...f, cost: fmt(e.target.value) })} /></div>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 16, fontSize: 14, fontWeight: 600 }}>
          <input type="checkbox" checked={f.trackStock} onChange={(e) => setF({ ...f, trackStock: e.target.checked })} style={{ width: 18, height: 18, accentColor: '#ea580c' }} />Count stock for this item
        </label>
        {f.trackStock && <div style={{ display: 'flex', gap: 10 }}>
          <div style={{ flex: 1 }}><label className="lbl" htmlFor="i-unit">Unit</label><input id="i-unit" className="field" placeholder="bottle, tot, pc" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} /></div>
          <div style={{ flex: 1 }}><label className="lbl" htmlFor="i-re">Reorder at</label><input id="i-re" className="field num" inputMode="numeric" value={f.reorder} onChange={(e) => setF({ ...f, reorder: e.target.value.replace(/\D/g, '') })} /></div>
          {!item && <div style={{ flex: 1 }}><label className="lbl" htmlFor="i-open">In stock now</label><input id="i-open" className="field num" inputMode="decimal" value={f.opening} onChange={(e) => setF({ ...f, opening: e.target.value.replace(/[^\d.]/g, '') })} /></div>}
        </div>}
        {item && <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12, fontSize: 14, fontWeight: 600 }}>
          <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} style={{ width: 18, height: 18, accentColor: '#ea580c' }} />Show on the till
        </label>}
        {err && <div className="err">{err}</div>}
        <Footer hint={!f.name.trim() ? 'Enter a name' : !f.price ? 'Enter a price' : undefined}>
          <Btn onClick={close}>Cancel</Btn>
          <Btn type="submit" variant="primary" disabled={busy || !f.name.trim() || !f.price}>{busy ? 'Saving…' : item ? 'Save changes' : 'Add item'}</Btn>
        </Footer>
      </form>)}
    </Modal>
  );
}

function StockForm({ branchId, item, move, onDone, onClose }: { branchId: string; item: Item; move: 'received' | 'damaged' | 'count_adjust'; onDone: () => void; onClose: () => void }) {
  const [qty, setQty] = useState(''); const [reason, setReason] = useState(''); const [cost, setCost] = useState(item.cost != null ? String(item.cost) : ''); const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const n = Number(qty || 0);
  const delta = move === 'count_adjust' ? n - item.stock : n;
  const save = async (e: FormEvent) => {
    e.preventDefault(); setErr(null); setBusy(true);
    try { await api('/stock/movements', { body: { branchId, productId: item.id, kind: move, quantity: delta, reason: reason || undefined, unitCost: move === 'received' && cost ? Number(cost) : undefined } }); onDone(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const blocker = !qty ? (move === 'count_adjust' ? 'Enter what you counted' : 'Enter how many') : move === 'count_adjust' && delta === 0 ? 'That is already the stock level' : move !== 'received' && !reason.trim() ? 'Say why' : '';
  const T = { received: ['Restock', 'orange', 'How many came in?', 'Note (optional)', 'Supplier, invoice number…'], damaged: ['Record damaged', 'red', 'How many are damaged?', 'What happened?', 'Broken in the crate'], count_adjust: ['Count stock', 'orange', 'How many did you count?', 'Why is it different?', 'Counted after closing'] }[move];
  return (
    <Modal title={`${T[0]}: ${item.name}`} tone={T[1] as 'orange' | 'red'} sub={`${item.stock} ${item.unit} in stock now`} icon={move === 'received' ? <PackagePlus /> : move === 'damaged' ? <PackageMinus /> : <Scale />} onClose={onClose}>
      {(close) => (<form onSubmit={save} className="space-y-4">
        <Field label={T[2]} htmlFor="s-qty"><Input id="s-qty" className="h-12 text-lg tabular-nums" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ''))} autoFocus /></Field>
        {qty && <p className="text-sm text-stone-600">New stock level: <strong className="tabular-nums">{move === 'count_adjust' ? n : move === 'received' ? item.stock + n : item.stock - n} {item.unit}</strong>{move === 'count_adjust' && delta !== 0 && <span className={delta < 0 ? 'text-red-600' : 'text-green-700'}> ({delta > 0 ? '+' : ''}{delta})</span>}</p>}
        {move === 'received' && <Field label="Cost each (UGX)" htmlFor="s-cost" hint="Updates the item's cost for profit reports."><MoneyInput id="s-cost" value={cost} onChange={setCost} /></Field>}
        <Field label={T[3]} htmlFor="s-why"><Input id="s-why" placeholder={T[4]} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        {err && <Notice tone="red">{err}</Notice>}
        <Footer hint={blocker}>
          <Btn onClick={close}>Cancel</Btn>
          <Btn type="submit" variant={move === 'damaged' ? 'danger' : 'primary'} disabled={busy || !!blocker}>{move === 'received' ? `Add ${qty || ''} to stock` : move === 'damaged' ? `Take ${qty || ''} off stock` : 'Save count'}</Btn>
        </Footer>
      </form>)}
    </Modal>
  );
}

function ManageCategories({ cats, products, onNew, onChanged, onClose }: { cats: Cat[]; products: Item[]; onNew: () => void; onChanged: () => void; onClose: () => void }) {
  const toast = useToast();
  const [list, setList] = useState(cats);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  useEffect(() => setList(cats), [cats]);
  const count = (id: string) => products.filter((p) => p.category_id === id).length;
  const patch = async (id: string, body: Record<string, unknown>, msg?: string) => {
    try { await api(`/categories/${id}`, { method: 'PATCH', body }); if (msg) toast(msg); onChanged(); } catch (e) { toast((e as Error).message, 'err'); }
  };
  const move = async (i: number, d: -1 | 1) => {
    const n = [...list]; const j = i + d; if (j < 0 || j >= n.length) return;
    [n[i], n[j]] = [n[j]!, n[i]!]; setList(n);
    await Promise.all(n.map((c, k) => api(`/categories/${c.id}`, { method: 'PATCH', body: { sort: k } })));
    onChanged();
  };
  return (
    <Modal title="Manage categories" tone="orange" icon={<FolderTree />} sub="Rename, reorder, choose where tickets print, or hide a category from the till." onClose={onClose} width={640}>
      {(close) => (<>
        <ul className="divide-y divide-stone-100 rounded-lg border border-gray-200">
          {list.map((c, i) => (
            <li key={c.id} className={`flex flex-wrap items-center gap-2 px-3 py-2.5 ${c.active === false ? 'opacity-60' : ''}`}>
              <div className="flex flex-col">
                <button type="button" aria-label={`Move ${c.name} up`} disabled={i === 0} onClick={() => void move(i, -1)} className="text-stone-400 hover:text-stone-900 disabled:opacity-20"><ArrowUp className="h-3.5 w-3.5" /></button>
                <button type="button" aria-label={`Move ${c.name} down`} disabled={i === list.length - 1} onClick={() => void move(i, 1)} className="text-stone-400 hover:text-stone-900 disabled:opacity-20"><ArrowDown className="h-3.5 w-3.5" /></button>
              </div>
              {editing === c.id ? (
                <form className="flex flex-1 gap-1.5" onSubmit={(e) => { e.preventDefault(); void patch(c.id, { name: name.trim() }, 'Renamed'); setEditing(null); }}>
                  <Input autoFocus className="h-9" value={name} onChange={(e) => setName(e.target.value)} />
                  <Btn type="submit" size="sm" variant="primary" disabled={!name.trim()}>Save</Btn>
                  <Btn size="sm" onClick={() => setEditing(null)}>Cancel</Btn>
                </form>
              ) : (
                <span className="min-w-0 flex-1"><span className="font-semibold">{c.name}</span><span className="block text-xs text-stone-500">{count(c.id)} item{count(c.id) === 1 ? '' : 's'}{c.active === false ? ' · hidden from the till' : ''}</span></span>
              )}
              <select aria-label={`Tickets for ${c.name}`} className="h-8 rounded-lg border border-gray-300 bg-white px-2 text-xs" value={c.station} onChange={(e) => void patch(c.id, { station: e.target.value }, 'Saved')}>{STATIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              {editing !== c.id && <Btn size="sm" onClick={() => { setEditing(c.id); setName(c.name); }}><Pencil />Rename</Btn>}
              <Btn size="sm" onClick={() => void patch(c.id, { active: c.active === false }, c.active === false ? 'Shown on the till' : 'Hidden from the till')}>{c.active === false ? <><Eye />Show</> : <><EyeOff />Hide</>}</Btn>
              <Btn size="sm" className="border-red-200 text-red-700 hover:bg-red-50" disabled={count(c.id) > 0} title={count(c.id) ? 'Move or remove its items first' : undefined}
                onClick={async () => { try { await api(`/categories/${c.id}`, { method: 'DELETE' }); toast('Category deleted'); onChanged(); } catch (e) { toast((e as Error).message, 'err'); } }}><Trash2 />Delete</Btn>
            </li>
          ))}
        </ul>
        <Footer><Btn onClick={close}>Close</Btn><Btn variant="primary" onClick={onNew}><Plus />New category</Btn></Footer>
      </>)}
    </Modal>
  );
}

function BulkPrice({ cats, products, selected, onDone, onClose }: { cats: Cat[]; products: Item[]; selected: string[]; onDone: (n: number) => void; onClose: () => void }) {
  const [scope, setScope] = useState<string[]>([]);
  const [target, setTarget] = useState<'price' | 'cost' | 'both'>('price');
  const [mode, setMode] = useState<'percent' | 'amount'>('percent');
  const [dir, setDir] = useState<'up' | 'down'>('up');
  const [value, setValue] = useState('');
  const [round, setRound] = useState('100');
  const [preview, setPreview] = useState<{ id: string; name: string; price: number; newPrice: number; cost: number | null; newCost: number | null }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const body = () => ({ ...(selected.length ? { productIds: selected } : scope.length ? { categoryIds: scope } : {}), target, mode, direction: dir, value: Number(value), roundTo: Number(round) });
  useEffect(() => {
    if (!Number(value)) { setPreview(null); return; }
    const t = setTimeout(() => api<{ changes: NonNullable<typeof preview> }>('/products/bulk-price', { body: { ...body(), preview: true } }).then((r) => setPreview(r.changes)).catch((e) => setErr((e as Error).message)), 250);
    return () => clearTimeout(t);
  }, [value, target, mode, dir, round, scope.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const apply = async () => { setBusy(true); try { const r = await api<{ changes: unknown[] }>('/products/bulk-price', { body: body() }); onDone(r.changes.length); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const count = selected.length || (scope.length ? products.filter((p) => scope.includes(p.category_id) && p.active).length : products.filter((p) => p.active).length);
  return (
    <Modal title="Bulk price update" tone="orange" icon={<Percent />} sub={selected.length ? `${selected.length} selected items` : 'Raise or lower many prices at once. You see the result before it is saved.'} onClose={onClose} width={640}>
      {(close) => (<div className="space-y-4">
        {!selected.length && (
          <Field label="Apply to">
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setScope([])} className={`h-9 rounded-full px-3.5 text-sm font-medium ${!scope.length ? 'bg-orange-500 text-white' : 'bg-white ring-1 ring-stone-200'}`}>All categories</button>
              {cats.map((c) => <button key={c.id} type="button" onClick={() => setScope((s) => (s.includes(c.id) ? s.filter((x) => x !== c.id) : [...s, c.id]))} className={`h-9 rounded-full px-3.5 text-sm font-medium ${scope.includes(c.id) ? 'bg-orange-500 text-white' : 'bg-white ring-1 ring-stone-200'}`}>{c.name}</button>)}
            </div>
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Change"><Seg label="Change" value={target} onChange={setTarget} items={[['price', 'Selling price'], ['cost', 'Cost price'], ['both', 'Both']]} /></Field>
          <Field label="Direction"><Seg label="Direction" value={dir} onChange={setDir} items={[['up', 'Increase'], ['down', 'Decrease']]} /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="By"><Seg label="Change type" value={mode} onChange={(v) => { setMode(v); setValue(''); }} items={[['percent', '%'], ['amount', 'UGX']]} /></Field>
          <Field label={mode === 'percent' ? 'Percent' : 'Amount (UGX)'} htmlFor="bp-v">{mode === 'percent' ? <Input id="bp-v" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, '').slice(0, 6))} placeholder="e.g. 10" /> : <MoneyInput id="bp-v" value={value} onChange={setValue} placeholder="e.g. 500" />}</Field>
          <Field label="Round to the nearest" htmlFor="bp-r"><select id="bp-r" className="h-10 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm" value={round} onChange={(e) => setRound(e.target.value)}>{['1', '50', '100', '500', '1000'].map((v) => <option key={v} value={v}>{Number(v).toLocaleString('en-US')}</option>)}</select></Field>
        </div>
        {preview && (
          <Field label={`Preview · ${preview.length} items`}>
            <div className="max-h-60 overflow-auto rounded-lg border border-gray-200">
              <table className="w-full text-sm"><tbody>{preview.map((c) => (
                <tr key={c.id} className="border-t border-stone-100 first:border-0"><td className="px-3 py-1.5">{c.name}</td>
                  {target !== 'cost' && <td className="px-3 text-right tabular-nums"><span className="text-stone-400 line-through">{ugx(c.price)}</span> → <strong>{ugx(c.newPrice)}</strong></td>}
                  {target !== 'price' && <td className="px-3 text-right tabular-nums text-stone-600">{c.cost == null ? 'no cost' : <>cost {ugx(c.cost)} → {ugx(c.newCost ?? 0)}</>}</td>}</tr>
              ))}</tbody></table>
            </div>
          </Field>
        )}
        {err && <Notice tone="red">{err}</Notice>}
        <Footer hint={!Number(value) ? 'Enter how much to change by' : undefined}>
          <Btn onClick={close}>Cancel</Btn>
          <Btn variant="primary" disabled={busy || !Number(value) || !count} onClick={() => void apply()}>{busy ? 'Updating…' : `Update ${preview?.length ?? count} items`}</Btn>
        </Footer>
      </div>)}
    </Modal>
  );
}

function BulkEdit({ cats, items, onDone, onClose }: { cats: Cat[]; items: Item[]; onDone: (n: number) => void; onClose: () => void }) {
  const [catId, setCatId] = useState('');
  const [reorder, setReorder] = useState('');
  const [onTill, setOnTill] = useState<'' | 'show' | 'hide'>('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const any = !!(catId || reorder || onTill);
  const go = async () => {
    setBusy(true); setErr(null);
    try {
      for (const i of items) await api(`/products/${i.id}`, { method: 'PATCH', body: { ...(catId ? { categoryId: catId } : {}), ...(reorder ? { reorderLevel: Number(reorder) } : {}), ...(onTill ? { active: onTill === 'show' } : {}) } });
      onDone(items.length);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Edit ${items.length} items`} tone="orange" icon={<Pencil />} sub="Only the fields you fill in are changed. Leave the rest as they are." onClose={onClose}>
      {(close) => (<div className="space-y-4">
        <Field label="Move to category" htmlFor="be-c"><select id="be-c" className="h-10 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm" value={catId} onChange={(e) => setCatId(e.target.value)}><option value="">Keep as it is</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Low-stock alert at" htmlFor="be-r"><Input id="be-r" inputMode="numeric" placeholder="Keep as it is" value={reorder} onChange={(e) => setReorder(e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="On the till"><Seg label="On the till" value={onTill} onChange={setOnTill} items={[['', 'Keep'], ['show', 'Show'], ['hide', 'Hide']]} /></Field>
        {err && <Notice tone="red">{err}</Notice>}
        <Footer hint={!any ? 'Change at least one thing' : undefined}><Btn onClick={close}>Cancel</Btn><Btn variant="primary" disabled={!any || busy} onClick={() => void go()}>{busy ? 'Saving…' : 'Save changes'}</Btn></Footer>
      </div>)}
    </Modal>
  );
}

function ResetStock({ branchId, count, onDone, onClose }: { branchId: string; count: number; onDone: (n: number) => void; onClose: () => void }) {
  const [typed, setTyped] = useState(''); const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title="Reset all stock to 0" tone="red" icon={<RotateCcw />} sub={`${count} counted items at this branch`} onClose={onClose}>
      {(close) => (<div className="space-y-4">
        <Notice tone="red">Every counted item is set to 0. Use this before a full stock-take, then enter what you count. Each change is kept in the item's history.</Notice>
        <Field label="Why?" htmlFor="rs-w"><Input id="rs-w" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Starting a fresh stock-take" /></Field>
        <Field label={<>Type <strong>RESET</strong> to confirm</>} htmlFor="rs-c"><Input id="rs-c" className="font-mono" value={typed} onChange={(e) => setTyped(e.target.value)} /></Field>
        {err && <Notice tone="red">{err}</Notice>}
        <Footer hint={typed !== 'RESET' ? 'Type RESET in capitals' : undefined}>
          <Btn onClick={close}>Keep stock</Btn>
          <Btn variant="danger" disabled={typed !== 'RESET' || busy} onClick={async () => { setBusy(true); try { const r = await api<{ items: number }>('/stock/reset', { body: { confirm: typed, branchId, reason: reason || undefined } }); onDone(r.items); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } }}>Reset {count} items to 0</Btn>
        </Footer>
      </div>)}
    </Modal>
  );
}

const KIND: Record<string, string> = { opening: 'Opening stock', received: 'Restocked', sale_reversed: 'Back from a sale', damaged: 'Damaged', count_adjust: 'Stock count', correction: 'Sale corrected', transfer_in: 'Transfer in', transfer_out: 'Transfer out' };

function ProductSheet({ item, catName, canEdit, canStock, onAction, onChanged, onClose }: { item: Item; catName: string; canEdit: boolean; canStock: boolean; onAction: (a: 'edit' | 'received' | 'damaged' | 'count_adjust') => void; onChanged: (msg?: string) => void; onClose: () => void }) {
  const [h, setH] = useState<{ movements: { kind: string; quantity: number; reason: string | null; created_at: string; by: string | null }[]; sold: { day: string; qty: number; sales: number }[] } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  useEffect(() => { api<NonNullable<typeof h>>(`/products/${item.id}/history`).then(setH).catch(() => {}); }, [item.id]);
  const margin = item.cost != null ? item.price - item.cost : null;
  const soldQty = h?.sold.reduce((a, d) => a + d.qty, 0) ?? 0;
  const max = Math.max(1, ...(h?.sold.map((d) => d.qty) ?? [1]));
  return (
    <Modal title={item.name} sub={`${catName} · ${item.unit}${item.active ? '' : ' · hidden from the till'}`} onClose={onClose} width={640}>
      {(close) => (<div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[['Selling price', ugx(item.price)], ['Costs us', item.cost != null ? ugx(item.cost) : '—'], ['Margin per unit', margin != null ? `${ugx(margin)} · ${item.price ? Math.round((margin / item.price) * 100) : 0}%` : '—'], ['In stock', item.track_stock ? `${item.stock}` : 'Not counted']].map(([l, v]) => (
            <div key={l} className="rounded-xl border border-gray-200 bg-gray-50 p-2.5"><p className="text-[11px] uppercase tracking-wide text-gray-500">{l}</p><p className="text-base font-bold tabular-nums">{v}</p></div>
          ))}
        </div>
        <Field label={`Sold in the last 30 days · ${soldQty}`}>
          {!h ? <div className="skeleton h-20" /> : !h.sold.length ? <p className="text-sm text-stone-500">Not sold in the last 30 days.</p> : (
            <div className="flex h-24 items-end gap-1 rounded-lg border border-gray-200 p-2">{h.sold.map((d) => <div key={d.day} title={`${d.day}: ${d.qty}`} className="flex-1 rounded-t bg-orange-500" style={{ height: `${(d.qty / max) * 100}%`, minHeight: 3 }} />)}</div>
          )}
        </Field>
        {item.track_stock && (
          <Field label="Stock history">
            {!h ? <div className="skeleton h-16" /> : !h.movements.length ? <p className="text-sm text-stone-500">No stock changes yet.</p> : (
              <ul className="max-h-48 divide-y divide-stone-100 overflow-auto rounded-lg border border-gray-200 px-3 text-sm">
                {h.movements.map((m, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0"><span className="font-medium">{KIND[m.kind] ?? m.kind}</span><span className="block truncate text-xs text-stone-500">{new Date(m.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{m.by ? ` · ${m.by}` : ''}{m.reason ? ` · ${m.reason}` : ''}</span></span>
                    <span className={`font-semibold tabular-nums ${m.quantity < 0 ? 'text-red-600' : 'text-green-700'}`}>{m.quantity > 0 ? '+' : ''}{m.quantity}</span>
                  </li>
                ))}
              </ul>
            )}
          </Field>
        )}
        {confirmRemove && (
          <Notice tone="red">
            <p className="m-0">Remove {item.name}? If it has ever been sold or stocked it is hidden from the till and kept for reports; otherwise it is deleted.</p>
            <div className="mt-2 flex justify-end gap-2"><Btn size="sm" onClick={() => setConfirmRemove(false)}>Keep it</Btn>
              <Btn size="sm" variant="danger" onClick={async () => { const r = await api<{ removed: string }>(`/products/${item.id}`, { method: 'DELETE' }); onChanged(r.removed === 'deleted' ? `${item.name} deleted` : `${item.name} hidden from the till`); }}>Remove</Btn></div>
          </Notice>
        )}
        <div className="-mx-6 -mb-6 mt-5 flex flex-wrap justify-between gap-2 rounded-b-3xl border-t border-stone-200/80 bg-white/60 px-6 pb-5 pt-3">
          <div className="flex flex-wrap gap-2">
            {canEdit && <Btn className="border-red-200 text-red-700 hover:bg-red-50" onClick={() => setConfirmRemove(true)}><Trash2 />Remove</Btn>}
            {canEdit && <Btn onClick={async () => { await api(`/products/${item.id}`, { method: 'PATCH', body: { active: !item.active } }); onChanged(item.active ? 'Hidden from the till' : 'Shown on the till'); }}>{item.active ? <><EyeOff />Hide from till</> : <><Eye />Show on till</>}</Btn>}
          </div>
          <div className="flex flex-wrap gap-2">
            {canStock && item.track_stock && <Btn onClick={() => onAction('damaged')}><PackageMinus />Damaged</Btn>}
            {canStock && item.track_stock && <Btn onClick={() => onAction('count_adjust')}><Scale />Count</Btn>}
            {canStock && item.track_stock && <Btn className="border-orange-300 text-orange-800 hover:bg-orange-50" onClick={() => onAction('received')}><PackagePlus />Restock</Btn>}
            {canEdit ? <Btn variant="primary" onClick={() => onAction('edit')}><Pencil />Edit product</Btn> : <Btn onClick={close}>Close</Btn>}
          </div>
        </div>
      </div>)}
    </Modal>
  );
}
