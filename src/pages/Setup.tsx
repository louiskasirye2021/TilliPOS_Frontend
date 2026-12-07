import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useMe } from '../lib/me';
import { Icon, Logo } from '../components/Icon';

type Scheme = 'numbers' | 'number_colour' | 'area_number' | 'names' | 'rooms' | 'none';
interface SetupData {
  business: { id: string; name: string; kind: string; tin: string | null; vat_registered: boolean };
  branch: { id: string; name: string; address: string | null; phone: string | null; table_scheme: Scheme };
  counts: { tables: number; products: number; staff: number };
  settings: { setup?: { step: number; done: boolean }; receipt?: Receipt; payments?: Payments };
}
interface Receipt { header: string; footer: string; showWaiter: boolean; paperWidth: '58' | '80' }
interface Payments { methods: string[]; mtnNumber?: string | null; airtelNumber?: string | null; requireReference: boolean }

const STEPS = ['Your business', 'Table naming', 'Menu', 'Staff and PINs', 'Receipt', 'Payments'];
const SCHEMES: [Scheme, string, string][] = [
  ['numbers', 'Numbers', 'Table 12'], ['number_colour', 'Number + colour', '5 Brown, 5 Yellow'], ['area_number', 'Area + number', 'Terrace 4, VIP 2'],
  ['names', 'Names', 'Window, Booth A'], ['rooms', 'Rooms or seats', 'Room 214, Bar seat 3'], ['none', 'No tables', 'Order #0042 at the counter'],
];
const KINDS = [['bar', 'Bar'], ['restaurant', 'Restaurant'], ['cafe', 'Café'], ['lounge', 'Lounge'], ['hotel_bar', 'Hotel bar']] as const;
const COLOURS: Record<string, string> = { brown: '#7A4A2A', yellow: '#E8B200', red: '#DC2626', blue: '#2563EB', green: '#16A34A', black: '#16141F', white: '#E5E7EB', orange: '#F26419', purple: '#7C3AED' };

const chip = (on: boolean) => ({ height: 40, padding: '0 16px', borderRadius: 12, border: on ? '1.5px solid #16141F' : '1px solid rgba(22,20,31,.14)', background: on ? '#16141F' : 'rgba(255,255,255,.8)', color: on ? '#fff' : '#16141F', fontSize: 14, fontWeight: on ? 700 : 600 });
const Lead = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div><h1 style={{ margin: 0, fontSize: 30, fontWeight: 800, letterSpacing: '-0.8px', lineHeight: 1.15 }}>{title}</h1>{children && <p style={{ margin: '8px 0 0', fontSize: 15, lineHeight: 1.55, color: '#55526A', maxWidth: 560 }}>{children}</p>}</div>
);
const Toggle = ({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) => (
  <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, fontWeight: 600, marginTop: 14 }}>
    <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} style={{ width: 18, height: 18, accentColor: '#16141f' }} />{label}
  </label>
);

// ---------- table groups for the naming step
interface Group { label: string; from: number; to: number }
function tablesFor(scheme: Scheme, groups: Group[], names: string): { name: string; colour?: string | null; area?: string | null }[] {
  if (scheme === 'none') return [];
  if (scheme === 'names' || scheme === 'rooms') return names.split(/[,\n]/).map((n) => n.trim()).filter(Boolean).map((name) => ({ name }));
  const out: { name: string; colour?: string | null; area?: string | null }[] = [];
  for (const g of groups) for (let i = g.from; i <= g.to && i - g.from < 200; i++) {
    if (scheme === 'numbers') out.push({ name: String(i) });
    else if (scheme === 'number_colour') out.push({ name: String(i), colour: g.label.trim() || null });
    else out.push({ name: String(i), area: g.label.trim() || null });
  }
  return out;
}
const previewLabel = (scheme: Scheme, groups: Group[], names: string) => {
  const t = tablesFor(scheme, groups, names)[4] ?? tablesFor(scheme, groups, names)[0];
  if (scheme === 'none') return 'ORDER #0042';
  if (!t) return 'TABLE';
  return `TABLE ${[t.area, t.name, t.colour].filter(Boolean).join(' ')}`.toUpperCase();
};

