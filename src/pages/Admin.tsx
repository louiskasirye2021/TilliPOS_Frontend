/**
 * Admin, in sections like our earlier POS: Overview, Tills, Tables, Receipts & tax,
 * Payments, Manager approval, Branches and the Activity log.
 */
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity, Ban, Building2, CreditCard, FileSpreadsheet, LayoutDashboard, MonitorSmartphone, Pencil, Plus, Receipt, Search, ShieldCheck, Table2, Trash2, X,
} from 'lucide-react';
import { api, store, type DeviceInfo } from '../lib/api';
import { can, useMe } from '../lib/me';
import { nice, today } from '../lib/dates';
import { downloadXlsx } from '../lib/exporters';
import { PageHero } from '../components/AppShell';
import { Modal, Pill, useToast } from '../components/ui';
import { Btn, Field, Footer, Input, Notice, Seg } from '../components/form';

interface DeviceRow { id: string; name: string; number: number; branch_name: string; blocked_at: string | null; last_seen_at: string | null }
interface TableRow { id: string; name: string; area: string | null; colour: string | null; seats: number | null; active?: boolean }
interface Settings { receipt?: { header: string; footer: string; showWaiter: boolean; paperWidth: '58' | '80' }; payments?: { methods: string[]; mtnNumber?: string | null; airtelNumber?: string | null; requireReference: boolean } }
type Section = 'overview' | 'tills' | 'tables' | 'receipts' | 'payments' | 'approval' | 'branches' | 'activity';
const SECTIONS: [Section, string, ReactNode][] = [
  ['overview', 'Overview', <LayoutDashboard key="o" />], ['tills', 'Tills', <MonitorSmartphone key="t" />], ['tables', 'Orders & tables', <Table2 key="b" />],
  ['receipts', 'Receipts & tax', <Receipt key="r" />], ['payments', 'Payments', <CreditCard key="p" />], ['approval', 'Manager approval', <ShieldCheck key="a" />],
  ['branches', 'Branches', <Building2 key="br" />], ['activity', 'Activity log', <Activity key="ac" />],
];
const METHODS: [string, string][] = [['cash', 'Cash'], ['mtn', 'MTN MoMo'], ['airtel', 'Airtel Money'], ['card', 'Card'], ['bank', 'Bank transfer'], ['credit', 'Credit (pay later)']];
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never');
const Panel = ({ title, sub, right, children }: { title: string; sub?: string; right?: ReactNode; children: ReactNode }) => (
  <section className="glass rise rounded-[20px] p-5">
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div><h3 className="m-0 text-base font-semibold">{title}</h3>{sub && <p className="m-0 mt-0.5 text-[13px] text-stone-500">{sub}</p>}</div>{right}</div>
    {children}
  </section>
);

export function Admin() {
  const { me } = useMe();
  const [section, setSection] = useState<Section>(() => (sessionStorage.getItem('tilli.adminSection') as Section) || 'overview');
  useEffect(() => { sessionStorage.setItem('tilli.adminSection', section); }, [section]);
  if (!me) return null;
  return (<>
    <PageHero title="Admin" sub={`${me.business.name} · settings, tills and the activity log`} />
    <div className="flex flex-col gap-3 lg:flex-row">
      <nav aria-label="Admin sections" className="glass flex shrink-0 gap-1 overflow-x-auto rounded-[18px] p-2 lg:w-56 lg:flex-col">
        {SECTIONS.map(([k, l, icon]) => (
          <button key={k} type="button" aria-current={section === k ? 'page' : undefined} onClick={() => setSection(k)}
            className={`flex h-10 shrink-0 items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition [&_svg]:h-4 [&_svg]:w-4 ${section === k ? 'bg-stone-900 text-white' : 'text-stone-700 hover:bg-black/5'}`}>{icon}{l}</button>
        ))}
      </nav>
      <div key={section} className="page-swap min-w-0 flex-1 space-y-3">
        {section === 'overview' && <Overview go={setSection} />}
        {section === 'tills' && <Tills />}
        {section === 'tables' && <Tables />}
        {section === 'receipts' && <Receipts />}
        {section === 'payments' && <Payments />}
        {section === 'approval' && <Approval />}
        {section === 'branches' && <Branches />}
        {section === 'activity' && <ActivityLog />}
      </div>
    </div>
  </>);
}

