import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError, store } from '../lib/api';
import { kv } from '../lib/idb';
import { checkOfflinePin, rememberPin } from '../lib/offlinePin';
import { sync, type Snapshot } from '../lib/till';
import { initials, useMe } from '../lib/me';
import { Icon, Logo } from '../components/Icon';

interface Staff { id: string; name: string; role: string }

function Clock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15_000); return () => clearInterval(t); }, []);
  return <span className="num hidden sm:inline" style={{ fontSize: 15, fontWeight: 700 }}>{now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>;
}

export function Till() {
  const [device] = useState(() => store.device);
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [who, setWho] = useState<Staff | null>(null);
  const [pin, setPin] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  const { reload } = useMe();
  const [offline, setOffline] = useState(!navigator.onLine);

  useEffect(() => {
    if (!device) return;
    // Refresh the till's offline copy (menu, bills, and the offline PIN checks) at the start of a shift.
    void sync();
    const fromCopy = async () => {
      const snap = await kv.get<Snapshot>('snapshot');
      return (snap?.staff ?? []).filter((x) => x.pin_offline).map((x) => ({ id: x.id, name: x.name, role: x.role })).sort((a, b) => a.name.localeCompare(b.name));
    };
    api<{ staff: Staff[] }>('/devices/this/staff', { device: true, auth: false })
      .then((r) => r.staff)
      .catch(async (e) => {
        if (e instanceof ApiError && e.status === 0) { setOffline(true); return fromCopy(); }
        setErr(e.message); if (e.code === 'no_device') store.forgetDevice(); return [] as Staff[];
      })
      .then((list) => { setStaff(list); if (list.length === 1) setWho((w) => w ?? list[0]!); });
  }, [device]);

  useEffect(() => {
    if (!who || pin.length < 4 || busy) return;
    // PINs are 4–6 digits: try at 4, and again at 5 and 6 if the staff member keeps typing.
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        try {
          const r = await api<{ accessToken: string }>('/devices/this/pin', { body: { userId: who.id, pin }, device: true, auth: false });
          store.clearSession();
          store.saveStaff(r.accessToken);
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 0)) throw e;
          // No internet: check the PIN against the till's offline copy.
          const snap = await kv.get<Snapshot>('snapshot');
          const c = await checkOfflinePin(who.id, pin, snap?.staff.find((x) => x.id === who.id)?.pin_offline);
          if (c.result === 'unavailable') throw new Error(`${who.name.split(' ')[0]} hasn't signed in on this till online yet, so the PIN can't be checked offline.`);
          if (c.result === 'locked') throw new Error('Too many wrong PINs. Ask a manager, or wait 15 minutes.');
          if (c.result === 'wrong') throw new Error(`Wrong PIN. ${c.left} tries left.`);
          store.clearSession();
          rememberPin(who.id, pin); // swapped for a server session when the internet is back
        }
        store.setTillUser(who.id);
        await reload();
        nav('/app/myday');
      } catch (e) { setErr((e as Error).message); setPin(''); } finally { setBusy(false); }
    }, pin.length === 6 ? 0 : 700);
    return () => clearTimeout(t);
  }, [pin, who]); // eslint-disable-line react-hooks/exhaustive-deps

  const press = (k: string) => { setErr(null); if (k === 'clear') setPin(''); else if (k === 'del') setPin((p) => p.slice(0, -1)); else setPin((p) => (p.length < 6 ? p + k : p)); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del'); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const room = 'radial-gradient(800px 560px at 12% -6%, rgba(255,168,108,.36), transparent 62%), radial-gradient(700px 600px at 96% 100%, rgba(255,106,0,.09), transparent 62%), #F6F3EF';

  return (
    <div style={{ minHeight: '100dvh', boxSizing: 'border-box', background: room, display: 'flex', flexDirection: 'column', padding: 16, gap: 16 }}>
      <header className="glass" style={{ borderRadius: 20, padding: '10px 12px 10px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <Logo height={28} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {device && <span style={{ height: 34, display: 'inline-flex', alignItems: 'center', gap: 8, padding: '0 12px', borderRadius: 999, background: offline ? '#fef3c7' : 'rgba(22,20,31,.05)', fontSize: 13, fontWeight: 600 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: offline ? '#F59E0B' : '#15803D' }} />{device.name}{offline ? ' · offline' : ''}</span>}
          <Clock />
        </div>
      </header>

      <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {!device ? (
          <div className="glass animate-rise" style={{ width: '100%', maxWidth: 480, borderRadius: 28, padding: 32, textAlign: 'center' }}>
            <div style={{ width: 64, height: 64, margin: '0 auto', borderRadius: 20, background: '#FFF1E8', display: 'grid', placeItems: 'center' }}><Icon name="pos" size={28} color="#D9480F" /></div>
            <h1 style={{ margin: '18px 0 0', fontSize: 26, fontWeight: 800, letterSpacing: '-0.8px' }}>This device isn't a till yet</h1>
            <p style={{ margin: '8px 0 0', fontSize: 15, lineHeight: 1.6, color: '#55526A' }}>An owner or manager signs in here, opens <strong>Admin → Tills</strong> and taps <strong>Use this device as a till</strong>. Staff can then sign in with their PIN.</p>
            <Link to="/signin" className="btn-ink" style={{ display: 'grid', placeItems: 'center', marginTop: 22, textDecoration: 'none', color: '#fff' }}>Owner or manager sign in</Link>
          </div>
        ) : (
          <div className="glass animate-rise flex-col md:flex-row" style={{ width: '100%', maxWidth: 860, boxSizing: 'border-box', borderRadius: 30, padding: 32, display: 'flex', gap: 32, alignItems: 'center' }}>
            <section aria-label="Who is working" style={{ flex: '1 1 0', minWidth: 0, maxWidth: 380, width: '100%' }}>
              <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, letterSpacing: '-0.8px' }}>Who's on shift?</h1>
              <p style={{ margin: '6px 0 0', fontSize: 14, color: '#6B6878' }}>Tap your name</p>
              <div role="radiogroup" aria-label="Staff" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginTop: 18 }}>
                {staff === null && [0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 62, borderRadius: 16 }} />)}
                {staff?.length === 0 && <p style={{ gridColumn: '1 / -1', fontSize: 14, color: '#55526A' }}>No staff with a PIN at this branch yet. Add them in Staff Management.</p>}
                {staff?.map((s) => {
                  const on = who?.id === s.id;
                  return (
                    <button key={s.id} role="radio" aria-checked={on} onClick={() => { setWho(s); setPin(''); setErr(null); }}
                      style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, borderRadius: 16, border: on ? '1.5px solid #16141F' : '1px solid rgba(22,20,31,.08)', background: on ? '#16141F' : 'rgba(255,255,255,.85)', color: on ? '#fff' : '#16141F', textAlign: 'left' }}>
                      <span style={{ width: 40, height: 40, flex: 'none', borderRadius: 12, display: 'grid', placeItems: 'center', background: on ? 'rgba(255,255,255,.14)' : '#FFF1E8', color: on ? '#fff' : '#D9480F', fontSize: 14, fontWeight: 800 }}>{initials(s.name)}</span>
                      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}><span className="truncate" style={{ fontSize: 15, fontWeight: 700 }}>{s.name}</span><span style={{ fontSize: 12, opacity: 0.7, fontWeight: 600 }}>{s.role}</span></span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section aria-label="PIN" style={{ flex: '1 1 0', minWidth: 0, width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{ fontSize: 15, fontWeight: 700 }}>{who ? `${who.name.split(' ')[0]}, enter your PIN` : 'Choose your name first'}</div>
              <div aria-label={`${pin.length} digits entered`} style={{ display: 'flex', gap: 14, margin: '16px 0 22px', height: 16 }}>
                {Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
                  <span key={i} style={{ width: 16, height: 16, borderRadius: '50%', boxSizing: 'border-box', ...(i < pin.length ? { background: '#16141F' } : { border: '2px solid rgba(22,20,31,.25)' }) }} />
                ))}
              </div>
              <div style={{ width: '100%', maxWidth: 300, display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => <button key={k} className="key" disabled={!who || busy} onClick={() => press(k)}>{k}</button>)}
                <button className="key" aria-label="Clear" style={{ fontSize: 14, fontWeight: 700, color: '#55526A' }} onClick={() => press('clear')}>Clear</button>
                <button className="key" disabled={!who || busy} onClick={() => press('0')}>0</button>
                <button className="key" aria-label="Delete last digit" style={{ display: 'grid', placeItems: 'center' }} onClick={() => press('del')}><Icon name="back" size={22} color="#16141F" /></button>
              </div>
              {err ? <div className="err" role="alert" style={{ maxWidth: 300, width: '100%', boxSizing: 'border-box', textAlign: 'center' }}>{err}</div>
                : <p style={{ margin: '16px 0 0', fontSize: 13, color: '#6B6878', textAlign: 'center' }}>Locks after 5 wrong tries. Ask a manager to unlock you.</p>}
            </section>
          </div>
        )}
      </main>
      <footer style={{ textAlign: 'center', fontSize: 14, color: '#55526A', paddingBottom: 8 }}>Owner or manager? <Link to="/signin" style={{ fontWeight: 700 }}>Sign in with your password</Link></footer>
    </div>
  );
}
