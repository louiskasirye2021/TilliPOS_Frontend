/**
 * Manager approval on the till: when the signed-in person lacks a permission
 * (cancelling an order, a bigger discount, a walk-out), a manager taps their
 * name and enters their PIN. Checked on the device, so it works offline;
 * the server re-checks that manager's permissions when the action syncs.
 */
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { useMe } from '../lib/me';
import { checkOfflinePin } from '../lib/offlinePin';
import { useTill } from '../lib/till';
import { Icon } from './Icon';
import { Modal } from './ui';

type Ask = (permission: string, what: string) => Promise<{ ok: boolean; approvedBy?: string }>;
const Ctx = createContext<Ask>(async () => ({ ok: true }));
/** `const approve = useApproval(); const a = await approve('sale.void', 'Cancel this order'); if (!a.ok) return;` */
export const useApproval = () => useContext(Ctx);

export function ApprovalProvider({ children }: { children: ReactNode }) {
  const { me } = useMe();
  const [ask, setAsk] = useState<{ permission: string; what: string } | null>(null);
  const done = useRef<(r: { ok: boolean; approvedBy?: string }) => void>(() => {});
  const request = useCallback<Ask>((permission, what) => {
    if (me?.permissions.includes(permission)) return Promise.resolve({ ok: true });
    return new Promise((resolve) => { done.current = resolve; setAsk({ permission, what }); });
  }, [me]);
  return (
    <Ctx.Provider value={request}>
      {children}
      {ask && <ApprovalDialog {...ask} onDone={(r) => { setAsk(null); done.current(r); }} />}
    </Ctx.Provider>
  );
}

function ApprovalDialog({ permission, what, onDone }: { permission: string; what: string; onDone: (r: { ok: boolean; approvedBy?: string }) => void }) {
  const { me } = useMe();
  const snap = useTill().snap;
  const managers = (snap?.staff ?? []).filter((s) => s.id !== me?.user.id && s.pin_offline && s.permissions.includes(permission));
  const [who, setWho] = useState(managers.length === 1 ? managers[0]!.id : '');
  const [pin, setPin] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (p: string) => {
    if (!who || p.length < 4) return;
    setBusy(true); setErr(null);
    const m = managers.find((x) => x.id === who)!;
    const r = await checkOfflinePin(who, p, m.pin_offline);
    setBusy(false);
    if (r.result === 'ok') return onDone({ ok: true, approvedBy: who });
    setPin('');
    setErr(r.result === 'locked' ? 'Too many wrong PINs. Try again in 15 minutes.' : r.result === 'wrong' ? `Wrong PIN. ${r.left} tries left.` : 'That PIN can\'t be checked on this till yet.');
  };
  const press = (k: string) => { setErr(null); const next = k === 'del' ? pin.slice(0, -1) : (pin + k).slice(0, 6); setPin(next); if (next.length >= 4 && k !== 'del') void submit(next); };

  return (
    <Modal title="Manager approval needed" onClose={() => onDone({ ok: false })} width={420}>
      <p style={{ margin: '0 0 14px', fontSize: 14, color: '#55526a' }}>{what}. A manager confirms with their PIN.</p>
      {!managers.length ? (
        <p style={{ fontSize: 14, color: '#b91c1c' }}>No manager with a PIN works at this branch. The owner can add one in Staff Management.</p>
      ) : (<>
        <div role="radiogroup" aria-label="Manager" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {managers.map((m) => <button key={m.id} role="radio" aria-checked={who === m.id} className={who === m.id ? 'chip on' : 'chip'} onClick={() => { setWho(m.id); setPin(''); setErr(null); }}>{m.name}</button>)}
        </div>
        <div aria-label={`${pin.length} digits entered`} style={{ display: 'flex', gap: 12, justifyContent: 'center', margin: '18px 0' }}>
          {Array.from({ length: Math.max(4, pin.length) }, (_, i) => <span key={i} style={{ width: 14, height: 14, borderRadius: '50%', boxSizing: 'border-box', ...(i < pin.length ? { background: '#16141F' } : { border: '2px solid rgba(22,20,31,.25)' }) }} />)}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k) => k === '' ? <span key="x" /> : (
            <button key={k} className="key" disabled={!who || busy} onClick={() => press(k)} aria-label={k === 'del' ? 'Delete last digit' : undefined} style={{ height: 54 }}>
              {k === 'del' ? <Icon name="back" size={20} color="#16141F" /> : k}
            </button>
          ))}
        </div>
        {err && <div className="err" role="alert" style={{ textAlign: 'center' }}>{err}</div>}
      </>)}
    </Modal>
  );
}
