import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatMoney } from '../shared';
import { store } from '../lib/api';
import { can, useMe } from '../lib/me';
import { sync, useTill, useTillSync } from '../lib/till';
import { Card, PageHero } from '../components/AppShell';
import { Modal, Pill, Tabs } from '../components/ui';
import { CloseBillDialog, MergeDialog, MoveDialog, SplitDialog } from '../components/OrderActions';
import { PrintPortal, receiptFrom, type ReceiptData } from '../components/Receipt';
import { OpenDay, PosScreen } from './PosScreen';
import { Btn } from '../components/form';
import { ArrowRightLeft, Combine, Printer, RefreshCw, Split as SplitIcon } from 'lucide-react';

const ugx = (n: number) => formatMoney(n).replace('UGX ', '');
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

export function Pos() {
  const device = useMemo(() => store.device, []);
  useTillSync(!!device);
  const t = useTill();
  if (!device) return <NeedsTill />;
  if (!t.snap) return (<><PageHero title="Point of Sale" sub="Loading the till…"><SyncPill /></PageHero><Card><div className="skeleton" style={{ height: 200 }} /></Card></>);
  if (!t.snap.day) return <OpenDay />;
  return <PosScreen />;
}

export function WaitingList() {
  const { me } = useMe();
  const device = useMemo(() => store.device, []);
  useTillSync(!!device);
  const t = useTill();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [mine, setMine] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | { kind: 'move' | 'split' | 'cancel' | 'walkout'; id: string } | { kind: 'merge'; id?: string }>(null);
  const [printing, setPrinting] = useState<ReceiptData | null>(null);
  if (!device) return <NeedsTill />;
  const snap = t.snap;
  const all = snap?.orders ?? [];
  const term = q.trim().toLowerCase();
  const orders = all.filter((o) => (!mine || o.waiter_id === me?.user.id)
    && (!term || [o.table_label, o.waiter, o.receipt_no, o.customer_name, ...o.lines.map((l) => l.name)].some((v) => v?.toLowerCase().includes(term))));
  const tableCounts = all.reduce<Record<string, number>>((m, o) => { if (o.table_id) m[o.table_id] = (m[o.table_id] ?? 0) + 1; return m; }, {});
  const owed = all.reduce((a, o) => a + o.total - (o.paid ?? 0), 0);
  const paid = all.reduce((a, o) => a + (o.paid ?? 0), 0);
  const mins = (iso: string) => (Date.now() - new Date(iso).getTime()) / 60000;
  const detail = open ? all.find((o) => o.id === open) : undefined;
  const dOrder = dialog && 'id' in dialog && dialog.id ? all.find((o) => o.id === dialog.id) : undefined;

  return (<>
    <PageHero title="Waiting List" sub={`${all.length} open ${all.length === 1 ? 'bill' : 'bills'} · still to collect ${formatMoney(owed)}${paid ? ` · ${ugx(paid)} already paid` : ''}`}>
      <SyncPill />
      <button className="btn-ghost-dark" onClick={() => setDialog({ kind: 'merge' })} disabled={all.length < 2}>Merge tables</button>
    </PageHero>
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
      <input aria-label="Search by table, waiter or item" className="field glass" style={{ height: 44, flex: '1 1 260px', maxWidth: 380 }} placeholder="Search by table, waiter or item…" value={q} onChange={(e) => setQ(e.target.value)} />
      <Tabs label="Show" value={mine ? 'mine' : 'all'} onChange={(v) => setMine(v === 'mine')} items={[{ value: 'all', label: `Everyone · ${all.length}` }, { value: 'mine', label: `Mine · ${all.filter((o) => o.waiter_id === me?.user.id).length}` }]} />
    </div>
    {t.rejected.length > 0 && (
      <Card title="Not accepted by the server">
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: '#b91c1c' }}>{t.rejected.slice(0, 5).map((r) => <li key={r.id}>{new Date(r.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · {r.error}</li>)}</ul>
      </Card>
    )}
    <div className="stagger" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
      {orders.map((o, i) => {
        const m = mins(o.opened_at), left = o.total - (o.paid ?? 0), dup = o.table_id && tableCounts[o.table_id]! > 1;
        const edge = dup ? '#f59e0b' : m > 120 ? 'rgba(220,38,38,.5)' : m > 60 ? 'rgba(245,158,11,.5)' : undefined;
        return (
          <article key={o.id} className="glass" style={{ ['--i' as string]: Math.min(i, 12), borderRadius: 18, padding: 14, border: edge ? `1.5px solid ${edge}` : undefined, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button onClick={() => setOpen(o.id)} style={{ border: 'none', background: 'none', padding: 0, textAlign: 'left' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ fontSize: 17, fontWeight: 700 }}>{o.table_label ?? 'No table'}</span><span className="num" style={{ fontSize: 12, fontWeight: 600, color: m > 60 ? '#b45309' : '#8a8799' }}>{since(o.opened_at)}</span></div>
              <div style={{ fontSize: 13, color: '#6b6878', marginTop: 2 }}>{o.waiter} · {o.receipt_no}{o.pending ? ' · not sent yet' : ''}</div>
              <div style={{ fontSize: 12, color: '#8a8799', marginTop: 4 }} className="truncate">{o.lines.filter((l) => !l.voided).map((l) => `${l.quantity}× ${l.name}`).join(', ')}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 8 }}>
                <span className="num" style={{ fontSize: 18, fontWeight: 800 }}>{formatMoney(left)}</span>
                {(o.paid ?? 0) > 0 && <span className="num" style={{ fontSize: 12, color: '#15803d', fontWeight: 600 }}>{ugx(o.paid!)} paid</span>}
              </div>
              {dup && <div style={{ marginTop: 4, fontSize: 12, fontWeight: 600, color: '#92400e' }}>This table has two bills. Merge them.</div>}
            </button>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn-ink" style={{ flex: 1, height: 38, fontSize: 13 }} onClick={() => nav(`/app/pos?order=${o.id}`)}>Open</button>
              <button className="btn-outline" style={{ height: 38, fontSize: 13 }} onClick={() => setDialog({ kind: 'move', id: o.id })}>Move</button>
              <button className="btn-outline" style={{ height: 38, fontSize: 13 }} onClick={() => setOpen(o.id)}>More</button>
            </div>
          </article>
        );
      })}
    </div>
    {!orders.length && <Card><p style={{ margin: 0, fontSize: 14, color: '#6b6878' }}>{all.length ? 'No bills match.' : 'No orders in the waiting list. Saved orders appear here.'}</p></Card>}

    {detail && (
      <Modal title={detail.table_label ?? detail.receipt_no} sub={`${detail.waiter} · ${detail.receipt_no} · open ${since(detail.opened_at)}`} onClose={() => setOpen(null)} width={600}>
        {(close) => (<>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, fontSize: 14 }}>
            {detail.lines.map((l) => (
              <li key={l.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '7px 0', borderTop: '1px solid rgba(22,20,31,.06)', color: l.voided ? '#8a8799' : undefined, textDecoration: l.voided ? 'line-through' : 'none' }}>
                <span>{l.quantity} × {l.name}{l.note && <span style={{ display: 'block', fontSize: 12, color: '#c2410c' }}>{l.note}</span>}
                  {l.prep_status && l.station !== 'none' && !l.voided && <span style={{ marginLeft: 6 }}><Pill tone={l.prep_status === 'ready' ? 'green' : l.prep_status === 'served' ? 'gray' : 'amber'}>{({ new: 'sent', preparing: 'cooking', ready: 'ready', served: 'served' } as Record<string, string>)[l.prep_status]}</Pill></span>}</span>
                <span className="num">{ugx(l.unit_price * l.quantity - (l.discount ?? 0))}</span>
              </li>
            ))}
          </ul>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, margin: '12px 0' }}>
            {[['Total bill', detail.total], ['Paid so far', detail.paid ?? 0], ['Remaining', detail.total - (detail.paid ?? 0)]].map(([l, v]) => (
              <div key={l as string} style={{ padding: 10, borderRadius: 12, background: 'rgba(22,20,31,.04)' }}><div style={{ fontSize: 12, color: '#6b6878' }}>{l}</div><div className="num" style={{ fontWeight: 800 }}>{ugx(v as number)}</div></div>
            ))}
          </div>
          <div className="-mx-6 -mb-6 mt-5 space-y-2 rounded-b-3xl border-t border-stone-200/80 bg-white/60 px-6 pb-5 pt-3">
            <div className="flex flex-wrap gap-2">
              <Btn onClick={() => { close(); setDialog({ kind: 'split', id: detail.id }); }}><SplitIcon />Split the bill</Btn>
              <Btn onClick={() => { close(); setDialog({ kind: 'move', id: detail.id }); }}><ArrowRightLeft />Change table or waiter</Btn>
              <Btn onClick={() => { close(); setDialog({ kind: 'merge', id: detail.id }); }}><Combine />Merge</Btn>
              <Btn onClick={() => snap && setPrinting(receiptFrom(snap, detail, { kind: 'bill' }))}><Printer />Print bill</Btn>
              <Btn onClick={() => void sync()}><RefreshCw />Refresh</Btn>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Btn className="border-red-200 text-red-700 hover:bg-red-50" onClick={() => { close(); setDialog({ kind: 'walkout', id: detail.id }); }}>Walked out</Btn>
              <Btn className="border-red-200 text-red-700 hover:bg-red-50" onClick={() => { close(); setDialog({ kind: 'cancel', id: detail.id }); }}>Cancel order</Btn>
              <Btn variant="primary" onClick={() => nav(`/app/pos?order=${detail.id}`)}>Open to add or pay</Btn>
            </div>
          </div>
        </>)}
      </Modal>
    )}
    {dialog?.kind === 'move' && dOrder && <MoveDialog order={dOrder} onClose={() => setDialog(null)} />}
    {dialog?.kind === 'merge' && <MergeDialog start={dOrder} onClose={() => setDialog(null)} />}
    {dialog?.kind === 'split' && dOrder && <SplitDialog orderId={dOrder.id} onClose={() => setDialog(null)} onFullyPaid={() => setDialog(null)} />}
    {(dialog?.kind === 'cancel' || dialog?.kind === 'walkout') && dOrder && <CloseBillDialog order={dOrder} kind={dialog.kind} onClose={() => setDialog(null)} onDone={() => setDialog(null)} />}
    {printing && <PrintPortal r={printing} onDone={() => setPrinting(null)} />}
  </>);
}