function Overview({ go }: { go: (s: Section) => void }) {
  const { me } = useMe();
  const [d, setD] = useState<{ devices: DeviceRow[]; tables: TableRow[]; staff: { name: string; active: boolean; last_sign_in: string | null; locked: boolean }[]; activity: { action: string; created_at: string; user_name: string | null; details: Record<string, unknown> }[] } | null>(null);
  useEffect(() => {
    Promise.all([api<{ devices: DeviceRow[] }>('/devices'), api<{ tables: TableRow[] }>('/tables'), api<{ staff: NonNullable<typeof d>['staff'] }>('/staff').catch(() => ({ staff: [] })), api<{ activity: NonNullable<typeof d>['activity'] }>('/activity?limit=8').catch(() => ({ activity: [] }))])
      .then(([a, b, c, e]) => setD({ devices: a.devices, tables: b.tables, staff: c.staff, activity: e.activity })).catch(() => {});
  }, []);
  if (!me) return null;
  const cards: [string, string, Section][] = [
    ['Tills', d ? `${d.devices.filter((x) => !x.blocked_at).length}` : '–', 'tills'], ['Tables', d ? `${d.tables.filter((t) => t.active !== false).length}` : '–', 'tables'],
    ['Staff', d ? `${d.staff.filter((s) => s.active).length}` : '–', 'approval'], ['VAT', me.business.vat_registered ? 'Registered' : 'Not registered', 'receipts'],
  ];
  return (<>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {cards.map(([l, v, s], i) => <button key={l} onClick={() => go(s)} className="glass rise rounded-[20px] p-4 text-left" style={{ ['--i' as string]: i }}><p className="m-0 text-[13px] font-semibold text-stone-500">{l}</p><p className="m-0 mt-1 text-2xl font-bold">{v}</p></button>)}
    </div>
    <Panel title="Quick actions">
      <div className="flex flex-wrap gap-2">
        <Btn onClick={() => go('tills')}><MonitorSmartphone />Set up a till</Btn>
        <Btn onClick={() => go('tables')}><Table2 />Add tables</Btn>
        <Btn onClick={() => go('receipts')}><Receipt />Receipt and VAT</Btn>
        <Btn onClick={() => go('payments')}><CreditCard />Payment methods</Btn>
        <Link to="/app/staff" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-black/10 bg-white/70 px-4 text-sm font-medium hover:bg-white">Staff & PINs</Link>
        <Link to="/app/billing" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-black/10 bg-white/70 px-4 text-sm font-medium hover:bg-white">Plan & billing</Link>
      </div>
    </Panel>
    <div className="grid gap-3 lg:grid-cols-2">
      <Panel title="Recent sign-ins">
        {!d ? <div className="skeleton h-24" /> : (
          <ul className="m-0 space-y-2 p-0 text-sm">{d.staff.filter((s) => s.active).sort((a, b) => String(b.last_sign_in).localeCompare(String(a.last_sign_in))).slice(0, 6).map((s) => (
            <li key={s.name} className="flex justify-between"><span className="font-medium">{s.name}{s.locked && <span className="ml-2"><Pill tone="red">Locked</Pill></span>}</span><span className="text-stone-500">{when(s.last_sign_in)}</span></li>
          ))}</ul>
        )}
      </Panel>
      <Panel title="Activity" right={<Btn size="sm" onClick={() => go('activity')}>Open the log</Btn>}>
        {!d ? <div className="skeleton h-24" /> : !d.activity.length ? <p className="text-sm text-stone-500">Nothing yet.</p> : (
          <ul className="m-0 space-y-2 p-0 text-sm">{d.activity.map((a, i) => <li key={i} className="flex justify-between gap-3"><span className="min-w-0 truncate">{describe(a.action, a.details)}</span><span className="shrink-0 text-stone-500">{a.user_name?.split(' ')[0] ?? ''} · {when(a.created_at)}</span></li>)}</ul>
        )}
      </Panel>
    </div>
  </>);
}

