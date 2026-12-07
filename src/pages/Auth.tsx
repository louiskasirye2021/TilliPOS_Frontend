import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError, prettyPhone, store, type Session } from '../lib/api';
import { useMe } from '../lib/me';
import { Icon, Logo } from '../components/Icon';

const ROOM = 'radial-gradient(800px 560px at 8% -4%, rgba(255,168,108,.34), transparent 62%), radial-gradient(700px 600px at 96% 100%, rgba(255,106,0,.08), transparent 62%), #F6F3EF';

function Split({ photo, side, children }: { photo: string; side: ReactNode; children: ReactNode }) {
  return (
    <div style={{ minHeight: '100dvh', boxSizing: 'border-box', background: ROOM, display: 'flex', padding: 16, gap: 16 }}>
      <aside className="glass-dark photo-panel hidden min-[980px]:flex" style={{ ['--photo' as string]: `url(${photo})`, flex: '1 1 0', minWidth: 0, borderRadius: 28, padding: 40, flexDirection: 'column', gap: 24 }}>
        <Logo dark height={36} />
        {side}
      </aside>
      <main style={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '24px 0' }}>
        <Link to="/signin" className="min-[980px]:hidden" style={{ marginBottom: 24 }}><Logo height={40} /></Link>
        {children}
      </main>
    </div>
  );
}

