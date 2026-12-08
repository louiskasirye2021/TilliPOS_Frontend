/** Small shared pieces: pills, modals with enter/exit motion, tabs with a sliding marker,
 *  numbers that count up, and toasts. All motion turns off with "reduce motion". */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

export const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function Pill({ children, tone = 'gray' }: { children: ReactNode; tone?: 'gray' | 'green' | 'orange' | 'red' | 'blue' | 'amber' }) {
  const c = { gray: ['rgba(22,20,31,.06)', '#3a3848'], green: ['#dcfce7', '#15803d'], orange: ['#fff1e8', '#c2410c'], red: ['#fef2f2', '#b91c1c'], blue: ['#e0f2fe', '#0369a1'], amber: ['#fef3c7', '#92400e'] }[tone];
  return <span style={{ display: 'inline-flex', alignItems: 'center', height: 24, padding: '0 10px', borderRadius: 999, background: c[0], color: c[1], fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>{children}</span>;
}

/** A dialog that fades and lifts in, and plays its exit before closing. Esc and the backdrop close it. */
export function Modal({ title, onClose, children, width = 520, hideTitle = false }: { title: string; onClose: () => void; children: ReactNode | ((close: () => void) => ReactNode); width?: number; hideTitle?: boolean }) {
  const [leaving, setLeaving] = useState(false);
  const close = useCallback(() => {
    if (reduceMotion()) return onClose();
    setLeaving(true);
    setTimeout(onClose, 180);
  }, [onClose]);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [close]);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} className={leaving ? 'modal leaving' : 'modal'} style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'grid', placeItems: 'center', padding: 16 }}>
      <div className="modal-backdrop" onClick={close} style={{ position: 'absolute', inset: 0, background: 'rgba(22,20,31,.38)', backdropFilter: 'blur(2px)' }} />
      <div ref={panel} tabIndex={-1} className="glass-strong modal-panel" style={{ position: 'relative', width: '100%', maxWidth: width, maxHeight: '90dvh', overflow: 'auto', borderRadius: 24, padding: 24, outline: 'none' }}>
        {!hideTitle && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 6 }}>
            <h3 style={{ margin: 0, fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em' }}>{title}</h3>
            <button onClick={close} aria-label="Close" className="icon-btn"><Icon name="x" size={20} /></button>
          </div>
        )}
        {typeof children === 'function' ? children(close) : children}
      </div>
    </div>,
    document.body,
  );
}

/** Segmented tabs; the dark marker slides to the chosen tab. */
export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode }[]; label: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [mark, setMark] = useState<CSSProperties>({ opacity: 0 });
  useLayoutEffect(() => {
    const el = wrap.current?.querySelector<HTMLElement>(`[data-v="${CSS.escape(value)}"]`);
    if (el) setMark({ opacity: 1, width: el.offsetWidth, transform: `translateX(${el.offsetLeft - 4}px)` });
  }, [value, items.length]);
  return (
    <div ref={wrap} role="tablist" aria-label={label} className="glass" style={{ position: 'relative', display: 'inline-flex', padding: 4, borderRadius: 14, gap: 2, maxWidth: '100%', overflowX: 'auto' }}>
      <span aria-hidden="true" className="tab-mark" style={{ position: 'absolute', top: 4, left: 4, height: 'calc(100% - 8px)', borderRadius: 10, background: '#16141F', ...mark }} />
      {items.map((it) => {
        const on = it.value === value;
        return <button key={it.value} data-v={it.value} role="tab" aria-selected={on} onClick={() => onChange(it.value)}
          style={{ position: 'relative', zIndex: 1, flex: 'none', height: 36, padding: '0 14px', border: 'none', borderRadius: 10, background: 'transparent', color: on ? '#fff' : '#16141F', fontSize: 14, fontWeight: on ? 700 : 600, transition: 'color 200ms' }}>{it.label}</button>;
      })}
    </div>
  );
}

/** A number that counts up to its new value (money and counts on summary cards). */
export function CountUp({ value, format = (n) => n.toLocaleString('en-US') }: { value: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (reduceMotion() || from.current === value) { setShown(value); from.current = value; return; }
    const start = performance.now(), a = from.current, dur = 650;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / dur), e = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(a + (value - a) * e));
      if (p < 1) raf = requestAnimationFrame(tick); else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className="num">{format(shown)}</span>;
}

/** Summary card used across Sales, Credit and Reports. */
export function Stat({ label, value, sub, money = true, i = 0 }: { label: string; value: number; sub?: ReactNode; money?: boolean; i?: number }) {
  return (
    <section className="glass rise" style={{ borderRadius: 20, padding: 18, ['--i' as string]: i }}>
      <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: '#6b6878' }}>{label}</p>
      <p style={{ margin: '6px 0 0', fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em' }}>{money && <span style={{ fontSize: 14, fontWeight: 600, color: '#6b6878' }}>UGX </span>}<CountUp value={value} /></p>
      {sub && <p style={{ margin: '4px 0 0', fontSize: 13, color: '#6b6878' }}>{sub}</p>}
    </section>
  );
}

// ---------------------------------------------------------------- toasts
type Toast = { id: number; text: string; tone: 'ok' | 'warn' | 'err' };
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<(Toast & { leaving?: boolean })[]>([]);
  const show = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random();
    setList((l) => [...l.slice(-2), { id, text, tone }]);
    setTimeout(() => setList((l) => l.map((t) => (t.id === id ? { ...t, leaving: true } : t))), 2600);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), 2900);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {createPortal(
        <div aria-live="polite" style={{ position: 'fixed', top: 16, right: 16, zIndex: 80, display: 'flex', flexDirection: 'column', gap: 8, pointerEvents: 'none' }}>
          {list.map((t) => (
            <div key={t.id} className={t.leaving ? 'toast leaving' : 'toast'} role="status"
              style={{ pointerEvents: 'auto', display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderRadius: 14, background: '#16141F', color: '#fff', fontSize: 14, fontWeight: 600, boxShadow: '0 16px 40px -16px rgba(22,20,31,.6)' }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: t.tone === 'ok' ? '#34d399' : t.tone === 'warn' ? '#fbbf24' : '#f87171' }} />{t.text}
            </div>
          ))}
        </div>, document.body)}
    </ToastCtx.Provider>
  );
}