function Tills() {
  const { me, signOut } = useMe();
  const nav = useNavigate();
  const toast = useToast();
  const [devices, setDevices] = useState<DeviceRow[] | null>(null);
  const [name, setName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [blocking, setBlocking] = useState<DeviceRow | null>(null);
  const thisDevice = store.device;
  const load = useCallback(() => api<{ devices: DeviceRow[] }>('/devices').then((r) => setDevices(r.devices)).catch((e) => setErr(e.message)), []);
  useEffect(() => { void load(); }, [load]);
  if (!me) return null;
  const makeTill = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const d = await api<DeviceInfo>('/devices', { body: { branchId: me.branches[0]!.id, name: name || 'Till' } });
      store.saveDevice(d);
      nav('/till', { replace: true }); // a till is shared: the owner signs out so staff use their PINs
      await signOut();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Panel title="Tills" sub={`Phones, tablets or computers that sell. ${me.subscription.plan_name} plan.`}>
      {thisDevice ? (
        <Notice tone="green">This device is <strong>{thisDevice.name}</strong>. <Link to="/till" className="font-semibold">Open the PIN screen</Link></Notice>
      ) : (
        <form onSubmit={makeTill} className="flex flex-wrap items-end gap-2.5">
          <Field className="min-w-[220px] flex-1" label="Name for this device" htmlFor="t-name"><Input id="t-name" placeholder="e.g. Till 1 · Bar" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Btn type="submit" variant="primary" size="lg" disabled={busy}>{busy ? 'Setting up…' : 'Use this device as a till'}</Btn>
        </form>
      )}
      {err && <div className="mt-3"><Notice tone="red">{err}</Notice></div>}
      <ul className="m-0 mt-4 divide-y divide-stone-100 p-0">
        {devices?.length === 0 && <li className="py-2 text-sm text-stone-500">No tills yet.</li>}
        {devices?.map((d) => (
          <li key={d.id} className="flex items-center gap-3 py-3">
            <MonitorSmartphone className="h-5 w-5 text-stone-400" />
            <div className="min-w-0 flex-1"><p className="m-0 font-semibold">{d.name} {thisDevice?.id === d.id && <Pill tone="orange">This device</Pill>}</p>
              <p className="m-0 text-[13px] text-stone-500">Till {d.number} · {d.branch_name} · {d.last_seen_at ? `last used ${when(d.last_seen_at)}` : 'not used yet'}</p></div>
            {d.blocked_at ? <Pill tone="red">Blocked</Pill> : <Btn size="sm" className="border-red-200 text-red-700 hover:bg-red-50" onClick={() => setBlocking(d)}><Ban />Block</Btn>}
          </li>
        ))}
      </ul>
      {blocking && (
        <Modal title={`Block ${blocking.name}?`} tone="red" icon={<Ban />} sub="Use this for a lost or stolen device." onClose={() => setBlocking(null)}>
          {(close) => (<>
            <Notice tone="red">It stops working straight away. Sales still waiting on it won't reach the server. This can't be undone; set the device up again as a new till if you get it back.</Notice>
            <Footer><Btn onClick={close}>Keep it</Btn><Btn variant="danger" onClick={async () => { await api(`/devices/${blocking.id}/block`, { method: 'POST' }); if (thisDevice?.id === blocking.id) store.forgetDevice(); toast(`${blocking.name} blocked`, 'warn'); close(); await load(); }}>Block this till</Btn></Footer>
          </>)}
        </Modal>
      )}
    </Panel>
  );
}

function Tables() {
  const toast = useToast();
  const [rows, setRows] = useState<TableRow[] | null>(null);
  const [f, setF] = useState({ from: '1', to: '10', colour: '', area: '' });
  const [edit, setEdit] = useState<TableRow | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api<{ tables: TableRow[] }>('/tables').then((r) => setRows(r.tables)).catch((e) => setErr(e.message)), []);
  useEffect(() => { void load(); }, [load]);
  const add = async (e: FormEvent) => {
    e.preventDefault(); setErr(null);
    const a = Number(f.from), b = Number(f.to);
    if (!(a > 0 && b >= a && b - a < 200)) { setErr('Use a range like 1 to 10'); return; }
    try { await api('/tables', { body: { tables: Array.from({ length: b - a + 1 }, (_, i) => ({ name: String(a + i), colour: f.colour.trim() || null, area: f.area.trim() || null })) } }); toast(`${b - a + 1} tables added`); await load(); }
    catch (e) { setErr((e as Error).message); }
  };
  const live = (rows ?? []).filter((t) => t.active !== false);
  const groups = [...new Set(live.map((t) => t.area ?? ''))];
  return (
    <Panel title="Orders & tables" sub="Tables staff pick on the Point of Sale. Colours show as round swatches there.">
      <form onSubmit={add} className="flex flex-wrap items-end gap-2.5">
        <Field className="w-24" label="From" htmlFor="t-from"><Input id="t-from" inputMode="numeric" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field className="w-24" label="To" htmlFor="t-to"><Input id="t-to" inputMode="numeric" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field className="min-w-[140px] flex-1" label={<>Colour <span className="font-normal text-gray-500">(optional)</span></>} htmlFor="t-col"><Input id="t-col" placeholder="Yellow" value={f.colour} onChange={(e) => setF({ ...f, colour: e.target.value })} /></Field>
        <Field className="min-w-[140px] flex-1" label={<>Area <span className="font-normal text-gray-500">(optional)</span></>} htmlFor="t-area"><Input id="t-area" placeholder="Terrace" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} /></Field>
        <Btn type="submit" variant="primary" size="lg"><Plus />Add tables</Btn>
      </form>
      {err && <div className="mt-3"><Notice tone="red">{err}</Notice></div>}
      {groups.map((g) => (
        <div key={g} className="mt-4">
          {g && <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">{g}</p>}
          <div className="flex flex-wrap gap-1.5">{live.filter((t) => (t.area ?? '') === g).map((t) => (
            <button key={t.id} onClick={() => setEdit(t)} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3 text-sm font-medium ring-1 ring-stone-200 hover:ring-orange-300">{[t.name, t.colour].filter(Boolean).join(' ')}<Pencil className="h-3 w-3 text-stone-400" /></button>
          ))}</div>
        </div>
      ))}
      {edit && <EditTable t={edit} onClose={() => setEdit(null)} onDone={(m) => { toast(m); setEdit(null); void load(); }} />}
    </Panel>
  );
}