function Centered({ step, children }: { step?: string; children: ReactNode }) {
  return (
    <div style={{ minHeight: '100dvh', boxSizing: 'border-box', background: ROOM.replace('8% -4%', '50% -10%'), display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '24px 16px' }}>
      <header style={{ width: '100%', maxWidth: 1180, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Link to="/signin"><Logo height={32} /></Link>
        {step && <span className="glass" style={{ height: 34, display: 'inline-flex', alignItems: 'center', padding: '0 14px', borderRadius: 999, fontSize: 13, fontWeight: 600 }}>{step}</span>}
      </header>
      <main style={{ flex: 1, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px 0' }}>{children}</main>
    </div>
  );
}

const cardStyle = { width: '100%', maxWidth: 440, boxSizing: 'border-box' as const, borderRadius: 28, padding: 36 };
const Err = ({ msg }: { msg: string | null }) => (msg ? <div className="err" role="alert">{msg}</div> : null);

function PhoneField({ value, onChange, id = 'phone' }: { value: string; onChange: (v: string) => void; id?: string }) {
  return (
    <div style={{ display: 'flex', gap: 8 }}>
      <span style={{ height: 50, display: 'inline-flex', alignItems: 'center', padding: '0 14px', borderRadius: 14, border: '1px solid rgba(22,20,31,.12)', background: 'rgba(255,255,255,.8)', fontSize: 16, fontWeight: 600 }}>+256</span>
      <input id={id} className="field" inputMode="tel" autoComplete="tel" placeholder="772 000 000" value={value} onChange={(e) => onChange(e.target.value)} required />
    </div>
  );
}

function PasswordField({ id, value, onChange, auto }: { id: string; value: string; onChange: (v: string) => void; auto: string }) {
  const [show, setShow] = useState(false);
  return (
    <div style={{ position: 'relative' }}>
      <input id={id} className="field" type={show ? 'text' : 'password'} autoComplete={auto} value={value} onChange={(e) => onChange(e.target.value)} required style={{ paddingRight: 56 }} />
      <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} style={{ position: 'absolute', right: 4, top: 3, width: 44, height: 44, border: 'none', background: 'transparent', display: 'grid', placeItems: 'center' }}>
        <Icon name="eye" size={20} color={show ? '#16141F' : '#8A8799'} />
      </button>
    </div>
  );
}

function useAfterSession(to = '/app') {
  const nav = useNavigate();
  const { reload } = useMe();
  return async (s: Session) => {
    store.saveSession(s);
    if (!s.business && s.businesses.length > 1) return nav('/choose-business', { state: { businesses: s.businesses } });
    await reload();
    nav(to);
  };
}

export function SignIn() {
  const [mode, setMode] = useState<'phone' | 'email'>('phone');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const nav = useNavigate();
  const after = useAfterSession();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      after(await api<Session>('/session', { body: { login: mode === 'phone' ? `+256${login.replace(/^0/, '')}` : login, password }, auth: false }));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'unverified') {
        await api('/signup/resend-code', { body: { phone: e.body?.phone }, auth: false }).catch(() => {});
        return nav(`/verify?phone=${encodeURIComponent(String(e.body?.phone))}`);
      }
      setErr((e as Error).message);
    } finally { setBusy(false); }
  };

  const tab = (m: 'phone' | 'email', label: string) => (
    <button type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setLogin(''); }}
      style={{ flex: 1, height: 38, border: 'none', borderRadius: 10, background: mode === m ? '#fff' : 'transparent', boxShadow: mode === m ? '0 1px 2px rgba(22,20,31,.08)' : 'none', fontSize: 14, fontWeight: mode === m ? 700 : 600, color: mode === m ? '#16141F' : '#55526A' }}>{label}</button>
  );

  return (
    <Split photo="/img/hero-rooftop.jpg" side={<div style={{ marginTop: 'auto' }}>
      <h2 style={{ margin: 0, fontSize: 44, fontWeight: 800, letterSpacing: '-1.4px', lineHeight: 1.08, maxWidth: 480 }}>Run the bar from anywhere.</h2>
      <p style={{ margin: '14px 0 0', fontSize: 16, lineHeight: 1.6, color: '#D8D5E2', maxWidth: 440 }}>See tonight's sales, open tables and the cash count from your phone, even when you're not on the floor.</p>
    </div>}>
      <form onSubmit={submit} className="glass auth-card animate-rise" style={cardStyle}>
        <h1 style={{ margin: 0, fontSize: 30, fontWeight: 800, letterSpacing: '-0.8px' }}>Sign in</h1>
        <p style={{ margin: '6px 0 0', fontSize: 15, color: '#6B6878' }}>For owners and managers.</p>
        <div role="tablist" aria-label="Sign in with" style={{ display: 'flex', marginTop: 24, padding: 4, borderRadius: 14, background: 'rgba(22,20,31,.05)' }}>
          {tab('phone', 'Phone')}{tab('email', 'Email')}
        </div>
        {mode === 'phone' ? (<><label htmlFor="phone" className="lbl" style={{ marginTop: 20 }}>Phone number</label><PhoneField value={login} onChange={setLogin} /></>)
          : (<><label htmlFor="email" className="lbl" style={{ marginTop: 20 }}>Email</label><input id="email" className="field" type="email" autoComplete="email" value={login} onChange={(e) => setLogin(e.target.value)} required /></>)}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 16 }}>
          <label htmlFor="pw" style={{ fontSize: 14, fontWeight: 600 }}>Password</label>
          <Link to="/reset" style={{ fontSize: 13, fontWeight: 600, color: '#D9480F', textDecoration: 'none' }}>Forgot password?</Link>
        </div>
        <div style={{ marginTop: 8 }}><PasswordField id="pw" value={password} onChange={setPassword} auto="current-password" /></div>
        <Err msg={err} />
        <button className="btn-ink" style={{ marginTop: 22 }} disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <Link to="/till" style={{ marginTop: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', borderRadius: 14, background: 'rgba(22,20,31,.04)', textDecoration: 'none', fontSize: 14, fontWeight: 600 }}>
          <span>Staff on a till? Use your PIN</span><span aria-hidden>→</span>
        </Link>
        <p style={{ margin: '20px 0 0', textAlign: 'center', fontSize: 14, color: '#55526A' }}>New to Tilli? <Link to="/register" style={{ fontWeight: 700 }}>Start a free 30-day trial</Link></p>
      </form>
    </Split>
  );
}

const KINDS = [['bar', 'Bar'], ['restaurant', 'Restaurant'], ['cafe', 'Café'], ['lounge', 'Lounge'], ['hotel_bar', 'Hotel bar']] as const;