export function Setup() {
  const { me, reload } = useMe();
  const nav = useNavigate();
  const [d, setD] = useState<SetupData | null>(null);
  const [step, setStep] = useState(1);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // step state
  const [biz, setBiz] = useState({ name: '', kind: 'bar', tin: '', vat: false, address: '', phone: '' });
  const [scheme, setScheme] = useState<Scheme>('numbers');
  const [groups, setGroups] = useState<Group[]>([{ label: '', from: 1, to: 12 }]);
  const [names, setNames] = useState('');
  const [receipt, setReceipt] = useState<Receipt>({ header: '', footer: 'Thank you. Come again!', showWaiter: true, paperWidth: '80' });
  const [pay, setPay] = useState<Payments>({ methods: ['cash', 'mtn', 'airtel'], mtnNumber: '', airtelNumber: '', requireReference: true });
  const [staff, setStaff] = useState<{ id: string; name: string; role: string; has_pin: boolean }[]>([]);
  const [newStaff, setNewStaff] = useState({ name: '', role: 'Waiter', pin: '' });

  const load = useCallback(async () => {
    const s = await api<SetupData>('/setup');
    setD(s);
    setBiz({ name: s.business.name, kind: s.business.kind, tin: s.business.tin ?? '', vat: s.business.vat_registered, address: s.branch.address ?? '', phone: s.branch.phone ?? '' });
    setScheme(s.branch.table_scheme);
    if (s.branch.table_scheme === 'number_colour') setGroups([{ label: 'Brown', from: 1, to: 12 }, { label: 'Yellow', from: 1, to: 12 }]);
    if (s.branch.table_scheme === 'area_number') setGroups([{ label: 'Inside', from: 1, to: 8 }, { label: 'Terrace', from: 1, to: 8 }]);
    if (s.settings.receipt) setReceipt(s.settings.receipt);
    else setReceipt((r) => ({ ...r, header: [s.branch.address, s.branch.phone ? `Tel ${s.branch.phone}` : ''].filter(Boolean).join('\n') }));
    if (s.settings.payments) setPay({ ...s.settings.payments, mtnNumber: s.settings.payments.mtnNumber ?? '', airtelNumber: s.settings.payments.airtelNumber ?? '' });
    if (s.settings.setup && !s.settings.setup.done) setStep(s.settings.setup.step);
    return s;
  }, []);
  const loadStaff = useCallback(() => api<{ staff: typeof staff }>('/staff').then((r) => setStaff(r.staff)), []);
  useEffect(() => { load().catch((e) => setErr(e.message)); void loadStaff(); }, [load, loadStaff]);
  if (!me || !d) return <div className="ambient" style={{ display: 'grid', placeItems: 'center' }}><div className="skeleton" style={{ width: 220, height: 14 }} /></div>;

  const go = async (n: number) => {
    setStep(n); setErr(null);
    await api('/settings/setup', { method: 'PUT', body: { step: Math.min(n, 6), done: false } }).catch(() => {});
  };
  const finish = async () => {
    await api('/settings/setup', { method: 'PUT', body: { step: 6, done: true } });
    await reload();
    nav('/app');
  };

  /** Save this step; returns false to stay on it. */
  const save = async (): Promise<boolean> => {
    setBusy(true); setErr(null);
    try {
      if (step === 1) {
        await api('/business', { method: 'PATCH', body: { name: biz.name, kind: biz.kind, tin: biz.tin.replace(/\s/g, '') || null, vatRegistered: biz.vat } });
        await api(`/branches/${d.branch.id}`, { method: 'PATCH', body: { address: biz.address || null, phone: biz.phone || null } });
      } else if (step === 2) {
        await api(`/branches/${d.branch.id}`, { method: 'PATCH', body: { tableScheme: scheme } });
        const list = tablesFor(scheme, groups, names);
        if (d.counts.tables === 0 && list.length) await api('/tables', { body: { tables: list } });
      } else if (step === 5) {
        await api('/settings/receipt', { method: 'PUT', body: receipt });
      } else if (step === 6) {
        await api('/settings/payments', { method: 'PUT', body: { ...pay, mtnNumber: pay.mtnNumber || null, airtelNumber: pay.airtelNumber || null } });
      }
      setD(await load());
      return true;
    } catch (e) { setErr((e as Error).message); return false; } finally { setBusy(false); }
  };
  const next = async () => { if (await save()) { if (step === 6) await finish(); else await go(step + 1); } };

  const addStaff = async () => {
    setErr(null);
    try { await api('/staff', { body: { name: newStaff.name, role: newStaff.role, pin: newStaff.pin, branchIds: [d.branch.id] } }); setNewStaff({ name: '', role: 'Waiter', pin: '' }); await loadStaff(); }
    catch (e) { setErr((e as Error).message); }
  };
  const template = async (kind: 'bar' | 'restaurant') => {
    setBusy(true); setErr(null);
    try { await api('/menu/template', { body: { kind } }); setD(await load()); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const nextLabel = step === 6 ? 'Finish and open Tilli' : `Continue to ${STEPS[step]![0]!.toLowerCase()}${STEPS[step]!.slice(1)}`;

  return (
    <div style={{ minHeight: '100dvh', boxSizing: 'border-box', background: 'radial-gradient(800px 560px at 8% -4%, rgba(255,168,108,.34), transparent 62%), radial-gradient(700px 600px at 96% 100%, rgba(255,106,0,.08), transparent 62%), #F6F3EF', padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <header className="glass" style={{ borderRadius: 20, padding: '10px 12px 10px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Logo height={28} />
        <Link to="/app" style={{ fontSize: 14, fontWeight: 600, color: '#55526A', textDecoration: 'none', padding: '8px 10px' }}>Finish later</Link>
      </header>

      <div className="glass-strong flex flex-col lg:flex-row" style={{ flex: 1, width: '100%', maxWidth: 1180, margin: '0 auto', boxSizing: 'border-box', borderRadius: 30, overflow: 'hidden' }}>
        <aside className="hidden lg:block" style={{ width: 280, flex: 'none', padding: 32, borderRight: '1px solid rgba(22,20,31,.06)', background: 'rgba(255,255,255,.35)' }}>
          <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '.08em', color: '#D9480F' }}>SET UP · ABOUT 10 MINUTES</div>
          <ol aria-label="Setup steps" style={{ listStyle: 'none', margin: '20px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {STEPS.map((t, i) => {
              const n = i + 1, done = n < step, cur = n === step;
              return (
                <li key={t} aria-current={cur ? 'step' : undefined}>
                  <button onClick={() => n < step && void go(n)} disabled={n > step} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 14, border: 'none', background: cur ? '#fff' : 'transparent', boxShadow: cur ? '0 1px 2px rgba(22,20,31,.08)' : 'none', fontSize: 15, fontWeight: cur ? 700 : 600, color: n > step ? '#8A8799' : '#16141F', textAlign: 'left', opacity: 1 }}>
                    <span style={{ width: 28, height: 28, flex: 'none', borderRadius: 9, display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 800, background: done ? '#16141F' : cur ? '#FF6A00' : 'rgba(22,20,31,.06)', color: done || cur ? '#fff' : '#6B6878' }}>
                      {done ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg> : n}
                    </span>{t}
                  </button>
                </li>
              );
            })}
          </ol>
        </aside>

        <section style={{ flex: 1, minWidth: 0, padding: 'clamp(20px, 4vw, 40px)', display: 'flex', flexDirection: 'column', gap: 22 }}>
          <div className="lg:hidden">
            <div style={{ fontSize: 13, fontWeight: 700, color: '#D9480F' }}>Step {step} of 6 · {STEPS[step - 1]}</div>
            <div aria-hidden="true" style={{ display: 'flex', gap: 4, marginTop: 8 }}>{STEPS.map((_, i) => <span key={i} style={{ flex: 1, height: 4, borderRadius: 4, background: i < step ? '#FF6A00' : 'rgba(22,20,31,.1)' }} />)}</div>
          </div>

          {step === 1 && (<>
            <Lead title="Tell us about your place">This shows on receipts and reports. You can change it later in Admin.</Lead>
            <div style={{ maxWidth: 620 }}>
              <label className="lbl" htmlFor="b-name" style={{ marginTop: 0 }}>Business name</label>
              <input id="b-name" className="field" value={biz.name} onChange={(e) => setBiz({ ...biz, name: e.target.value })} />
              <p className="lbl" style={{ marginBottom: 8 }}>What kind of place?</p>
              <div role="radiogroup" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {KINDS.map(([k, l]) => <button key={k} role="radio" aria-checked={biz.kind === k} onClick={() => setBiz({ ...biz, kind: k })} style={chip(biz.kind === k)}>{l}</button>)}
              </div>
              <div className="flex flex-col sm:flex-row" style={{ gap: 12 }}>
                <div style={{ flex: 1 }}><label className="lbl" htmlFor="b-addr">Address</label><input id="b-addr" className="field" placeholder="Plot 12, Kololo, Kampala" value={biz.address} onChange={(e) => setBiz({ ...biz, address: e.target.value })} /></div>
                <div style={{ flex: 1 }}><label className="lbl" htmlFor="b-phone">Phone on receipts</label><input id="b-phone" className="field" inputMode="tel" placeholder="0772 000 000" value={biz.phone} onChange={(e) => setBiz({ ...biz, phone: e.target.value })} /></div>
              </div>
              <label className="lbl" htmlFor="b-tin">URA TIN <span style={{ fontWeight: 500, color: '#8A8799' }}>(optional)</span></label>
              <input id="b-tin" className="field num" inputMode="numeric" placeholder="10 digits" value={biz.tin} onChange={(e) => setBiz({ ...biz, tin: e.target.value.replace(/[^\d]/g, '').slice(0, 10) })} />
              <Toggle on={biz.vat} onChange={(v) => setBiz({ ...biz, vat: v })} label="We are registered for VAT (receipts will show VAT; EFRIS applies)" />
            </div>
          </>)}

          {step === 2 && (<>
            <Lead title="How do you name your tables?">Receipts, kitchen tickets and reports use these names. You can change this any time without breaking past sales.</Lead>
            <div role="radiogroup" aria-label="Table naming" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
              {SCHEMES.map(([v, name, ex]) => {
                const on = scheme === v;
                return (
                  <button key={v} role="radio" aria-checked={on} onClick={() => {
                    setScheme(v);
                    if (v === 'number_colour') setGroups([{ label: 'Brown', from: 1, to: 12 }, { label: 'Yellow', from: 1, to: 12 }]);
                    else if (v === 'area_number') setGroups([{ label: 'Inside', from: 1, to: 8 }, { label: 'Terrace', from: 1, to: 8 }]);
                    else setGroups([{ label: '', from: 1, to: 12 }]);
                  }} style={{ textAlign: 'left', padding: 16, borderRadius: 18, background: on ? '#FFF1E8' : 'rgba(255,255,255,.8)', border: on ? '2px solid #FF6A00' : '1px solid rgba(22,20,31,.1)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span style={{ fontSize: 16, fontWeight: 700 }}>{name}</span>
                      <span style={{ width: 18, height: 18, borderRadius: '50%', boxSizing: 'border-box', ...(on ? { border: '6px solid #FF6A00', background: '#fff' } : { border: '2px solid rgba(22,20,31,.3)' }) }} /></span>
                    <span style={{ fontSize: 14, color: '#6B6878' }}>{ex}</span>
                  </button>
                );
              })}
            </div>
            {d.counts.tables > 0 ? (
              <p style={{ margin: 0, fontSize: 14, color: '#55526A' }}>You already have {d.counts.tables} tables. Add or rename them in <Link to="/app/admin" style={{ fontWeight: 600 }}>Admin</Link>.</p>
            ) : scheme !== 'none' && (
              <div className="flex flex-col md:flex-row" style={{ gap: 12 }}>
                <div className="glass" style={{ flex: '1.4 1 0', borderRadius: 20, padding: 18 }}>
                  {(scheme === 'names' || scheme === 'rooms') ? (<>
                    <label htmlFor="t-names" style={{ fontSize: 15, fontWeight: 700 }}>{scheme === 'names' ? 'Your table names' : 'Rooms or seats'}</label>
                    <p style={{ margin: '4px 0 10px', fontSize: 13, color: '#6B6878' }}>One per line, or separated by commas.</p>
                    <textarea id="t-names" className="field" style={{ height: 110, padding: 12, resize: 'vertical' }} placeholder={scheme === 'names' ? 'Window, Booth A, Booth B, Garden' : 'Room 101, Room 102, Bar seat 1'} value={names} onChange={(e) => setNames(e.target.value)} />
                  </>) : (<>
                    <div style={{ fontSize: 15, fontWeight: 700 }}>{scheme === 'number_colour' ? 'Your colours' : scheme === 'area_number' ? 'Your areas' : 'Your tables'}</div>
                    <p style={{ margin: '4px 0 12px', fontSize: 13, color: '#6B6878' }}>{scheme === 'number_colour' ? 'Number the tables in each colour.' : scheme === 'area_number' ? 'Number the tables in each area.' : 'Which numbers do you use?'}</p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {groups.map((g, i) => (
                        <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          {scheme !== 'numbers' && <>
                            {scheme === 'number_colour' && <span style={{ width: 14, height: 14, flex: 'none', borderRadius: 4, background: COLOURS[g.label.toLowerCase()] ?? 'rgba(22,20,31,.15)' }} />}
                            <input aria-label={scheme === 'number_colour' ? 'Colour' : 'Area'} className="field" style={{ height: 42, flex: 1 }} value={g.label} onChange={(e) => setGroups(groups.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                          </>}
                          <input aria-label="From" className="field num" style={{ height: 42, width: 70 }} inputMode="numeric" value={g.from} onChange={(e) => setGroups(groups.map((x, j) => (j === i ? { ...x, from: Number(e.target.value.replace(/\D/g, '')) || 1 } : x)))} />
                          <span style={{ color: '#8A8799' }}>to</span>
                          <input aria-label="To" className="field num" style={{ height: 42, width: 70 }} inputMode="numeric" value={g.to} onChange={(e) => setGroups(groups.map((x, j) => (j === i ? { ...x, to: Number(e.target.value.replace(/\D/g, '')) || 1 } : x)))} />
                          {groups.length > 1 && <button aria-label="Remove" onClick={() => setGroups(groups.filter((_, j) => j !== i))} style={{ border: 'none', background: 'none', padding: 4 }}><Icon name="x" size={16} color="#8A8799" /></button>}
                        </div>
                      ))}
                    </div>
                    {scheme !== 'numbers' && <button onClick={() => setGroups([...groups, { label: '', from: 1, to: 12 }])} style={{ marginTop: 10, border: 'none', background: 'none', padding: 0, fontSize: 14, fontWeight: 600, color: '#C2410C' }}>+ Add {scheme === 'number_colour' ? 'a colour' : 'an area'}</button>}
                  </>)}
                  <p style={{ margin: '12px 0 0', fontSize: 13, color: '#6B6878' }}>{tablesFor(scheme, groups, names).length} tables will be created.</p>
                </div>
                <div className="glass" style={{ flex: '1 1 0', borderRadius: 20, padding: 18 }}>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>Preview</div>
                  <div className="num" style={{ marginTop: 12, padding: 14, borderRadius: 12, background: '#fff', fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 13, lineHeight: 1.7, border: '1px dashed rgba(22,20,31,.15)' }}>
                    <div style={{ fontWeight: 700 }}>{previewLabel(scheme, groups, names)}</div><div>Waiter: {me.user.name.split(' ')[0]} · 21:14</div><div>2 × Nile Special&nbsp;&nbsp;&nbsp;12,000</div>
                  </div>
                </div>
              </div>
            )}
          </>)}

          {step === 3 && (<>
            <Lead title="Your menu">Start from a ready-made menu and change the prices, or add your own items in Inventory.</Lead>
            {d.counts.products > 0 ? (
              <div className="glass" style={{ borderRadius: 20, padding: 18, maxWidth: 620 }}>
                <p style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{d.counts.products} items on your menu.</p>
                <p style={{ margin: '6px 0 0', fontSize: 14, color: '#55526A' }}>Check the prices and add opening stock in <Link to="/app/menu" style={{ fontWeight: 600 }}>Inventory</Link>. The ready-made prices are only examples.</p>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10, maxWidth: 780 }}>
                {([['bar', 'Start from a bar menu', 'Beer, spirits, soft drinks and bar food. 15 items.'], ['restaurant', 'Start from a restaurant menu', 'Starters, mains, grill and drinks. 12 items.']] as const).map(([k, t, sub]) => (
                  <button key={k} disabled={busy} onClick={() => void template(k)} style={{ textAlign: 'left', padding: 18, borderRadius: 18, background: 'rgba(255,255,255,.85)', border: '1px solid rgba(22,20,31,.1)' }}>
                    <div style={{ fontSize: 16, fontWeight: 700 }}>{t}</div><div style={{ marginTop: 6, fontSize: 14, color: '#6B6878' }}>{sub}</div>
                  </button>
                ))}
                <Link to="/app/menu" style={{ padding: 18, borderRadius: 18, background: 'rgba(255,255,255,.5)', border: '1px dashed rgba(22,20,31,.2)', textDecoration: 'none' }}>
                  <div style={{ fontSize: 16, fontWeight: 700 }}>Add my own items</div><div style={{ marginTop: 6, fontSize: 14, color: '#6B6878' }}>Opens Inventory. Come back to finish setup.</div>
                </Link>
              </div>
            )}
          </>)}

          {step === 4 && (<>
            <Lead title="Staff and PINs">Each person gets a role and a 4 to 6 digit PIN for the till. Roles decide what they can do; you can edit them later.</Lead>
            <div className="glass" style={{ borderRadius: 20, padding: 18, maxWidth: 780 }}>
              <div className="flex flex-col sm:flex-row" style={{ gap: 8, alignItems: 'stretch' }}>
                <input aria-label="Name" className="field" style={{ flex: 2 }} placeholder="Name" value={newStaff.name} onChange={(e) => setNewStaff({ ...newStaff, name: e.target.value })} />
                <select aria-label="Role" className="field" style={{ flex: 1.2 }} value={newStaff.role} onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value })}>{['Manager', 'Cashier', 'Waiter', 'Kitchen', 'Stock keeper', 'Accountant'].map((r) => <option key={r}>{r}</option>)}</select>
                <input aria-label="PIN" className="field num" style={{ flex: 1 }} inputMode="numeric" maxLength={6} placeholder="PIN" value={newStaff.pin} onChange={(e) => setNewStaff({ ...newStaff, pin: e.target.value.replace(/\D/g, '') })} />
                <button className="btn-ink" style={{ width: 'auto', height: 50, padding: '0 18px' }} disabled={!newStaff.name || newStaff.pin.length < 4} onClick={() => void addStaff()}>Add</button>
              </div>
              <ul style={{ listStyle: 'none', margin: '12px 0 0', padding: 0 }}>
                {staff.map((s) => <li key={s.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderTop: '1px solid rgba(22,20,31,.06)', fontSize: 14 }}><span style={{ fontWeight: 600 }}>{s.name}</span><span style={{ color: '#6B6878' }}>{s.role}{s.has_pin ? ' · PIN set' : ''}</span></li>)}
              </ul>
            </div>
          </>)}

          {step === 5 && (<>
            <Lead title="Your receipt">What customers see on the printed receipt.</Lead>
            <div className="flex flex-col md:flex-row" style={{ gap: 16 }}>
              <div style={{ flex: '1.3 1 0', maxWidth: 520 }}>
                <label className="lbl" htmlFor="r-head" style={{ marginTop: 0 }}>Top of the receipt</label>
                <textarea id="r-head" className="field" style={{ height: 80, padding: 12 }} value={receipt.header} onChange={(e) => setReceipt({ ...receipt, header: e.target.value })} />
                <label className="lbl" htmlFor="r-foot">Bottom of the receipt</label>
                <input id="r-foot" className="field" value={receipt.footer} onChange={(e) => setReceipt({ ...receipt, footer: e.target.value })} />
                <p className="lbl" style={{ marginBottom: 8 }}>Paper width</p>
                <div style={{ display: 'flex', gap: 8 }}>{(['58', '80'] as const).map((w) => <button key={w} onClick={() => setReceipt({ ...receipt, paperWidth: w })} style={chip(receipt.paperWidth === w)}>{w} mm</button>)}</div>
                <Toggle on={receipt.showWaiter} onChange={(v) => setReceipt({ ...receipt, showWaiter: v })} label="Show the waiter's name" />
              </div>
              <div style={{ flex: '1 1 0', display: 'flex', justifyContent: 'center' }}>
                <div className="num" aria-label="Receipt preview" style={{ width: receipt.paperWidth === '58' ? 220 : 290, padding: '18px 16px', background: '#fff', borderRadius: 6, boxShadow: '0 10px 30px -12px rgba(22,20,31,.3)', fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12, lineHeight: 1.6, alignSelf: 'flex-start' }}>
                  <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 14 }}>{d.business.name}</div>
                  <div style={{ textAlign: 'center', whiteSpace: 'pre-wrap', color: '#3a3848' }}>{receipt.header}</div>
                  {biz.tin && <div style={{ textAlign: 'center' }}>TIN {biz.tin}</div>}
                  <div style={{ borderTop: '1px dashed #999', margin: '8px 0' }} />
                  <div>B1-T1-0042 · Table 5</div>{receipt.showWaiter && <div>Waiter: {me.user.name.split(' ')[0]}</div>}
                  <div style={{ borderTop: '1px dashed #999', margin: '8px 0' }} />
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>2 × Nile Special</span><span>12,000</span></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>1 × Rolex</span><span>5,000</span></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, marginTop: 6 }}><span>TOTAL</span><span>UGX 17,000</span></div>
                  {biz.vat && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>incl. VAT 18%</span><span>2,593</span></div>}
                  <div style={{ borderTop: '1px dashed #999', margin: '8px 0' }} />
                  <div style={{ textAlign: 'center' }}>{receipt.footer}</div>
                </div>
              </div>
            </div>
          </>)}

          {step === 6 && (<>
            <Lead title="How do customers pay?">Only these show on the till. Mobile Money payments ask for the transaction ID so they can be checked later.</Lead>
            <div style={{ maxWidth: 620 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {([['cash', 'Cash'], ['mtn', 'MTN MoMo'], ['airtel', 'Airtel Money'], ['card', 'Card'], ['bank', 'Bank transfer'], ['credit', 'Credit (pay later)']] as const).map(([m, l]) => {
                  const on = pay.methods.includes(m);
                  return <button key={m} aria-pressed={on} disabled={m === 'cash'} onClick={() => setPay({ ...pay, methods: on ? pay.methods.filter((x) => x !== m) : [...pay.methods, m] })} style={{ ...chip(on), opacity: 1 }}>{l}</button>;
                })}
              </div>
              {pay.methods.includes('mtn') && <><label className="lbl" htmlFor="p-mtn">MTN MoMo merchant code or number</label><input id="p-mtn" className="field" value={pay.mtnNumber ?? ''} onChange={(e) => setPay({ ...pay, mtnNumber: e.target.value })} /></>}
              {pay.methods.includes('airtel') && <><label className="lbl" htmlFor="p-air">Airtel Money merchant code or number</label><input id="p-air" className="field" value={pay.airtelNumber ?? ''} onChange={(e) => setPay({ ...pay, airtelNumber: e.target.value })} /></>}
              <Toggle on={pay.requireReference} onChange={(v) => setPay({ ...pay, requireReference: v })} label="Require the transaction ID for Mobile Money, card and bank" />
            </div>
          </>)}

          {err && <div className="err" role="alert" style={{ maxWidth: 620 }}>{err}</div>}
          <div style={{ marginTop: 'auto', paddingTop: 8, display: 'flex', justifyContent: 'space-between', gap: 10 }}>
            <button onClick={() => void go(step - 1)} disabled={step === 1} style={{ height: 52, padding: '0 22px', borderRadius: 14, border: '1px solid rgba(22,20,31,.14)', background: '#fff', fontSize: 15, fontWeight: 700, visibility: step === 1 ? 'hidden' : 'visible' }}>Back</button>
            <button className="btn-ink" style={{ width: 'auto', padding: '0 26px' }} disabled={busy} onClick={() => void next()}>{busy ? 'Saving…' : nextLabel}</button>
          </div>
        </section>
      </div>
    </div>
  );
}