function EditTable({ t, onClose, onDone }: { t: TableRow; onClose: () => void; onDone: (msg: string) => void }) {
  const [f, setF] = useState({ name: t.name, colour: t.colour ?? '', area: t.area ?? '', seats: t.seats ? String(t.seats) : '' });
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title={`Table ${[t.name, t.colour].filter(Boolean).join(' ')}`} tone="orange" icon={<Table2 />} onClose={onClose}>
      {(close) => (<div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Number or name" htmlFor="et-n"><Input id="et-n" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Colour" htmlFor="et-c"><Input id="et-c" value={f.colour} onChange={(e) => setF({ ...f, colour: e.target.value })} /></Field>
          <Field label="Area" htmlFor="et-a"><Input id="et-a" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} /></Field>
          <Field label="Seats" htmlFor="et-s"><Input id="et-s" inputMode="numeric" value={f.seats} onChange={(e) => setF({ ...f, seats: e.target.value.replace(/\D/g, '') })} /></Field>
        </div>
        {err && <Notice tone="red">{err}</Notice>}
        <div className="-mx-6 -mb-6 mt-5 flex flex-wrap justify-between gap-2 rounded-b-3xl border-t border-stone-200/80 bg-white/60 px-6 pb-5 pt-3">
          <Btn className="border-red-200 text-red-700 hover:bg-red-50" onClick={async () => { try { const r = await api<{ removed: string }>(`/tables/${t.id}`, { method: 'DELETE' }); onDone(r.removed === 'deleted' ? 'Table deleted' : 'Table removed from the till'); } catch (e) { setErr((e as Error).message); } }}><Trash2 />Remove table</Btn>
          <div className="flex gap-2"><Btn onClick={close}>Cancel</Btn>
            <Btn variant="primary" disabled={!f.name.trim()} onClick={async () => { try { await api(`/tables/${t.id}`, { method: 'PATCH', body: { name: f.name.trim(), colour: f.colour.trim() || null, area: f.area.trim() || null, seats: f.seats ? Number(f.seats) : null } }); onDone('Table saved'); } catch (e) { setErr((e as Error).message); } }}>Save table</Btn></div>
        </div>
      </div>)}
    </Modal>
  );
}

function useSettings() {
  const [s, setS] = useState<Settings | null>(null);
  const load = useCallback(() => api<Settings>('/settings').then(setS).catch(() => {}), []);
  useEffect(() => { void load(); }, [load]);
  return [s, load] as const;
}