export function Register() {
  const [f, setF] = useState({ businessName: '', kind: 'bar', ownerName: '', phone: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const nav = useNavigate();
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = await api<{ phone: string }>('/signup', { body: { ...f, phone: `+256${f.phone.replace(/^0/, '')}`, email: f.email || undefined }, auth: false });
      nav(`/verify?phone=${encodeURIComponent(r.phone)}`);
    } catch (e) {
      const ae = e as ApiError;
      const issue = (ae.body?.issues as { path: string; message: string }[] | undefined)?.[0];
      setErr(issue ? `${{ businessName: 'Business name', ownerName: 'Your name', password: 'Password', email: 'Email', phone: 'Phone' }[issue.path] ?? issue.path}: ${issue.message}` : ae.message);
    } finally { setBusy(false); }
  };

  return (
    <Split photo="/img/owner-phone.jpg" side={<>
      <div style={{ marginTop: 'auto' }}>
        <h2 style={{ margin: 0, fontSize: 44, fontWeight: 800, letterSpacing: '-1.4px', lineHeight: 1.08 }}>30 days free.<br />No card needed.</h2>
        <p style={{ margin: '14px 0 0', fontSize: 16, lineHeight: 1.6, color: '#D8D5E2', maxWidth: 440 }}>Everything in the Business plan while you try it. Pick a plan only when you're ready.</p>
      </div>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 12, fontSize: 15, fontWeight: 600 }}>
        {['Create your account', 'Confirm your phone', 'Add tables, menu and staff, then sell'].map((t, i) => (
          <li key={t} style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <span style={{ width: 28, height: 28, borderRadius: 9, background: i === 0 ? 'rgba(255,106,0,.18)' : 'rgba(255,255,255,.08)', color: i === 0 ? '#FFB27D' : '#fff', display: 'inline-grid', placeItems: 'center', fontSize: 13, fontWeight: 800 }}>{i + 1}</span>{t}
          </li>
        ))}
      </ul>
    </>}>
      <form onSubmit={submit} className="glass auth-card animate-rise" style={{ ...cardStyle, maxWidth: 480, padding: '34px 36px' }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#D9480F' }}>Step 1 of 3</div>
        <h1 style={{ margin: '4px 0 0', fontSize: 30, fontWeight: 800, letterSpacing: '-0.8px' }}>Create your account</h1>
        <label htmlFor="biz" className="lbl" style={{ marginTop: 20 }}>Business name</label>
        <input id="biz" className="field" placeholder="e.g. Kololo Terrace" value={f.businessName} onChange={(e) => set('businessName')(e.target.value)} required />
        <fieldset style={{ border: 'none', margin: 0, padding: 0 }}>
          <legend className="lbl" style={{ padding: 0 }}>What kind of place?</legend>
          <div role="radiogroup" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {KINDS.map(([k, label]) => {
              const on = f.kind === k;
              return <button key={k} type="button" role="radio" aria-checked={on} onClick={() => set('kind')(k)} style={{ height: 40, padding: '0 16px', borderRadius: 12, border: on ? '1.5px solid #16141F' : '1px solid rgba(22,20,31,.14)', background: on ? '#16141F' : 'rgba(255,255,255,.8)', color: on ? '#fff' : '#16141F', fontSize: 14, fontWeight: on ? 700 : 600 }}>{label}</button>;
            })}
          </div>
        </fieldset>
        <label htmlFor="name" className="lbl">Your name</label>
        <input id="name" className="field" autoComplete="name" value={f.ownerName} onChange={(e) => set('ownerName')(e.target.value)} required />
        <label htmlFor="phone" className="lbl">Phone number</label>
        <PhoneField value={f.phone} onChange={set('phone')} />
        <label htmlFor="email" className="lbl">Email <span style={{ fontWeight: 500, color: '#8A8799' }}>(optional)</span></label>
        <input id="email" className="field" type="email" autoComplete="email" value={f.email} onChange={(e) => set('email')(e.target.value)} />
        <label htmlFor="pw" className="lbl">Password</label>
        <PasswordField id="pw" value={f.password} onChange={set('password')} auto="new-password" />
        <p style={{ margin: '6px 0 0', fontSize: 13, color: '#6B6878' }}>At least 8 characters.</p>
        <Err msg={err} />
        <button className="btn-ink" style={{ marginTop: 22 }} disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
        <p style={{ margin: '18px 0 0', textAlign: 'center', fontSize: 14, color: '#55526A' }}>Already on Tilli? <Link to="/signin" style={{ fontWeight: 700 }}>Sign in</Link></p>
      </form>
    </Split>
  );
}

