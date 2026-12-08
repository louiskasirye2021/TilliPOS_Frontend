/**
 * The form kit, laid out the way our earlier POS did it:
 *  - labels above fields, fields with a light border and an orange focus ring
 *  - choices as an orange segmented toggle or bordered option cards
 *  - a footer under a thin line, buttons on the right: Cancel (outline) first,
 *    then the main action, coloured by what it does:
 *      orange = save / continue / apply     green = money in (confirm a payment)
 *      red    = destructive (cancel, void)  blue outline = credit
 *  - what's stopping the main action is written in small grey text above it.
 */
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variant = 'primary' | 'pay' | 'danger' | 'outline' | 'credit' | 'dark' | 'ghost' | 'dashed';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-orange-600 text-white shadow-sm hover:bg-orange-700',
  pay: 'bg-green-600 text-white shadow-sm hover:bg-green-700',
  danger: 'bg-red-600 text-white shadow-sm hover:bg-red-700',
  outline: 'border border-black/10 bg-white/70 text-stone-900 shadow-[0_1px_2px_rgba(22,20,31,0.05)] hover:bg-white hover:border-black/15',
  credit: 'border border-blue-300 bg-white text-blue-700 hover:bg-blue-50',
  dark: 'bg-stone-900 text-white shadow-[0_1px_2px_rgba(22,20,31,0.2),0_6px_16px_-8px_rgba(22,20,31,0.5)] hover:bg-black',
  ghost: 'text-stone-600 hover:bg-black/5',
  dashed: 'border border-dashed border-gray-300 bg-white text-gray-600 hover:border-orange-400 hover:text-orange-700',
};
const SIZE = { sm: 'h-8 rounded-lg px-3 text-xs', md: 'h-9 rounded-xl px-4 text-sm', lg: 'h-11 rounded-xl px-5 text-sm', xl: 'h-12 rounded-xl px-6 text-base' };

export function Btn({ variant = 'outline', size = 'md', className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: keyof typeof SIZE }) {
  return (
    <button type="button" {...p}
      className={cx('inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap font-medium transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0', VARIANT[variant], SIZE[size], className)}>
      {children}
    </button>
  );
}

export const inputCls = 'h-10 min-w-0 rounded-xl border border-gray-300 bg-white px-3 text-base text-stone-900 shadow-[inset_0_1px_2px_rgba(22,20,31,0.04)] outline-none transition placeholder:text-stone-400 hover:border-gray-400 focus:border-orange-500/60 focus:ring-4 focus:ring-orange-500/15 disabled:opacity-50 md:text-sm';

export function Input({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={cx(inputCls, /\bw-/.test(className ?? '') ? '' : 'w-full', className)} />;
}

/** UGX amount field: digits only, shown with thousands commas. `value` is the raw digits. */
export function MoneyInput({ value, onChange, className, ...p }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: string; onChange: (digits: string) => void }) {
  const shown = value ? Number(value).toLocaleString('en-US') : '';
  return <input {...p} inputMode="numeric" value={shown} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 12))} className={cx(inputCls, /\bw-/.test(className ?? '') ? '' : 'w-full', 'tabular-nums', className)} />;
}

export function Field({ label, htmlFor, hint, children, className }: { label: ReactNode; htmlFor?: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cx('space-y-2', className)}>
      <label htmlFor={htmlFor} className="flex items-center gap-2 text-sm font-medium leading-none text-stone-900">{label}</label>
      {children}
      {hint && <p className="text-xs text-gray-500">{hint}</p>}
    </div>
  );
}

/** Orange segmented toggle (% / UGX, Their items / An amount…). */
export function Seg<T extends string>({ value, onChange, items, label, className }: { value: T; onChange: (v: T) => void; items: [T, ReactNode][]; label: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('flex gap-2', className)}>
      {items.map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={cx('h-8 flex-1 rounded-md border px-2 text-xs font-medium transition-colors', value === v ? 'border-orange-600 bg-orange-600 text-white' : 'border-gray-300 bg-white text-gray-700 hover:border-orange-400')}>
          {l}
        </button>
      ))}
    </div>
  );
}

/** Big bordered choices with an icon (how are they paying?). */
export function OptionCards<T extends string>({ value, onChange, items, label, cols = 4 }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode; icon?: ReactNode }[]; label: string; cols?: 2 | 3 | 4 }) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('grid grid-cols-2 gap-2', cols === 3 ? 'sm:grid-cols-3' : cols === 4 ? 'sm:grid-cols-4' : '')}>
      {items.map((it) => (
        <button key={it.value} type="button" role="radio" aria-checked={value === it.value} onClick={() => onChange(it.value)}
          className={cx('flex flex-col items-center justify-center gap-1 rounded-lg border-2 py-3 text-sm transition-colors [&_svg]:h-5 [&_svg]:w-5',
            value === it.value ? 'border-orange-600 bg-orange-50 text-orange-700' : 'border-gray-200 bg-white text-gray-700 hover:border-orange-300')}>
          {it.icon}{it.label}
        </button>
      ))}
    </div>
  );
}

/** Chip choices (waiters, tables…): dark when picked. */
export function Chips<T extends string>({ value, onChange, items, label }: { value: T | null; onChange: (v: T) => void; items: [T, ReactNode][]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {items.map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={cx('h-9 rounded-full px-3.5 text-sm font-medium transition', value === v ? 'bg-orange-500 text-white shadow-sm' : 'bg-white text-stone-700 ring-1 ring-stone-200 hover:ring-stone-300')}>
          {l}
        </button>
      ))}
    </div>
  );
}

/** The amount in the middle of a money form. */
export function DueBox({ label, amount, sub, tone = 'orange' }: { label: string; amount: string; sub?: ReactNode; tone?: 'orange' | 'green' | 'red' }) {
  const t = { orange: 'border-orange-200 bg-orange-50 text-orange-600', green: 'border-green-200 bg-green-50 text-green-700', red: 'border-red-200 bg-red-50 text-red-600' }[tone];
  return (
    <div className={cx('rounded-xl border p-4 text-center', t)}>
      <p className="text-xs uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-1 text-3xl font-bold tabular-nums">{amount}</p>
      {sub && <p className="mt-1 text-xs text-gray-500">{sub}</p>}
    </div>
  );
}

export function Notice({ tone = 'blue', children }: { tone?: 'blue' | 'amber' | 'red' | 'green' | 'orange'; children: ReactNode }) {
  const t = { blue: 'border-blue-200 bg-blue-50 text-blue-900', amber: 'border-amber-200 bg-amber-50 text-amber-900', red: 'border-red-200 bg-red-50 text-red-700', green: 'border-green-200 bg-green-50 text-green-900', orange: 'border-orange-200 bg-orange-50 text-orange-900' }[tone];
  return <div role={tone === 'red' ? 'alert' : undefined} className={cx('rounded-lg border p-3 text-sm', t)}>{children}</div>;
}

/** Bottom of every form: a thin line, the reason it can't go yet, buttons on the right. */
export function Footer({ hint, children }: { hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="-mx-6 -mb-6 mt-5 space-y-2 rounded-b-3xl border-t border-stone-200/80 bg-white/60 px-6 pb-5 pt-3 max-sm:sticky max-sm:bottom-[-24px]">
      {hint && <p className="text-right text-xs text-gray-500" data-testid="form-hint">{hint}</p>}
      <div className="flex flex-wrap justify-end gap-2">{children}</div>
    </div>
  );
}
