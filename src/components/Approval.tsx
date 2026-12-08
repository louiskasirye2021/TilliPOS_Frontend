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
import { ShieldCheck } from 'lucide-react';
import { Btn, Footer, Notice } from './form';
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
    <Modal title="Manager approval needed" sub={<>{what}. A manager confirms with their PIN.</>} icon={<ShieldCheck />} center onClose={() => onDone({ ok: false })} width={360}>
      {(close) => !managers.length ? (<>
        <Notice tone="red">No manager with a PIN works at this branch. The owner can add one in Staff Management.</Notice>
        <Footer><Btn onClick={close}>Close</Btn></Footer>
      </>) : (<>
        {managers.length > 1 && (
          <div role="radiogroup" aria-label="Manager" className="mb-3 flex flex-wrap justify-center gap-1.5">
            {managers.map((m) => <button key={m.id} type="button" role="radio" aria-checked={who === m.id} onClick={() => { setWho(m.id); setPin(''); setErr(null); }}
              className={`h-9 rounded-full px-3.5 text-sm font-medium transition ${who === m.id ? 'bg-orange-500 text-white' : 'bg-white text-stone-700 ring-1 ring-stone-200 hover:ring-stone-300'}`}>{m.name}</button>)}
          </div>
        )}
        {managers.length === 1 && <p className="-mt-1 mb-3 text-center text-sm font-medium text-stone-700">{managers[0]!.name}</p>}
        <div aria-label={`${pin.length} digits entered`} className="my-2 flex justify-center gap-2">
          {Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
            <div key={i} className={`flex h-11 w-11 items-center justify-center rounded-lg border-2 ${err ? 'border-red-500 bg-red-50' : pin.length > i ? 'border-orange-600 bg-orange-50' : 'border-gray-300'}`}>
              {pin.length > i && <div className={`h-2.5 w-2.5 rounded-full ${err ? 'bg-red-500' : 'bg-orange-600'}`} />}
            </div>
          ))}
        </div>
        {err && <p role="alert" className="-mt-1 mb-2 text-center text-sm text-red-600">{err}</p>}
        <div className="mt-3 grid grid-cols-3 gap-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'cancel'].map((k) => k === 'cancel'
            ? <button key={k} type="button" onClick={close} className="h-12 rounded-xl text-sm font-medium text-gray-500 hover:bg-black/5">Cancel</button>
            : <button key={k} type="button" disabled={!who || busy} onClick={() => press(k)} aria-label={k === 'del' ? 'Delete last digit' : undefined}
                className={`h-12 rounded-xl border border-gray-300 bg-gray-100 text-lg font-semibold text-gray-900 transition disabled:opacity-50 ${k === 'del' ? 'hover:bg-red-600 hover:text-white' : 'hover:bg-orange-600 hover:text-white'}`}>
                {k === 'del' ? '←' : k}
              </button>)}
        </div>
      </>)}
    </Modal>
  );
}