function CodeBoxes({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? '');
  const put = (i: number, raw: string) => {
    const d = raw.replace(/\D/g, '');
    if (d.length > 1) { onChange(d.slice(0, 6)); refs.current[Math.min(d.length, 5)]?.focus(); return; }
    const next = digits.slice(); next[i] = d; onChange(next.join('').slice(0, 6));
    if (d && i < 5) refs.current[i + 1]?.focus();
  };
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 8 }}>
      {digits.map((d, i) => (
        <input key={i} ref={(el) => { refs.current[i] = el; }} className="digit" aria-label={`Digit ${i + 1}`} inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'}
          value={d} onChange={(e) => put(i, e.target.value)} onKeyDown={(e) => { if (e.key === 'Backspace' && !d && i > 0) refs.current[i - 1]?.focus(); }} autoFocus={i === 0} />
      ))}
    </div>
  );
}

function useCountdown(start: number) {
  const [left, setLeft] = useState(start);
  useEffect(() => { if (left <= 0) return; const t = setTimeout(() => setLeft((l) => l - 1), 1000); return () => clearTimeout(t); }, [left]);
  return [left, () => setLeft(start)] as const;
}

export function Verify() {
  const [params] = useSearchParams();
  const phone = params.get('phone') ?? '';
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [left, restart] = useCountdown(60);
  const after = useAfterSession('/setup');

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (code.length !== 6) return;
    setBusy(true); setErr(null);
    try { await after(await api<Session>('/signup/verify-phone', { body: { phone, code }, auth: false })); }
    catch (e) { setErr((e as Error).message); setCode(''); } finally { setBusy(false); }
  };
  useEffect(() => { if (code.length === 6) void submit(); }, [code]); // eslint-disable-line react-hooks/exhaustive-deps

  const resend = async () => {
    setErr(null);
    try { await api('/signup/resend-code', { body: { phone }, auth: false }); restart(); } catch (e) { setErr((e as Error).message); }
  };

  return (
    <Centered step="Step 2 of 3">
      <form onSubmit={submit} className="glass auth-card animate-rise" style={{ ...cardStyle, padding: '40px 36px', textAlign: 'center' }}>
        <div style={{ width: 64, height: 64, margin: '0 auto', borderRadius: 20, background: '#FFF1E8', display: 'grid', placeItems: 'center' }}><Icon name="phone" size={28} color="#D9480F" /></div>
        <h1 style={{ margin: '20px 0 0', fontSize: 28, fontWeight: 800, letterSpacing: '-0.8px' }}>Check your phone</h1>
        <p style={{ margin: '8px 0 0', fontSize: 15, lineHeight: 1.55, color: '#55526A' }}>We sent a 6-digit code by SMS to<br /><strong style={{ color: '#16141F' }}>{prettyPhone(phone)}</strong></p>
        <fieldset style={{ border: 'none', margin: '26px 0 0', padding: 0 }}>
          <legend className="sr-only">Verification code</legend>
          <CodeBoxes value={code} onChange={setCode} />
        </fieldset>
        <Err msg={err} />
        <button className="btn-ink" style={{ marginTop: 24 }} disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Verify and continue'}</button>
        <div style={{ marginTop: 20, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14 }}>
          {left > 0 ? <span style={{ color: '#6B6878' }}>Resend the code in <strong className="num" style={{ color: '#16141F' }}>0:{String(left).padStart(2, '0')}</strong></span>
            : <button type="button" onClick={resend} style={{ border: 'none', background: 'none', fontWeight: 700, fontSize: 14, color: '#D9480F' }}>Send a new code</button>}
          <Link to="/register" style={{ fontWeight: 600, color: '#55526A' }}>Wrong number? Change it</Link>
        </div>
      </form>
    </Centered>
  );
}