function Receipts() {
  const { me, reload } = useMe();
  const toast = useToast();
  const [s] = useSettings();
  const [r, setR] = useState<NonNullable<Settings['receipt']>>({ header: '', footer: 'Thank you. Come again!', showWaiter: true, paperWidth: '80' });
  const [tin, setTin] = useState(me?.business.tin ?? '');
  const [vat, setVat] = useState(!!me?.business.vat_registered);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (s?.receipt) setR(s.receipt); }, [s]);
  if (!me) return null;
  const save = async () => {
    setErr(null);
    try {
      await api('/settings/receipt', { method: 'PUT', body: r });
      await api('/business', { method: 'PATCH', body: { tin: tin.trim() || null, vatRegistered: vat } });
      await reload(); toast('Receipt and tax saved');
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Panel title="Receipts & tax" sub="What prints on every receipt, and how VAT is shown.">
      <div className="grid gap-5 lg:grid-cols-[1fr_260px]">
        <div className="space-y-4">
          <Field label="Top of the receipt" htmlFor="rc-h" hint="Address, phone, a slogan. The business name always prints first."><Input id="rc-h" value={r.header} onChange={(e) => setR({ ...r, header: e.target.value })} placeholder="Plot 12, Kira Road · 0772 000 000" /></Field>
          <Field label="Bottom of the receipt" htmlFor="rc-f"><Input id="rc-f" value={r.footer} onChange={(e) => setR({ ...r, footer: e.target.value })} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Paper width"><Seg label="Paper width" value={r.paperWidth} onChange={(v) => setR({ ...r, paperWidth: v })} items={[['58', '58 mm'], ['80', '80 mm']]} /></Field>
            <Field label="Waiter's name on the receipt"><Seg label="Show waiter" value={r.showWaiter ? 'yes' : 'no'} onChange={(v) => setR({ ...r, showWaiter: v === 'yes' })} items={[['yes', 'Show'], ['no', 'Hide']]} /></Field>
          </div>
          <Field label="VAT"><Seg label="VAT registered" value={vat ? 'yes' : 'no'} onChange={(v) => setVat(v === 'yes')} items={[['no', 'Not VAT registered'], ['yes', 'VAT registered (18%)']]} /></Field>
          <Field label="URA TIN" htmlFor="rc-t" hint="10 digits. Prints on receipts and is needed for EFRIS."><Input id="rc-t" inputMode="numeric" maxLength={10} value={tin} onChange={(e) => setTin(e.target.value.replace(/\D/g, ''))} /></Field>
        </div>
        <div className="self-start rounded-md bg-white p-4 font-mono text-[11px] leading-relaxed text-stone-800 shadow-[0_10px_30px_-12px_rgba(22,20,31,0.3)]" style={{ width: r.paperWidth === '58' ? 200 : 250 }}>
          <p className="m-0 text-center text-sm font-bold">{me.business.name}</p>
          {r.header && <p className="m-0 text-center">{r.header}</p>}
          {tin && <p className="m-0 text-center">TIN {tin}</p>}
          <p className="m-0 border-b border-dashed border-stone-400 py-1 text-center font-bold">RECEIPT</p>
          <p className="m-0 mt-1">B1-T1-0001 · Table 5 Brown</p>{r.showWaiter && <p className="m-0">Served by: Sarah</p>}
          <p className="m-0 mt-1 flex justify-between"><span>2 × Nile Special</span><span>12,000</span></p>
          <p className="m-0 flex justify-between border-t border-dashed border-stone-400 pt-1 font-bold"><span>TOTAL</span><span>UGX 12,000</span></p>
          {vat && <p className="m-0 flex justify-between"><span>incl. VAT 18%</span><span>1,831</span></p>}
          <p className="m-0 mt-2 text-center">{r.footer}</p>
        </div>
      </div>
      {err && <div className="mt-3"><Notice tone="red">{err}</Notice></div>}
      <Footer><Btn variant="primary" onClick={() => void save()}>Save receipt and tax</Btn></Footer>
    </Panel>
  );
}

