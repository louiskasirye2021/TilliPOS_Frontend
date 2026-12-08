/**
 * Staff Management, laid out like our earlier POS: the team list, a profile per person
 * (personal details, ID, next of kin), how they did (performance), and their sign-in access.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BarChart3, FileSpreadsheet, KeyRound, Lock, Search, ShieldOff, UserCheck, UserPlus, UserRound } from 'lucide-react';
import { api } from '../lib/api';
import { useMe } from '../lib/me';
import { daysAgo, monthStart, nice, today } from '../lib/dates';
import { downloadXlsx } from '../lib/exporters';
import { PageHero } from '../components/AppShell';
import { Modal, Pill, Tabs, useToast } from '../components/ui';
import { Btn, Field, Footer, Input, Notice, Seg } from '../components/form';

interface StaffRow { id: string; name: string; phone: string | null; role: string; active: boolean; has_pin: boolean; locked: boolean; started_on: string | null; left_on: string | null; has_password: boolean; last_sign_in: string | null; open_tables: number }
interface Profile {
  staff: StaffRow & { id_number: string | null; address: string | null; kin_name: string | null; kin_phone: string | null; notes: string | null; created_at: string; branches: string[] | null };
  from: string; to: string; signIns: string[];
  performance: { orders: number; sales: number; average: number; discounts: number; walkouts: number; walkoutValue: number; voidedBills: number; voidedItems: number; voidedValue: number; daysWorked: number; items: { name: string; sold: number; sales: number }[]; byDay: { day: string; orders: number; sales: number }[] };
}
const ROLES = ['Manager', 'Cashier', 'Waiter', 'Kitchen', 'Stock keeper', 'Accountant'];
const ugx = (n: number) => n.toLocaleString('en-US');
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never');
const initials = (n: string) => { const p = n.trim().split(/\s+/); return (p.length > 1 ? p[0]![0]! + p[1]![0]! : n.slice(0, 2)).toUpperCase(); };

export function StaffPage() {
  const { me } = useMe();
  const toast = useToast();
  const [rows, setRows] = useState<StaffRow[] | null>(null);
  const [tab, setTab] = useState<'team' | 'left'>('team');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => api<{ staff: StaffRow[] }>('/staff').then((r) => setRows(r.staff)).catch((e) => toast((e as Error).message, 'err')), [toast]);
  useEffect(() => { void load(); }, [load]);
  if (!me) return null;
  const list = (rows ?? []).filter((r) => (tab === 'team' ? r.active : !r.active) && (!q || `${r.name} ${r.phone ?? ''} ${r.role}`.toLowerCase().includes(q.toLowerCase())));
  const unlock = async (id: string) => { await api(`/staff/${id}/unlock`, { method: 'POST' }); toast('Unlocked'); await load(); };
  const excel = () => rows && downloadXlsx(`Staff_${today()}.xlsx`, [{ name: 'Staff', head: ['Name', 'Phone', 'Role', 'Started', 'Status', 'Last sign-in'], rows: rows.map((r) => [r.name, r.phone, r.role, r.started_on, r.active ? (r.locked ? 'Locked' : 'Active') : `Left ${r.left_on ?? ''}`, r.last_sign_in ? when(r.last_sign_in) : 'Never']) }]);

  return (<>
    <PageHero title="Staff Management" sub={`${(rows ?? []).filter((r) => r.active).length} people on the team · roles, PINs, details and performance`}>
      <Btn className="border-white/20 bg-white/10 text-white hover:bg-white/20" onClick={() => void excel()} disabled={!rows?.length}><FileSpreadsheet />Excel</Btn>
      <Btn variant="primary" onClick={() => setAdding(true)}><UserPlus />Add someone to the team</Btn>
    </PageHero>
    <div className="flex flex-wrap items-center gap-2.5">
      <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
        <Input aria-label="Search staff" className="h-11 pl-9" placeholder="Name, phone or role" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Tabs label="Show" value={tab} onChange={setTab} items={[{ value: 'team', label: `On the team · ${(rows ?? []).filter((r) => r.active).length}` }, { value: 'left', label: `Left · ${(rows ?? []).filter((r) => !r.active).length}` }]} />
    </div>
    <section className="glass overflow-x-auto rounded-[20px] px-3 py-2">
      <table className="w-full min-w-[760px] border-collapse text-sm">
        <thead><tr className="text-left text-xs uppercase tracking-wide text-stone-500">{['Name', 'Role', 'Till PIN', 'Open tables', 'Last sign-in', ''].map((h) => <th key={h} className="px-2.5 py-2.5 font-semibold">{h}</th>)}</tr></thead>
        <tbody className="stagger">
          {rows === null && <tr><td colSpan={6}><div className="skeleton m-2 h-24" /></td></tr>}
          {list.map((r, i) => (
            <tr key={r.id} className="row-hover cursor-pointer border-t border-stone-900/5" style={{ ['--i' as string]: Math.min(i, 12) }} onClick={() => setOpen(r.id)}>
              <td className="px-2.5 py-3"><div className="flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-full bg-orange-50 text-xs font-bold text-orange-700">{initials(r.name)}</span>
                <span><span className="block font-semibold">{r.name}</span><span className="block text-xs text-stone-500">{r.phone ?? 'No phone'}{r.started_on ? ` · since ${nice(r.started_on)}` : ''}</span></span></div></td>
              <td className="px-2.5">{r.role}</td>
              <td className="px-2.5">{!r.active ? <Pill>No access{r.left_on ? ` since ${nice(r.left_on)}` : ''}</Pill> : r.locked ? <Pill tone="red">Locked</Pill> : r.has_pin ? <Pill tone="green">Set</Pill> : <Pill>Password sign-in</Pill>}</td>
              <td className="px-2.5 tabular-nums">{r.open_tables || '—'}</td>
              <td className="px-2.5 text-stone-600">{when(r.last_sign_in)}</td>
              <td className="px-2.5" onClick={(e) => e.stopPropagation()}>
                <div className="flex justify-end gap-1.5">
                  {r.locked && <Btn size="sm" className="border-orange-300 text-orange-800 hover:bg-orange-50" onClick={() => void unlock(r.id)}><Lock />Unlock</Btn>}
                  <Btn size="sm" onClick={() => setOpen(r.id)}><UserRound />Profile</Btn>
                </div>
              </td>
            </tr>
          ))}
          {rows && !list.length && <tr><td colSpan={6} className="p-5 text-stone-500">{tab === 'left' ? 'Nobody has left.' : 'No staff match.'}</td></tr>}
        </tbody>
      </table>
    </section>
    {adding && <AddStaff branchId={me.branches[0]!.id} onClose={() => setAdding(false)} onDone={(n) => { toast(`${n} added. They can sign in on the till with their PIN.`); setAdding(false); void load(); }} />}
    {open && <StaffProfile id={open} self={open === me.user.id} onClose={() => setOpen(null)} onChanged={() => void load()} />}
  </>);
}

function AddStaff({ branchId, onClose, onDone }: { branchId: string; onClose: () => void; onDone: (name: string) => void }) {
  const [f, setF] = useState({ name: '', phone: '', role: 'Waiter', pin: '', startedOn: today() });
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const r = await api<{ id: string }>('/staff', { body: { name: f.name, phone: f.phone || undefined, role: f.role, pin: f.pin, branchIds: [branchId] } });
      if (f.startedOn) await api(`/staff/${r.id}`, { method: 'PATCH', body: { startedOn: f.startedOn } });
      onDone(f.name);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const blocker = f.name.trim().length < 2 ? 'Enter their name' : !/^\d{4,6}$/.test(f.pin) ? 'Give them a PIN of 4 to 6 digits' : '';
  return (
    <Modal title="Add someone to the team" tone="orange" icon={<UserPlus />} sub="They sign in on the till with their PIN. You can add ID and next of kin on their profile." onClose={onClose}>
      {(close) => (<form onSubmit={submit} className="space-y-4">
        <Field label="Name" htmlFor="as-n"><Input id="as-n" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Sarah Namuli" /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={<>Phone <span className="font-normal text-gray-500">(optional)</span></>} htmlFor="as-p"><Input id="as-p" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="07…" /></Field>
          <Field label="Started working" htmlFor="as-s"><Input id="as-s" type="date" value={f.startedOn} onChange={(e) => setF({ ...f, startedOn: e.target.value })} /></Field>
        </div>
        <Field label="Role" hint="What they can do in Tilli. Managers can approve discounts and cancellations."><Seg label="Role" value={f.role} onChange={(v) => setF({ ...f, role: v })} items={ROLES.map((r) => [r, r])} /></Field>
        <Field label="Till PIN (4–6 digits)" htmlFor="as-pin" hint="Avoid 1234 or 0000. They can't see anyone else's."><Input id="as-pin" inputMode="numeric" maxLength={6} className="font-mono tracking-[0.3em]" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, '') })} /></Field>
        {err && <Notice tone="red">{err}</Notice>}
        <Footer hint={blocker}><Btn onClick={close}>Cancel</Btn><Btn type="submit" variant="primary" disabled={!!blocker || busy}>{busy ? 'Saving…' : 'Add to the team'}</Btn></Footer>
      </form>)}
    </Modal>
  );
}

function StaffProfile({ id, self, onClose, onChanged }: { id: string; self: boolean; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [tab, setTab] = useState<'profile' | 'performance' | 'access'>('profile');
  const [period, setPeriod] = useState<'week' | '30' | 'month'>('30');
  const [p, setP] = useState<Profile | null>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [pin, setPin] = useState('');
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const span = { week: [daysAgo(6), today()], '30': [daysAgo(29), today()], month: [monthStart(), today()] }[period] as [string, string];
  const load = useCallback(() => api<Profile>(`/staff/${id}?from=${span[0]}&to=${span[1]}`).then((d) => {
    setP(d);
    setF({ name: d.staff.name, phone: d.staff.phone ?? '', role: d.staff.role, startedOn: d.staff.started_on?.slice(0, 10) ?? '', idNumber: d.staff.id_number ?? '', address: d.staff.address ?? '', kinName: d.staff.kin_name ?? '', kinPhone: d.staff.kin_phone ?? '', notes: d.staff.notes ?? '' });
  }).catch((e) => setErr((e as Error).message)), [id, span[0], span[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>, msg: string) => { setBusy(true); setErr(null); try { await fn(); toast(msg); onChanged(); await load(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const s = p?.staff; const perf = p?.performance;
  const isOwner = s?.role === 'Owner';
  const max = Math.max(1, ...(perf?.byDay.map((d) => d.sales) ?? [1]));
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return (
    <Modal title={s?.name ?? 'Staff'} sub={s ? `${s.role}${s.started_on ? ` · started ${nice(s.started_on.slice(0, 10))}` : ''}${s.active ? '' : ' · no sign-in access'}` : undefined} icon={<UserRound />} onClose={onClose} width={680}>
      {(close) => !p || !s ? <div className="skeleton h-48" /> : (<div className="space-y-4">
        <Seg label="Section" value={tab} onChange={setTab} items={[['profile', 'Personal & ID'], ['performance', 'Performance'], ['access', 'Sign-in access']]} />
        {err && <Notice tone="red">{err}</Notice>}

        {tab === 'profile' && (<>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" htmlFor="sp-n"><Input id="sp-n" value={f.name} onChange={set('name')} /></Field>
            <Field label="Phone" htmlFor="sp-p"><Input id="sp-p" inputMode="tel" value={f.phone} onChange={set('phone')} /></Field>
            <Field label="Started working" htmlFor="sp-s"><Input id="sp-s" type="date" value={f.startedOn} onChange={set('startedOn')} /></Field>
            <Field label="National ID or passport number" htmlFor="sp-i"><Input id="sp-i" value={f.idNumber} onChange={set('idNumber')} /></Field>
          </div>
          <Field label="Role" hint={isOwner ? "The owner's role can't change." : self ? "You can't change your own role." : undefined}>
            {isOwner || self ? <p className="m-0 text-sm font-semibold">{s.role}</p> : <Seg label="Role" value={f.role ?? ''} onChange={(v) => setF({ ...f, role: v })} items={ROLES.map((r) => [r, r])} />}
          </Field>
          <Field label="Home address" htmlFor="sp-a"><Input id="sp-a" value={f.address} onChange={set('address')} placeholder="Village, area" /></Field>
          <Field label="Next of kin (who to call in an emergency)">
            <div className="grid gap-2 sm:grid-cols-2"><Input aria-label="Next of kin name" placeholder="Name" value={f.kinName} onChange={set('kinName')} /><Input aria-label="Next of kin phone" inputMode="tel" placeholder="Phone" value={f.kinPhone} onChange={set('kinPhone')} /></div>
          </Field>
          <Field label={<>Notes <span className="font-normal text-gray-500">(only managers see these)</span></>} htmlFor="sp-x"><textarea id="sp-x" rows={2} className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-orange-500/60 focus:ring-4 focus:ring-orange-500/15" value={f.notes} onChange={set('notes')} /></Field>
          <Footer>
            <Btn onClick={close}>Close</Btn>
            <Btn variant="primary" disabled={busy || (f.name ?? '').trim().length < 2} onClick={() => void run(() => api(`/staff/${id}`, { method: 'PATCH', body: {
              name: (f.name ?? '').trim(), phone: f.phone || null, startedOn: f.startedOn || null, idNumber: f.idNumber || null, address: f.address || null, kinName: f.kinName || null, kinPhone: f.kinPhone || null, notes: f.notes || null,
              ...(!isOwner && !self && f.role !== s.role ? { role: f.role } : {}) } }), 'Details saved')}>{busy ? 'Saving…' : 'Save details'}</Btn>
          </Footer>
        </>)}

        {tab === 'performance' && perf && (<>
          <div className="flex items-center justify-between gap-2"><Seg label="Period" className="max-w-sm flex-1" value={period} onChange={setPeriod} items={[['week', 'This week'], ['30', 'Last 30 days'], ['month', 'This month']]} />
            <Btn size="sm" onClick={() => void downloadXlsx(`${s.name.replace(/\s+/g, '_')}_${span[0]}_${span[1]}.xlsx`, [
              { name: 'Summary', head: ['Figure', 'Value'], rows: [['Period', `${span[0]} to ${span[1]}`], ['Days worked', perf.daysWorked], ['Paid bills', perf.orders], ['Sales', perf.sales], ['Average bill', perf.average], ['Discounts given', perf.discounts], ['Walk-outs', perf.walkouts], ['Walk-out value', perf.walkoutValue], ['Cancelled bills', perf.voidedBills], ['Items voided', perf.voidedItems]] },
              { name: 'By day', head: ['Day', 'Bills', 'Sales'], rows: perf.byDay.map((d) => [d.day, d.orders, d.sales]) },
              { name: 'Top items', head: ['Item', 'Sold', 'Sales'], rows: perf.items.map((x) => [x.name, x.sold, x.sales]) },
            ])}><FileSpreadsheet />Download</Btn></div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[['Sales', `UGX ${ugx(perf.sales)}`], ['Paid bills', String(perf.orders)], ['Average bill', `UGX ${ugx(perf.average)}`], ['Days worked', String(perf.daysWorked)], ['Discounts given', `UGX ${ugx(perf.discounts)}`], ['Walk-outs', `${perf.walkouts} · ${ugx(perf.walkoutValue)}`], ['Cancelled bills', String(perf.voidedBills)], ['Items voided', `${perf.voidedItems} · ${ugx(perf.voidedValue)}`]].map(([l, v], i) => (
              <div key={l} className={`rounded-xl border p-2.5 ${i >= 5 && v !== '0' && !v!.startsWith('0 ') ? 'border-amber-200 bg-amber-50' : 'border-gray-200 bg-gray-50'}`}><p className="text-[11px] uppercase tracking-wide text-gray-500">{l}</p><p className="text-sm font-bold tabular-nums">{v}</p></div>
            ))}
          </div>
          <Field label="Sales by day">
            {!perf.byDay.length ? <p className="text-sm text-stone-500">No sales in this period.</p> : (
              <div className="flex h-28 items-end gap-1 rounded-lg border border-gray-200 p-2">{perf.byDay.map((d) => <div key={d.day} title={`${nice(d.day)}: UGX ${ugx(d.sales)}`} className="flex-1 rounded-t bg-orange-500" style={{ height: `${(d.sales / max) * 100}%`, minHeight: 3 }} />)}</div>
            )}
          </Field>
          {perf.items.length > 0 && <Field label="What they sell most"><p className="m-0 text-sm">{perf.items.map((x) => `${x.name} (${x.sold})`).join(' · ')}</p></Field>}
          <Footer><Btn onClick={close}>Close</Btn></Footer>
        </>)}

        {tab === 'access' && (<>
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3"><p className="text-[11px] uppercase tracking-wide text-gray-500">Till PIN</p><p className="text-sm font-bold">{s.locked ? 'Locked (too many tries)' : s.has_pin ? 'Set' : 'None'}</p></div>
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3"><p className="text-[11px] uppercase tracking-wide text-gray-500">Password sign-in</p><p className="text-sm font-bold">{s.has_password ? 'Yes (back office)' : 'No, till only'}</p></div>
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3"><p className="text-[11px] uppercase tracking-wide text-gray-500">Last sign-in</p><p className="text-sm font-bold">{when(p.signIns[0] ?? null)}</p></div>
          </div>
          {s.active && !isOwner && (
            <Field label="Give them a new till PIN" htmlFor="sp-pin" hint="Use this if they forgot it or someone else learned it. Their old PIN stops working straight away.">
              <div className="flex gap-2"><Input id="sp-pin" inputMode="numeric" maxLength={6} className="font-mono tracking-[0.3em]" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="4–6 digits" />
                <Btn variant="primary" disabled={busy || !/^\d{4,6}$/.test(pin)} onClick={() => void run(async () => { await api(`/staff/${id}/pin`, { body: { pin } }); setPin(''); }, 'New PIN saved')}><KeyRound />Save PIN</Btn></div>
            </Field>
          )}
          {s.locked && <Btn className="border-orange-300 text-orange-800 hover:bg-orange-50" onClick={() => void run(() => api(`/staff/${id}/unlock`, { method: 'POST' }), 'Unlocked')}><Lock />Unlock their PIN</Btn>}
          {p.signIns.length > 0 && <Field label="Recent sign-ins"><p className="m-0 text-sm text-stone-600">{p.signIns.map(when).join(' · ')}</p></Field>}
          {!isOwner && !self && (s.active ? (
            <div className="space-y-2 rounded-xl border border-red-200 bg-red-50/50 p-3">
              <p className="m-0 text-sm font-semibold text-red-700">Remove sign-in access</p>
              <p className="m-0 text-[13px] text-stone-600">For someone who has left. They can't sign in anywhere; their sales and history stay in reports.{s.open_tables ? ` First move their ${s.open_tables} open tables to someone else.` : ''}</p>
              <div className="flex gap-2"><Input placeholder="Reason (optional)" value={why} onChange={(e) => setWhy(e.target.value)} />
                <Btn variant="danger" disabled={busy} onClick={() => void run(() => api(`/staff/${id}/access`, { body: { active: false, reason: why || undefined } }), `${s.name} can no longer sign in`)}><ShieldOff />Remove access</Btn></div>
            </div>
          ) : (
            <Btn variant="primary" disabled={busy} onClick={() => void run(() => api(`/staff/${id}/access`, { body: { active: true } }), `${s.name} can sign in again`)}><UserCheck />Give access back</Btn>
          ))}
          <Footer><Btn onClick={close}>Close</Btn></Footer>
        </>)}
        {tab !== 'performance' && <p className="m-0 flex items-center gap-1.5 text-xs text-stone-400"><BarChart3 className="h-3.5 w-3.5" />Rota, attendance, wages and tips come in the next update.</p>}
      </div>)}
    </Modal>
  );
}