export function Reset() {
  const [stage, setStage] = useState<'ask' | 'code'>('ask');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const after = useAfterSession();
  const full = `+256${phone.replace(/^0/, '')}`;

  const ask = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api('/session/forgot', { body: { phone: full }, auth: false }); setStage('code'); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const reset = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await after(await api<Session>('/session/reset', { body: { phone: full, code, password }, auth: false })); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Centered>
      {stage === 'ask' ? (
        <form onSubmit={ask} className="glass auth-card animate-rise" style={cardStyle}>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, letterSpacing: '-0.8px' }}>Reset your password</h1>
          <p style={{ margin: '6px 0 0', fontSize: 15, color: '#6B6878', lineHeight: 1.55 }}>Enter the phone number on your account. We'll text you a code.</p>
          <label htmlFor="phone" className="lbl" style={{ marginTop: 20 }}>Phone number</label>
          <PhoneField value={phone} onChange={setPhone} />
          <Err msg={err} />
          <button className="btn-ink" style={{ marginTop: 22 }} disabled={busy}>{busy ? 'Sending…' : 'Send code'}</button>
          <p style={{ margin: '18px 0 0', textAlign: 'center', fontSize: 14 }}><Link to="/signin" style={{ fontWeight: 600, color: '#55526A' }}>Back to sign in</Link></p>
        </form>
      ) : (
        <form onSubmit={reset} className="glass auth-card animate-rise" style={cardStyle}>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, letterSpacing: '-0.8px' }}>Choose a new password</h1>
          <p style={{ margin: '6px 0 0', fontSize: 15, color: '#6B6878', lineHeight: 1.55 }}>If {prettyPhone(full)} has a Tilli account, a code is on its way.</p>
          <div style={{ marginTop: 20 }}><CodeBoxes value={code} onChange={setCode} /></div>
          <label htmlFor="pw" className="lbl">New password</label>
          <PasswordField id="pw" value={password} onChange={setPassword} auto="new-password" />
          <p style={{ margin: '6px 0 0', fontSize: 13, color: '#6B6878' }}>At least 8 characters. This signs you out everywhere else.</p>
          <Err msg={err} />
          <button className="btn-ink" style={{ marginTop: 22 }} disabled={busy || code.length !== 6}>{busy ? 'Saving…' : 'Save and sign in'}</button>
        </form>
      )}
    </Centered>
  );
}

export function ChooseBusiness() {
  const loc = useLocation();
  const nav = useNavigate();
  const { reload } = useMe();
  const list = (loc.state as { businesses?: Session['businesses'] } | null)?.businesses ?? [];
  const [err, setErr] = useState<string | null>(null);
  const pick = async (id: string) => {
    try { store.saveSession(await api<Session>('/session/business', { body: { businessId: id } })); await reload(); nav('/app'); }
    catch (e) { setErr((e as Error).message); }
  };
  useEffect(() => { if (!list.length) nav('/signin'); }, [list.length, nav]);
  return (
    <Centered>
      <div className="glass auth-card animate-rise" style={cardStyle}>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, letterSpacing: '-0.8px' }}>Which business?</h1>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 20 }}>
          {list.map((b) => (
            <button key={b.id} onClick={() => pick(b.id)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px', borderRadius: 14, border: '1px solid rgba(22,20,31,.1)', background: 'rgba(255,255,255,.85)', fontSize: 15, fontWeight: 700, textAlign: 'left' }}>
              {b.name}<span style={{ fontSize: 12, fontWeight: 600, color: '#6B6878' }}>{b.role}</span>
            </button>
          ))}
        </div>
        <Err msg={err} />
      </div>
    </Centered>
  );
}