function Payments() {
  const toast = useToast();
  const [s] = useSettings();
  const [p, setP] = useState<NonNullable<Settings['payments']>>({ methods: ['cash', 'mtn', 'airtel'], requireReference: true, mtnNumber: '', airtelNumber: '' });
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (s?.payments) setP({ ...s.payments, mtnNumber: s.payments.mtnNumber ?? '', airtelNumber: s.payments.airtelNumber ?? '' }); }, [s]);
  const toggle = (m: string) => setP((x) => ({ ...x, methods: x.methods.includes(m) ? x.methods.filter((y) => y !== m) : [...x.methods, m] }));
  return (
    <Panel title="Payments" sub="How customers can pay. Methods that are off don't show on the till.">
      <div className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-2">
          {METHODS.map(([m, l]) => (
            <label key={m} className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 px-3 py-2.5 transition ${p.methods.includes(m) ? 'border-orange-600 bg-orange-50' : 'border-gray-200 bg-white hover:border-orange-300'}`}>
              <input type="checkbox" className="h-4 w-4 accent-orange-600" checked={p.methods.includes(m)} onChange={() => toggle(m)} disabled={m === 'cash' && p.methods.length === 1 && p.methods[0] === 'cash'} />
              <span className="text-sm font-medium">{l}</span>
            </label>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {p.methods.includes('mtn') && <Field label="MTN MoMo number or merchant code" htmlFor="pm-m"><Input id="pm-m" value={p.mtnNumber ?? ''} onChange={(e) => setP({ ...p, mtnNumber: e.target.value })} /></Field>}
          {p.methods.includes('airtel') && <Field label="Airtel Money number or merchant code" htmlFor="pm-a"><Input id="pm-a" value={p.airtelNumber ?? ''} onChange={(e) => setP({ ...p, airtelNumber: e.target.value })} /></Field>}
        </div>
        <Field label="Transaction ID for Mobile Money, card and bank" hint="Requiring it lets Tilli warn when the same payment message is used twice."><Seg label="Require transaction ID" value={p.requireReference ? 'yes' : 'no'} onChange={(v) => setP({ ...p, requireReference: v === 'yes' })} items={[['yes', 'Required'], ['no', 'Optional']]} /></Field>
      </div>
      {err && <div className="mt-3"><Notice tone="red">{err}</Notice></div>}
      <Footer hint={!p.methods.length ? 'Turn on at least one method' : undefined}>
        <Btn variant="primary" disabled={!p.methods.length} onClick={async () => { setErr(null); try { await api('/settings/payments', { method: 'PUT', body: { ...p, mtnNumber: p.mtnNumber || null, airtelNumber: p.airtelNumber || null } }); toast('Payment methods saved. Tills pick it up on their next sync.'); } catch (e) { setErr((e as Error).message); } }}>Save payment methods</Btn>
      </Footer>
    </Panel>
  );
}

function Approval() {
  const toast = useToast();
  const [roles, setRoles] = useState<{ name: string; permissions: string[]; max_discount_percent: number; is_owner: boolean; people: number }[] | null>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const load = useCallback(() => api<{ roles: NonNullable<typeof roles> }>('/roles').then((r) => { setRoles(r.roles); setVals(Object.fromEntries(r.roles.map((x) => [x.name, String(x.max_discount_percent)]))); }).catch(() => {}), []);
  useEffect(() => { void load(); }, [load]);
  const yes = (r: { permissions: string[] }, p: string) => r.permissions.includes(p);
  return (
    <Panel title="Manager approval" sub="What each role can do alone. Anything more needs a manager's PIN on the till.">
      {!roles ? <div className="skeleton h-40" /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-stone-500"><th className="py-2">Role</th><th>People</th><th>Discount alone, up to</th><th>Void & cancel</th><th>Approve others</th><th>End the day</th></tr></thead>
            <tbody>{roles.map((r) => {
              const any = yes(r, 'discount.any'); const small = yes(r, 'discount.small');
              return (
                <tr key={r.name} className="border-t border-stone-900/5">
                  <td className="py-2.5 font-semibold">{r.name}</td><td className="tabular-nums">{r.people}</td>
                  <td>{r.is_owner || any ? <span className="text-stone-600">Any amount</span> : small ? (
                    <span className="flex items-center gap-1.5"><Input aria-label={`${r.name} discount limit`} className="h-8 w-16 text-right" inputMode="numeric" value={vals[r.name] ?? ''} onChange={(e) => setVals({ ...vals, [r.name]: e.target.value.replace(/\D/g, '').slice(0, 3) })} />%
                      {vals[r.name] !== String(r.max_discount_percent) && <Btn size="sm" variant="primary" onClick={async () => { await api(`/roles/${encodeURIComponent(r.name)}`, { method: 'PATCH', body: { maxDiscountPercent: Math.min(100, Number(vals[r.name] || 0)) } }); toast(`${r.name}: up to ${vals[r.name]}% alone`); void load(); }}>Save</Btn>}</span>
                  ) : <span className="text-stone-400">Needs a manager</span>}</td>
                  <td>{yes(r, 'sale.void') ? <Pill tone="green">Yes</Pill> : <Pill>Manager PIN</Pill>}</td>
                  <td>{yes(r, 'approve') ? <Pill tone="green">Yes</Pill> : <Pill>No</Pill>}</td>
                  <td>{yes(r, 'day.end') ? <Pill tone="green">Yes</Pill> : <Pill>No</Pill>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
      <p className="m-0 mt-3 text-[13px] text-stone-500">Every approval is written to the Activity log with the manager's name.</p>
    </Panel>
  );
}

function Branches() {
  const { me, reload } = useMe();
  const toast = useToast();
  const [edit, setEdit] = useState<string | null>(null);
  const [f, setF] = useState({ name: '', address: '', phone: '', cutoff: '4' });
  if (!me) return null;
  return (
    <Panel title="Branches" sub="Each branch has its own tills, stock and business day.">
      <ul className="m-0 divide-y divide-stone-100 p-0">
        {me.branches.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span><span className="block font-semibold">{b.name}</span><span className="block text-[13px] text-stone-500">{b.address || 'No address'}{b.phone ? ` · ${b.phone}` : ''} · receipts {b.receipt_prefix}-… · day ends {String(b.day_cutoff_hour).padStart(2, '0')}:00</span></span>
            {can(me, 'settings.manage') && <Btn size="sm" onClick={() => { setEdit(b.id); setF({ name: b.name, address: b.address ?? '', phone: b.phone ?? '', cutoff: String(b.day_cutoff_hour) }); }}><Pencil />Edit</Btn>}
          </li>
        ))}
      </ul>
      {edit && (
        <Modal title="Edit branch" tone="orange" icon={<Building2 />} onClose={() => setEdit(null)}>
          {(close) => (<div className="space-y-4">
            <Field label="Name" htmlFor="br-n"><Input id="br-n" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Address" htmlFor="br-a"><Input id="br-a" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
            <Field label="Phone" htmlFor="br-p"><Input id="br-p" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
            <Field label="The business day ends at" hint="Sales after midnight but before this hour count for the night before."><Seg label="Day ends" value={f.cutoff} onChange={(v) => setF({ ...f, cutoff: v })} items={['0', '2', '4', '6', '8'].map((h) => [h, `${h.padStart(2, '0')}:00`])} /></Field>
            <Footer><Btn onClick={close}>Cancel</Btn><Btn variant="primary" disabled={!f.name.trim()} onClick={async () => { await api(`/branches/${edit}`, { method: 'PATCH', body: { name: f.name.trim(), address: f.address.trim() || null, phone: f.phone.trim() || null, dayCutoffHour: Number(f.cutoff) } }); await reload(); toast('Branch saved'); close(); }}>Save branch</Btn></Footer>
          </div>)}
        </Modal>
      )}
    </Panel>
  );
}

// ------------------------------------------------------------ activity log

const LABELS: Record<string, string> = {
  'sale.refunded': 'Refunded a sale', 'sale.reopened': 'Reopened a sale', 'sale.voided': 'Voided a sale', 'sale.corrected': 'Corrected a sale', 'sale.payment_changed': 'Changed a payment method', 'sale.waiter_changed': 'Changed the waiter on a sale',
  'order.voided': 'Cancelled an order', 'order.moved': 'Moved a table', 'order.merged': 'Merged tables', 'order.walkout': 'Recorded a walk-out', 'order.discounted': 'Gave a bill discount',
  'line.voided': 'Voided an item', 'line.discounted': 'Discounted an item', 'line.custom': 'Added a custom item', 'credit.repaid': 'Took a credit repayment',
  'day.opened': 'Opened the day', 'day.closed': 'Ended the day', 'staff.signed_in': 'Signed in on a till', 'staff.added': 'Added staff', 'staff.updated': 'Updated staff details', 'staff.pin_changed': 'Changed a PIN',
  'staff.access_removed': 'Removed sign-in access', 'staff.access_given': 'Gave sign-in access back', 'staff.locked': 'PIN locked after wrong tries', 'staff.unlocked': 'Unlocked a PIN',
  'product.created': 'Added a product', 'product.price_changed': 'Changed a price', 'product.bulk_price': 'Bulk price update', 'product.removed': 'Hid a product', 'product.deleted': 'Deleted a product',
  'stock.received': 'Restocked', 'stock.damaged': 'Recorded damaged stock', 'stock.count_adjust': 'Counted stock', 'stock.reset': 'Reset all stock to 0',
  'category.created': 'Added a category', 'category.deleted': 'Deleted a category', 'settings.updated': 'Changed settings', 'business.updated': 'Changed business details', 'role.updated': 'Changed an approval limit',
  'business.created': 'Created the business', 'menu.template_added': 'Started from a ready-made menu', 'line.note': 'Added a note',
  'device.registered': 'Set up a till', 'device.blocked': 'Blocked a till', 'tables.added': 'Added tables', 'tables.removed': 'Removed a table', 'sync.rejected': 'A till action was refused',
};
function describe(action: string, d: Record<string, unknown>) {
  const what = LABELS[action] ?? action;
  const bits = [d.receipt, d.name, d.product, d.item, d.customer, d.table, d.role, d.reason].filter((x) => typeof x === 'string' && x).slice(0, 3);
  const amt = typeof d.amount === 'number' ? `UGX ${d.amount.toLocaleString('en-US')}` : typeof d.total === 'number' ? `UGX ${d.total.toLocaleString('en-US')}` : '';
  return [what, ...bits, amt].filter(Boolean).join(' · ');
}
const AREAS: [string, string][] = [['', 'Everything'], ['sale', 'Sales'], ['order', 'Orders'], ['line', 'Items'], ['credit', 'Credit'], ['day', 'Days'], ['staff', 'Staff'], ['stock', 'Stock'], ['product', 'Menu'], ['settings', 'Settings'], ['device', 'Tills']];

function ActivityLog() {
  const [from, setFrom] = useState(today().slice(0, 8) + '01');
  const [to, setTo] = useState(today());
  const [area, setArea] = useState('');
  const [who, setWho] = useState('');
  const [q, setQ] = useState('');
  const [d, setD] = useState<{ activity: { id: string; action: string; details: Record<string, unknown>; created_at: string; user_name: string | null; device_name: string | null }[]; more: boolean; people: { id: string; name: string }[] } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const params = (before?: string) => new URLSearchParams(Object.entries({ from, to, area, userId: who, q: q.trim(), before: before ?? '' }).filter(([, v]) => v)).toString();
  useEffect(() => { const t = setTimeout(() => api<NonNullable<typeof d>>(`/activity/search?${params()}`).then(setD).catch(() => {}), q ? 300 : 0); return () => clearTimeout(t); }, [from, to, area, who, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const more = async () => { if (!d) return; const r = await api<NonNullable<typeof d>>(`/activity/search?${params(d.activity[d.activity.length - 1]!.created_at)}`); setD({ ...r, activity: [...d.activity, ...r.activity] }); };
  const filtered = !!(area || who || q);
  return (
    <Panel title="Activity log" sub="Everything important anyone did, with who and when. Nothing here can be edited."
      right={<Btn size="sm" disabled={!d?.activity.length} onClick={() => void downloadXlsx(`Activity_${from}_to_${to}.xlsx`, [{ name: 'Activity', head: ['When', 'Who', 'Till', 'What', 'Details'], rows: (d?.activity ?? []).map((a) => [new Date(a.created_at).toLocaleString('en-GB'), a.user_name, a.device_name, describe(a.action, a.details), JSON.stringify(a.details)]) }])}><FileSpreadsheet />Excel</Btn>}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" /><Input aria-label="Search the log" className="pl-9" placeholder="Receipt, item, customer…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <select aria-label="Area" className="h-10 rounded-xl border border-gray-300 bg-white px-3 text-sm" value={area} onChange={(e) => setArea(e.target.value)}>{AREAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select aria-label="Person" className="h-10 rounded-xl border border-gray-300 bg-white px-3 text-sm" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Everyone</option>{d?.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <input type="date" aria-label="From" className="h-10 rounded-xl border border-gray-300 bg-white px-3 text-sm" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" aria-label="To" className="h-10 rounded-xl border border-gray-300 bg-white px-3 text-sm" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        {filtered && <Btn variant="ghost" onClick={() => { setArea(''); setWho(''); setQ(''); }}><X />Clear</Btn>}
      </div>
      {!d ? <div className="skeleton h-40" /> : !d.activity.length ? <p className="text-sm text-stone-500">Nothing in this period.</p> : (
        <ul className="m-0 divide-y divide-stone-100 p-0">
          {d.activity.map((a) => (
            <li key={a.id} className="py-2.5">
              <button type="button" onClick={() => setOpen(open === a.id ? null : a.id)} className="flex w-full items-start justify-between gap-3 text-left">
                <span className="min-w-0 text-sm">{describe(a.action, a.details)}</span>
                <span className="shrink-0 text-right text-xs text-stone-500">{a.user_name ?? 'System'}{a.device_name ? ` · ${a.device_name}` : ''}<span className="block">{nice(a.created_at.slice(0, 10))} {new Date(a.created_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span></span>
              </button>
              {open === a.id && <pre className="mt-2 overflow-x-auto rounded-lg bg-stone-50 p-2.5 text-[11px] text-stone-700">{JSON.stringify(a.details, null, 2)}</pre>}
            </li>
          ))}
        </ul>
      )}
      {d?.more && <div className="mt-3 flex justify-center"><Btn onClick={() => void more()}>Show older</Btn></div>}
    </Panel>
  );
}
