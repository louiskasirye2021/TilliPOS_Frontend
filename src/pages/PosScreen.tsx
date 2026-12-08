/**
 * The order-taking screen, laid out like our earlier POS. Built for speed under pressure:
 *  - a dark band at the top: table number, table colour and waiter are taps on the same screen
 *  - open tables in a strip: tap one to add a round
 *  - search ("3 nile" + Enter) and categories stick to the top; products are big tiles with a live count
 *  - the order on the right: green one-tap Cash / Mobile Money, orange Save to table (pay later),
 *    and "Change, mixed payment, discount or credit" for everything else.
 * On a phone the order sticks to the bottom and opens up.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRightLeft, Banknote, Check, ChevronDown, ChevronUp, Clock, CornerDownLeft, CreditCard, Footprints, GlassWater, Lock,
  Minus, MoreHorizontal, Plus, Printer, Receipt as ReceiptIcon, Search, Smartphone, Split, StickyNote, Tag, Wallet, X, AlertTriangle, CheckCircle2, Loader2,
} from 'lucide-react';
import { settle, uuidv7, type Tender } from '../shared';
import { api } from '../lib/api';
import { can, useMe } from '../lib/me';
import { act, currentSnapshot as tillSnap, nextReceiptNo, previewTotal, sync, useTill, type Order, type Product } from '../lib/till';
import { Card, PageHero } from '../components/AppShell';
import { Modal, useToast } from '../components/ui';
import { Btn, DueBox, Field, Footer, Input, MoneyInput, Notice, OptionCards, Seg } from '../components/form';
import { useApproval } from '../components/Approval';
import { CloseBillDialog, LineDialog, LinkDepositDialog, MergeDialog, MoveDialog, SplitDialog } from '../components/OrderActions';
import { PrintPortal, ReceiptPaper, receiptFrom, recentReceipts, saveReceipt, type ReceiptData } from '../components/Receipt';
import { SyncPill } from './Pos';

const money = (n: number) => Math.round(n).toLocaleString('en-US');
const ugx = (n: number) => `UGX ${money(n)}`;
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
const initials = (name: string) => { const p = name.trim().split(/\s+/); return (p.length > 1 ? p[0]![0]! + p[1]![0]! : name.slice(0, 2)).toUpperCase(); };

// ------------------------------------------------------------------ table colours

const SWATCH: Record<string, { fill: string; tick: string }> = {
  WHITE: { fill: 'bg-white', tick: 'text-stone-900' }, YELLOW: { fill: 'bg-yellow-300', tick: 'text-stone-900' }, BROWN: { fill: 'bg-amber-800', tick: 'text-white' },
  BLUE: { fill: 'bg-blue-600', tick: 'text-white' }, GREEN: { fill: 'bg-green-600', tick: 'text-white' }, RED: { fill: 'bg-red-600', tick: 'text-white' },
  BLACK: { fill: 'bg-black', tick: 'text-white' }, ORANGE: { fill: 'bg-orange-500', tick: 'text-white' }, PINK: { fill: 'bg-pink-400', tick: 'text-white' },
  PURPLE: { fill: 'bg-purple-600', tick: 'text-white' }, GREY: { fill: 'bg-gray-400', tick: 'text-white' }, GRAY: { fill: 'bg-gray-400', tick: 'text-white' },
  SILVER: { fill: 'bg-slate-300', tick: 'text-stone-900' }, GOLD: { fill: 'bg-yellow-500', tick: 'text-stone-900' }, CREAM: { fill: 'bg-amber-100', tick: 'text-stone-900' },
  WALKIN: { fill: 'bg-teal-500', tick: 'text-white' },
};
const sw = (c: string | null | undefined) => SWATCH[(c ?? '').toUpperCase().replace(/[^A-Z]/g, '')];
export function Coaster({ colour, className = 'h-4 w-4' }: { colour: string | null | undefined; className?: string }) {
  return <span aria-hidden className={cx('inline-block shrink-0 rounded-full ring-1 ring-black/15', sw(colour)?.fill ?? 'bg-stone-300', className)} />;
}

// A thin colour bar per category on each tile, so a mixed list can be scanned at a glance.
const PALETTE = ['bg-violet-500', 'bg-cyan-500', 'bg-pink-500', 'bg-teal-500', 'bg-indigo-500', 'bg-yellow-500'];
const barFor = (name: string, i: number) =>
  /beer|lager|stout/i.test(name) ? 'bg-amber-400' : /cider/i.test(name) ? 'bg-lime-500' : /spirit|whisk|gin|vodka|waragi|rum|tot/i.test(name) ? 'bg-sky-500'
  : /wine/i.test(name) ? 'bg-rose-500' : /cocktail|mocktail/i.test(name) ? 'bg-orange-700' : /soft|soda|juice|water/i.test(name) ? 'bg-red-500'
  : /food|kitchen|grill|snack|meal|dish|starter|main/i.test(name) ? 'bg-emerald-500' : PALETTE[i % PALETTE.length]!;

// "3 nile", "3x nile", "nile x3", "nile 3" -> { qty: 3, term: 'nile' }
export function parseSearch(raw: string): { qty: number; term: string } {
  const s = raw.trim();
  let m = s.match(/^(\d{1,3})\s*[x×*]?\s+(.+)$/i) || s.match(/^(\d{1,3})[x×*](.+)$/i);
  if (m) return { qty: Math.max(1, parseInt(m[1]!, 10)), term: m[2]!.trim() };
  m = s.match(/^(.+?)\s+[x×*]?\s*(\d{1,3})$/i);
  if (m && !/\d$/.test(m[1]!)) return { qty: Math.max(1, parseInt(m[2]!, 10)), term: m[1]!.trim() };
  return { qty: 1, term: s };
}

type Draft = { key: string; productId?: string; custom?: { name: string; unitPrice: number; station: string }; quantity: number; note?: string };

// ------------------------------------------------------------------ open the day

export function OpenDay() {
  const { me } = useMe();
  const [float, setFloat] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const t = useTill();
  const go = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api('/days/open', { body: { branchId: t.snap?.branch.id, startingFloat: Number(float || 0) } }); window.dispatchEvent(new Event('tilli:day')); await sync(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (<>
    <PageHero title="Point of Sale" sub={t.snap?.branch.name}><SyncPill /></PageHero>
    <Card title="Open the day">
      {can(me, 'day.end') ? (
        <form onSubmit={go} className="max-w-md space-y-4">
          <Field label="Starting float in the drawer (UGX)" htmlFor="float" hint="The cash in the drawer before the first sale. End of Day counts from this.">
            <MoneyInput id="float" value={float} onChange={setFloat} placeholder="100,000" className="h-12 text-lg" required />
          </Field>
          {err && <Notice tone="red">{err}</Notice>}
          {!t.online && <Notice tone="amber">Opening a day needs the internet once. After that the till keeps selling offline.</Notice>}
          <div className="flex justify-end"><Btn type="submit" variant="primary" size="lg" disabled={busy || !float}>{busy ? 'Opening…' : 'Open day'}</Btn></div>
        </form>
      ) : <p className="m-0 text-sm text-stone-500">No day is open at this branch. Ask a cashier or manager to open it.</p>}
    </Card>
  </>);
}

// ------------------------------------------------------------------ take payment

type Mode = 'cash' | 'momo' | 'card' | 'mixed';
function cashSuggestions(due: number) {
  if (due <= 0) return [];
  const out = new Set<number>([due]);
  for (const step of [1000, 5000, 10000, 20000, 50000]) { const v = Math.ceil(due / step) * step; if (v > due) out.add(v); }
  return [...out].sort((a, b) => a - b).slice(0, 5);
}

export function PaymentDialog({ order, userId, start = 'cash', onClose }: { order: Order; userId: string; start?: Mode | 'credit'; onClose: (receipt: ReceiptData | null) => void }) {
  const { me } = useMe();
  const approve = useApproval();
  const snap = useTill().snap!;
  const ps = snap.settings?.payments;
  const has = (m: Tender['method']) => !ps || ps.methods.includes(m);
  const momoMethods = (['mtn', 'airtel'] as const).filter(has);
  const [mode, setMode] = useState<Mode>(start === 'credit' ? 'cash' : start);
  const [credit, setCredit] = useState(start === 'credit');
  const [momo, setMomo] = useState<Tender['method']>(momoMethods[0] ?? 'mtn');
  const [cashGiven, setCashGiven] = useState('');
  const [ref, setRef] = useState('');
  const [mixed, setMixed] = useState<Record<string, string>>({});
  const [showDiscount, setShowDiscount] = useState(false);
  const [dType, setDType] = useState<'percent' | 'amount'>('percent');
  const [dVal, setDVal] = useState('');
  const [dWhy, setDWhy] = useState('');
  const [showItems, setShowItems] = useState(false);
  const [lineDisc, setLineDisc] = useState<string | null>(null);
  const [customer, setCustomer] = useState(order.customer_name ?? '');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);

  const paidBefore = order.paid ?? 0;
  const live = order.lines.filter((l) => !l.voided);
  const lines = live.map((l) => ({ unitPrice: l.unit_price, quantity: l.quantity, discount: l.discount ?? 0 }));
  const bill = previewTotal(lines);
  const dNum = dType === 'percent' ? Number(dVal || 0) : Number(dVal || 0);
  const percent = showDiscount && dType === 'percent' ? Math.min(100, dNum) : 0;
  const amount = showDiscount && dType === 'amount' ? Math.min(dNum, bill) : 0;
  const afterDiscount = previewTotal(lines, percent, amount);
  const discount = bill - afterDiscount;
  const owed = Math.max(0, afterDiscount - paidBefore);
  // A linked deposit pays first; only the rest is collected here.
  const dep = order.deposit_id ? snap.deposits?.find((x) => x.id === order.deposit_id) : undefined;
  const fromDeposit = dep ? Math.min(Math.max(0, dep.balance), owed) : 0;
  const due = owed - fromDeposit;
  const depositCoversAll = !!dep && fromDeposit > 0 && due === 0;
  const itemCount = live.reduce((a, l) => a + l.quantity, 0);
  const asked = percent || (bill ? (amount / bill) * 100 : 0);
  const mine = snap.staff.find((x) => x.id === userId);
  const maxPct = can(me, 'discount.any') ? 100 : can(me, 'discount.small') ? (mine?.max_discount_percent ?? 0) : 0;
  const needRef = ps?.requireReference !== false;
  const MIXED: [Tender['method'], string, ReactNode][] = ([['cash', 'Cash', <Wallet key="w" />], ['mtn', 'MTN MoMo', <Smartphone key="m" />], ['airtel', 'Airtel Money', <Smartphone key="a" />], ['card', 'Card', <CreditCard key="c" />], ['bank', 'Bank', <Banknote key="b" />]] as [Tender['method'], string, ReactNode][]).filter(([m]) => has(m));

  // What would be sent.
  const cash = Number(cashGiven || 0);
  const mixedLines = MIXED.map(([m]) => ({ method: m, amount: Number(mixed[m] || 0) })).filter((l) => l.amount > 0);
  const mixedTotal = mixedLines.reduce((a, l) => a + l.amount, 0);
  const tenders: { method: Tender['method']; amount: number; reference: string | null }[] = credit ? [{ method: 'credit', amount: due, reference: null }]
    : mode === 'cash' ? (cashGiven ? [{ method: 'cash', amount: cash, reference: null }] : [])
    : mode === 'momo' ? [{ method: momo, amount: due, reference: ref.trim() || null }]
    : mode === 'card' ? [{ method: 'card', amount: due, reference: ref.trim() || null }]
    : mixedLines.map((l) => ({ ...l, reference: l.method === 'cash' ? null : ref.trim() || null }));
  const all = [...(fromDeposit > 0 ? [{ method: 'deposit' as Tender['method'], amount: fromDeposit, reference: null }] : []), ...(depositCoversAll ? [] : tenders)];
  let check: { applied: number[]; change: number } | null = null; let problem = '';
  try { check = settle(owed, all.map((t, i) => ({ id: String(i), ...t, reference: t.reference ?? '' }))); } catch (e) { problem = (e as Error).message; }
  const usesRef = !credit && (mode === 'momo' || mode === 'card' || (mode === 'mixed' && mixedLines.some((l) => l.method !== 'cash')));

  let blocker = '';
  if (depositCoversAll) { /* nothing to collect */ }
  else if (credit) { if (!customer.trim()) blocker = "Type the customer's name"; }
  else if (mode === 'cash') { if (!cashGiven) blocker = 'Enter the cash received'; else if (cash < due) blocker = `Short by ${ugx(due - cash)}`; }
  else if (mode === 'mixed') { if (!mixedLines.length) blocker = 'Enter how much came in each way'; else if (mixedTotal < due) blocker = `Still needed: ${ugx(due - mixedTotal)}`; else if (problem) blocker = 'Only cash can give change. Mobile money and card must not be more than what is owed'; }
  if (!blocker && !depositCoversAll && usesRef && needRef && ref.trim().length < 4) blocker = 'Type the transaction ID';
  if (!blocker && dType === 'percent' && showDiscount && dNum > 100) blocker = 'A discount can\'t be more than 100%';
  const canConfirm = !busy && !blocker && !!check;

  const confirm = async () => {
    if (!canConfirm || !check) return;
    let approvedBy: string | undefined;
    if (asked > maxPct + 1e-9) {
      const a = await approve('discount.any', `Give ${percent ? `${percent}%` : ugx(amount)} off this bill`);
      if (!a.ok) return;
      approvedBy = a.approvedBy;
    }
    setBusy(true);
    try {
      const s = tillSnap();
      const ids = all.map(() => uuidv7());
      const payments = all.map((t, i) => ({ method: t.method, tendered: t.amount, amount: check!.applied[i]!, reference: t.reference }));
      if (paidBefore > 0) payments.unshift({ method: 'cash', tendered: paidBefore, amount: paidBefore, reference: 'Paid earlier (split)' });
      const receipt = s ? receiptFrom(s, { ...order, discount_amount: amount }, { kind: 'receipt', discountPercent: percent, payments, change: check.change, cashier: s.staff.find((x) => x.id === userId)?.name ?? null }) : null;
      await act('order.pay', { orderId: order.id, discountPercent: percent, discountAmount: amount, customerName: customer.trim() || null, customerPhone: phone.trim() || null,
        tenders: all.map((t, i) => ({ id: ids[i], method: t.method, amount: t.amount, reference: t.reference })) }, userId, approvedBy);
      if (receipt) await saveReceipt(receipt);
      onClose(receipt);
    } finally { setBusy(false); }
  };

  const modes = ([['cash', 'Cash', <Wallet key="w" />], ['momo', 'Mobile Money', <Smartphone key="m" />], ['card', 'Card', <CreditCard key="c" />], ['mixed', 'Mixed', <Split key="x" />]] as [Mode, string, ReactNode][])
    .filter(([m]) => m === 'cash' ? has('cash') : m === 'momo' ? momoMethods.length > 0 : m === 'card' ? has('card') : MIXED.length > 1);
  const dLine = lineDisc ? order.lines.find((l) => l.id === lineDisc) : undefined;

  return (
    <Modal title={credit ? 'Credit sale' : 'Take payment'} tone="orange" sub={`${order.table_label ?? 'No table'} · ${order.waiter} · ${order.receipt_no}`} onClose={() => !busy && onClose(null)} width={540}>
      {(close) => (<div className="space-y-4" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); void confirm(); } }}>
        <DueBox label={credit ? 'Goes on credit' : 'Amount to collect'} amount={ugx(due)} tone={credit ? 'orange' : 'orange'}
          sub={<>{itemCount} item{itemCount === 1 ? '' : 's'} · bill {ugx(bill)}{discount > 0 && <span className="text-red-600"> · discount −{ugx(discount)}</span>}{paidBefore > 0 && <span className="text-green-700"> · {ugx(paidBefore)} paid earlier</span>}</>} />

        {dep && (
          <Notice tone={fromDeposit > 0 ? 'green' : 'amber'}>
            {fromDeposit > 0 ? (<>
              <p className="m-0 flex justify-between gap-2 font-medium"><span>From {dep.customer_name}'s deposit</span><span className="tabular-nums">−{ugx(fromDeposit)}</span></p>
              <p className="m-0 mt-0.5 text-xs">{depositCoversAll ? `The deposit covers the whole bill. ${ugx(dep.balance - fromDeposit)} will be left on it.` : `The deposit is used up. Collect the other ${ugx(due)} below.`}</p>
            </>) : <>{dep.customer_name}'s deposit has nothing left. Collect the whole bill below.</>}
          </Notice>
        )}
        {depositCoversAll ? null : credit ? (
          <div className="space-y-3">
            <Notice tone="blue">The customer takes the bill now and pays later. It shows in Credit Sales until it's paid.</Notice>
            <Field label="Customer name" htmlFor="cust"><Input id="cust" autoFocus value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Who is taking it on credit" /></Field>
            <Field label={<>Phone <span className="font-normal text-gray-500">(for reminders)</span></>} htmlFor="cphone"><Input id="cphone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07…" /></Field>
            <button type="button" onClick={() => setCredit(false)} className="text-sm font-medium text-emerald-700 hover:underline">← They're paying now instead</button>
          </div>
        ) : (<>
          <Field label="How are they paying?">
            <OptionCards label="Payment method" value={mode} onChange={(m) => { setMode(m); setRef(''); }} cols={modes.length === 3 ? 3 : 4} items={modes.map(([v, l, i]) => ({ value: v, label: l, icon: i }))} />
          </Field>

          {mode === 'cash' && (
            <div className="space-y-2">
              <Field label="Cash received" htmlFor="cash-given"><MoneyInput id="cash-given" autoFocus aria-label="Cash received" value={cashGiven} onChange={setCashGiven} placeholder="Type what they handed over" className="h-12 text-lg" /></Field>
              <div className="flex flex-wrap gap-2">
                {cashSuggestions(due).map((a) => <Btn key={a} size="sm" className="border-gray-300 hover:border-orange-600 hover:bg-orange-50" onClick={() => setCashGiven(String(a))}>{a === due ? 'Exact' : money(a)}</Btn>)}
              </div>
              {cashGiven && (
                <div className={cx('flex items-center justify-between rounded-lg border p-3', cash - due >= 0 ? 'border-green-200 bg-green-50' : 'border-red-200 bg-red-50')}>
                  <span className="text-sm text-gray-700">{cash - due >= 0 ? 'Give change' : 'Short by'}</span>
                  <span className={cx('text-xl font-bold tabular-nums', cash - due >= 0 ? 'text-green-700' : 'text-red-600')} data-testid="cash-change">{ugx(Math.abs(cash - due))}</span>
                </div>
              )}
            </div>
          )}
          {(mode === 'momo' || mode === 'card') && (
            <div className="space-y-3">
              {mode === 'momo' && momoMethods.length > 1 && <Seg label="Network" value={momo} onChange={setMomo} items={momoMethods.map((m) => [m, m === 'mtn' ? 'MTN MoMo' : 'Airtel Money'])} />}
              <Notice tone="blue">{mode === 'momo' ? <>Check that <strong>{ugx(due)}</strong> has come in on the business's mobile money before confirming.</> : <>Charge <strong>{ugx(due)}</strong> on the card machine, then confirm.</>}</Notice>
            </div>
          )}
          {mode === 'mixed' && (
            <div className="space-y-2">
              <p className="text-xs text-gray-500">Part cash, part mobile money and so on. Type each amount, or tap “Rest” to put what's left on that method.</p>
              {MIXED.map(([m, label, icon]) => (
                <div key={m} className="flex items-center gap-2">
                  <div className="flex w-32 shrink-0 items-center gap-1.5 text-sm text-gray-700 [&_svg]:h-4 [&_svg]:w-4">{icon}{label}</div>
                  <MoneyInput aria-label={`${label} amount`} value={mixed[m] ?? ''} onChange={(v) => setMixed((p) => ({ ...p, [m]: v }))} placeholder="0" />
                  <Btn size="sm" className="border-gray-300" disabled={mixedTotal >= due && !Number(mixed[m] || 0)}
                    onClick={() => { const others = mixedTotal - Number(mixed[m] || 0); setMixed((p) => ({ ...p, [m]: String(Math.max(0, due - others)) })); }}>Rest</Btn>
                </div>
              ))}
              <div className="space-y-1 rounded-lg bg-gray-50 p-3 text-sm">
                <div className="flex justify-between"><span className="text-gray-600">Entered</span><span className="tabular-nums">{ugx(mixedTotal)}</span></div>
                <div className="flex justify-between"><span className="text-gray-600">{mixedTotal < due ? 'Still needed' : 'Change (from cash)'}</span>
                  <span className={cx('font-semibold tabular-nums', mixedTotal < due ? 'text-red-600' : 'text-green-700')}>{ugx(Math.abs(due - mixedTotal))}</span></div>
              </div>
            </div>
          )}
          {usesRef && (
            <Field label={<>{mode === 'card' ? 'Card slip number' : 'Mobile Money transaction ID'} {!needRef && <span className="font-normal text-gray-500">(recommended)</span>}</>} htmlFor="pay-ref"
              hint="From the customer's message. Tilli warns if the same one is used for another bill.">
              <Input id="pay-ref" className="h-11 font-mono uppercase tracking-wide" autoComplete="off" value={ref} onChange={(e) => setRef(e.target.value.toUpperCase())} placeholder="e.g. MP2411…" />
            </Field>
          )}
        </>)}

        {/* Discount on the whole bill */}
        {paidBefore === 0 && (
          <div className="space-y-2 border-t pt-3">
            {!showDiscount ? (
              <Btn variant="dashed" size="sm" className="w-full" onClick={() => setShowDiscount(true)}><Tag />Discount the whole bill</Btn>
            ) : (
              <div className="space-y-2 rounded-lg border border-orange-200 bg-white p-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 text-sm font-medium"><Tag className="h-3.5 w-3.5" /> Discount on the whole bill</span>
                  <button type="button" aria-label="Remove discount" onClick={() => { setShowDiscount(false); setDVal(''); setDWhy(''); }} className="text-gray-400 hover:text-gray-600"><X className="h-4 w-4" /></button>
                </div>
                <div className="flex items-center gap-2">
                  <Seg label="Discount type" className="flex-1" value={dType} onChange={(v) => { setDType(v); setDVal(''); }} items={[['percent', '%'], ['amount', 'UGX']]} />
                  {dType === 'percent'
                    ? <Input aria-label="Discount percent" inputMode="decimal" className="h-8 w-24" placeholder="%" value={dVal} onChange={(e) => setDVal(e.target.value.replace(/[^\d.]/g, '').slice(0, 5))} />
                    : <MoneyInput aria-label="Discount amount" className="h-8 w-28" placeholder="Amount" value={dVal} onChange={setDVal} />}
                </div>
                {asked > maxPct + 1e-9 && <p className="text-xs text-amber-700">More than you can give alone. A manager confirms with their PIN.</p>}
                <Input value={dWhy} onChange={(e) => setDWhy(e.target.value)} placeholder="Reason (optional), e.g. loyal customer, complaint" />
              </div>
            )}
          </div>
        )}

        {/* The items, with a discount on one line */}
        <div className="rounded-lg border">
          <button type="button" onClick={() => setShowItems((v) => !v)} className="flex w-full items-center justify-between px-3 py-2 text-sm text-gray-700">
            <span>Items on this bill ({live.length}) · discount one item</span>{showItems ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {showItems && (
            <div className="max-h-64 space-y-2 overflow-y-auto px-3 pb-3">
              {live.map((l) => (
                <div key={l.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 flex-1 text-gray-700">{l.quantity}× {l.name}{!!l.discount && <span className="block text-[11px] text-green-600">−{money(l.discount)} discount</span>}</span>
                  <span className="shrink-0 tabular-nums text-gray-900">{money(l.unit_price * l.quantity - (l.discount ?? 0))}</span>
                  <button type="button" onClick={() => setLineDisc(l.id)} className="shrink-0 text-gray-400 hover:text-orange-600" title="Discount this item" aria-label={`Discount ${l.name}`}><Tag className="h-3.5 w-3.5" /></button>
                </div>
              ))}
            </div>
          )}
        </div>

        <Footer hint={blocker}>
          <Btn onClick={close} disabled={busy}>Cancel</Btn>
          {!credit && !depositCoversAll && has('credit') && <Btn variant="credit" onClick={() => setCredit(true)} disabled={busy}>Credit payment</Btn>}
          <Btn variant={credit ? 'primary' : 'pay'} onClick={() => void confirm()} disabled={!canConfirm}>
            {busy ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}{depositCoversAll ? `Pay ${ugx(fromDeposit)} from deposit` : credit ? `Put ${ugx(due)} on credit` : `Confirm ${ugx(due)}`}
          </Btn>
        </Footer>
        {dLine && <LineDialog line={dLine} order={order} start="discount" onClose={() => setLineDisc(null)} />}
      </div>)}
    </Modal>
  );
}

// ------------------------------------------------------------------ the screen

export function PosScreen() {
  const { me } = useMe();
  const t = useTill();
  const snap = t.snap!;
  const nav = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();

  const sellers = useMemo(() => snap.staff.filter((s) => s.permissions.includes('sell')), [snap.staff]);
  const defaultWaiter = me && (me.role === 'Waiter' || sellers.length === 1) ? (sellers.find((s) => s.id === me.user.id) ?? sellers[0])?.id ?? '' : '';
  const colours = useMemo(() => [...new Set(snap.tables.map((x) => x.colour).filter((c): c is string => !!c))], [snap.tables]);

  const [tableNo, setTableNo] = useState('');
  const [colour, setColour] = useState('');
  const [waiterId, setWaiterId] = useState(defaultWaiter);
  const [walkIn, setWalkIn] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft[]>([]);
  const [search, setSearch] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [category, setCategory] = useState('popular');
  const [cartOpen, setCartOpen] = useState(false);
  const [showCustom, setShowCustom] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [notingKey, setNotingKey] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState<{ id: string; start: Mode | 'credit' } | null>(null);
  const [dialog, setDialog] = useState<null | { kind: 'line'; lineId: string } | { kind: 'move' | 'merge' | 'split' | 'cancel' | 'walkout' | 'deposit' }>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [showReceipt, setShowReceipt] = useState<ReceiptData | null>(null);
  const [printing, setPrinting] = useState<ReceiptData | null>(null);
  const [history, setHistory] = useState<ReceiptData[] | null>(null);
  const [popular, setPopular] = useState<string[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);

  // ?order=… opens an existing bill (from the Waiting List or My Day).
  useEffect(() => {
    const id = params.get('order');
    if (id && snap.orders.some((x) => x.id === id)) { setEditing(id); setParams({}, { replace: true }); }
  }, [params, snap.orders, setParams]);

  // Best sellers: what this till sold recently plus what's on the open tables.
  useEffect(() => {
    void recentReceipts().then((rs) => {
      const n = new Map<string, number>();
      for (const r of rs) for (const l of r.lines) n.set(l.name, (n.get(l.name) ?? 0) + l.quantity);
      for (const o of snap.orders) for (const l of o.lines) n.set(l.name, (n.get(l.name) ?? 0) + l.quantity);
      setPopular(snap.products.filter((p) => n.has(p.name)).sort((a, b) => n.get(b.name)! - n.get(a.name)!).slice(0, 18).map((p) => p.id));
    });
  }, [snap.orders.length, snap.products]);

  const order = editing ? snap.orders.find((o) => o.id === editing) : undefined;
  // The bill was paid, merged or cancelled elsewhere.
  useEffect(() => { if (editing && !order && !busy) setEditing(null); }, [editing, order, busy]);
  const tableLocked = !!order;

  // Categories, with Popular first when there's anything to show.
  const catIndex = new Map(snap.categories.map((c, i) => [c.id, i]));
  const catName = (id: string) => snap.categories.find((c) => c.id === id)?.name ?? '';
  const counts = useMemo(() => { const m = new Map<string, number>(); for (const p of snap.products) m.set(p.category_id, (m.get(p.category_id) ?? 0) + 1); return m; }, [snap.products]);
  const cats = [...(popular.length ? [{ id: 'popular', name: 'Popular' }] : []), ...snap.categories.filter((c) => counts.get(c.id))];
  useEffect(() => { if (!cats.some((c) => c.id === category) && cats.length) setCategory(cats[0]!.id); }, [cats.map((c) => c.id).join(), category]); // eslint-disable-line react-hooks/exhaustive-deps

  const { qty: searchQty, term } = parseSearch(search);
  const termLower = term.toLowerCase();
  const searching = termLower.length > 0;
  const shown = useMemo(() => {
    if (searching) {
      return snap.products.filter((p) => p.name.toLowerCase().includes(termLower))
        .sort((a, b) => (a.name.toLowerCase().startsWith(termLower) ? 0 : 1) - (b.name.toLowerCase().startsWith(termLower) ? 0 : 1) || a.name.localeCompare(b.name));
    }
    if (category === 'popular') { const byId = new Map(snap.products.map((p) => [p.id, p])); return popular.map((id) => byId.get(id)).filter((p): p is Product => !!p); }
    return snap.products.filter((p) => p.category_id === category).sort((a, b) => a.name.localeCompare(b.name));
  }, [searching, termLower, category, snap.products, popular]);
  useEffect(() => setActiveIndex(0), [termLower]);

  if (!me) return null;
  const byId = (id: string) => snap.products.find((p) => p.id === id);
  const priceOf = (l: Draft) => (l.custom ? l.custom.unitPrice : byId(l.productId!)?.price ?? 0);
  const nameOf = (l: Draft) => (l.custom ? l.custom.name : byId(l.productId!)?.name ?? 'Item');
  const out = (p: Product) => p.track_stock && p.stock <= 0;
  // Out-of-stock items stay sellable (stock may not be counted yet); the tile says so.
  const inDraft = (pid: string) => draft.filter((l) => l.productId === pid).reduce((a, l) => a + l.quantity, 0);

  const add = (p: Product, n = 1) => {
    setDraft((d) => { const x = d.find((l) => l.productId === p.id && !l.note); return x ? d.map((l) => (l === x ? { ...l, quantity: l.quantity + n } : l)) : [...d, { key: uuidv7(), productId: p.id, quantity: n }]; });
  };
  const changeQty = (key: string, delta: number) => setDraft((d) => d.map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l)).filter((l) => l.quantity > 0));
  const removeOneOf = (pid: string) => { const l = draft.find((x) => x.productId === pid); if (l) changeQty(l.key, -1); };
  const pickFromSearch = (p: Product | undefined) => { if (!p) return; add(p, searchQty); setSearch(''); searchRef.current?.focus(); };
  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); pickFromSearch(shown[activeIndex]); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIndex((i) => Math.min(i + 1, Math.max(shown.length - 1, 0))); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIndex((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Escape') setSearch('');
  };
  const addCustom = () => {
    const price = Number(customPrice || 0);
    if (!customName.trim() || price <= 0) return;
    setDraft((d) => [...d, { key: uuidv7(), custom: { name: customName.trim(), unitPrice: price, station: 'none' }, quantity: 1 }]);
    setCustomName(''); setCustomPrice(''); setShowCustom(false);
  };
  const saveNote = () => { setDraft((d) => d.map((l) => (l.key === notingKey ? { ...l, note: noteDraft.trim() || undefined } : l))); setNotingKey(null); setNoteDraft(''); };

  // --- what's on the bill, and what's stopping it ---
  const live = order?.lines.filter((l) => !l.voided) ?? [];
  const paid = order?.paid ?? 0;
  const billTotal = previewTotal([...live.map((l) => ({ unitPrice: l.unit_price, quantity: l.quantity, discount: l.discount ?? 0 })), ...draft.map((l) => ({ unitPrice: priceOf(l), quantity: l.quantity }))], order?.discount_percent ?? 0, order?.discount_amount ?? 0);
  const total = Math.max(0, billTotal - paid);
  const count = live.reduce((a, l) => a + l.quantity, 0) + draft.reduce((a, l) => a + l.quantity, 0);
  const label = walkIn ? (tableNo.trim() || 'Counter') : [tableNo.trim(), colour].filter(Boolean).join(' ');
  const matchTable = !walkIn && tableNo.trim() ? snap.tables.find((x) => x.name.trim().toLowerCase() === tableNo.trim().toLowerCase() && (!colours.length || (x.colour ?? '').toLowerCase() === colour.toLowerCase())) : undefined;
  const conflict = !tableLocked && !walkIn && tableNo.trim() && (colour || !colours.length)
    ? snap.orders.find((o) => (matchTable && o.table_id === matchTable.id) || (o.table_label ?? '').trim().toLowerCase() === label.toLowerCase()) : undefined;
  const missing = !draft.length && !live.length ? 'Tap drinks to add them'
    : tableLocked ? ''
    : !walkIn && !tableNo.trim() ? 'Enter a table number to continue'
    : !walkIn && colours.length && !colour ? 'Pick a table colour to continue'
    : !waiterId ? 'Pick the waiter to continue' : '';
  const blocked = !!missing || !!conflict || busy;
  const quickPayBlocked = blocked || total <= 0;
  const walkInCounter = walkIn && !tableNo.trim();
  const hint = conflict ? `Table ${conflict.table_label} is already open` : missing;
  const otherOpen = snap.orders.filter((o) => o.id !== editing);

  const reset = () => { setDraft([]); setEditing(null); setTableNo(''); setColour(''); setWalkIn(false); setWaiterId(defaultWaiter); setSearch(''); setCartOpen(false); setNotingKey(null); };

  /** Open the bill if it's new, then send this round. Returns the order id. */
  const commit = async (): Promise<string | null> => {
    if (blocked && !(tableLocked && !missing)) return null;
    setBusy(true);
    try {
      let id = editing;
      if (!id) {
        id = uuidv7();
        await act('order.open', { orderId: id, dayId: snap.day!.id, tableId: matchTable?.id ?? null, tableLabel: label || null, receiptNo: await nextReceiptNo(),
          customerName: walkIn && tableNo.trim() ? tableNo.trim() : null, waiterId: waiterId || undefined }, me.user.id);
        setEditing(id);
      }
      if (draft.length) {
        await act('order.lines', { orderId: id, lines: draft.map((l) => (l.custom
          ? { id: uuidv7(), quantity: l.quantity, note: l.note || null, custom: l.custom }
          : { id: uuidv7(), productId: l.productId, quantity: l.quantity, unitPrice: priceOf(l), note: l.note || null })) }, me.user.id);
        setDraft([]);
      }
      return id;
    } finally { setBusy(false); }
  };

  const quickCash = async () => {
    const id = await commit(); if (!id) return;
    const s = tillSnap(); const o = s?.orders.find((x) => x.id === id); if (!s || !o) return;
    const due = o.total - (o.paid ?? 0);
    const payments: ReceiptData['payments'] = [{ method: 'cash', tendered: due, amount: due, reference: null }];
    if (o.paid) payments.unshift({ method: 'cash', tendered: o.paid, amount: o.paid, reference: 'Paid earlier (split)' });
    const receipt = receiptFrom(s, o, { kind: 'receipt', payments, change: 0, cashier: me.user.name });
    await act('order.pay', { orderId: id, discountPercent: o.discount_percent ?? 0, discountAmount: o.discount_amount ?? 0, customerName: o.customer_name, customerPhone: null, tenders: [{ id: uuidv7(), method: 'cash', amount: due, reference: null }] }, me.user.id);
    await saveReceipt(receipt);
    reset(); setShowReceipt(receipt);
  };
  const openPay = async (start: Mode | 'credit') => { const id = await commit(); if (id) setPaying({ id, start }); };
  const saveToTable = async () => { const id = await commit(); if (id) { toast(`Saved to ${label || order?.table_label || 'the table'}`); reset(); } };
  const printBill = async () => { const id = await commit(); const s = tillSnap(); const o = s?.orders.find((x) => x.id === id); if (s && o) setPrinting(receiptFrom(s, o, { kind: 'bill' })); };

  const isLate = false;
  const band = 'bg-[#17151e] [background-image:radial-gradient(90%_160%_at_0%_0%,rgba(242,100,25,0.24),transparent_55%),radial-gradient(60%_140%_at_100%_0%,rgba(255,255,255,0.05),transparent_55%)]';
  const orderDeposit = order?.deposit_id ? snap.deposits?.find((x) => x.id === order.deposit_id) : undefined;
  const waiterName = order ? order.waiter : snap.staff.find((s) => s.id === waiterId)?.name ?? '';

  // ---------- table details (the dark band) ----------
  const bandButton = 'inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/10 px-3 text-sm font-medium text-white ring-1 ring-white/20 hover:bg-white/20 [&_svg]:h-4 [&_svg]:w-4 [&_svg]:text-orange-300';
  const tableDetails = order ? (
    <div className="flex flex-wrap items-center gap-3">
      <span className="flex h-12 items-center gap-2.5 rounded-xl bg-white/10 px-4 text-white">
        <Lock className="h-4 w-4 text-orange-300" /><Coaster colour={snap.tables.find((x) => x.id === order.table_id)?.colour} />
        <span className="text-xl font-bold tabular-nums">{order.table_label ?? order.receipt_no}</span>
      </span>
      <span className="flex items-center gap-2 text-white/80"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-xs font-semibold">{initials(order.waiter || '?')}</span>{order.waiter}</span>
      <span className="rounded-full bg-orange-400/15 px-3 py-1 text-xs font-medium text-orange-200">Adding to an open table</span>
      <button type="button" onClick={() => setDialog({ kind: 'move' })} className={bandButton} data-testid="pos-change-table"><ArrowRightLeft />Change table or waiter</button>
      <button type="button" onClick={() => setDialog({ kind: 'split' })} className={bandButton} disabled={!live.length}><Split />Split the bill</button>
      <div className="relative">
        <button type="button" onClick={() => setMoreOpen((v) => !v)} aria-haspopup="menu" aria-expanded={moreOpen} className={bandButton}><MoreHorizontal />More</button>
        {moreOpen && (<>
          <div className="fixed inset-0 z-40" onClick={() => setMoreOpen(false)} />
          <div role="menu" className="absolute left-0 top-11 z-50 w-56 overflow-hidden rounded-xl bg-white p-1 shadow-xl ring-1 ring-black/10">
            {([['deposit', order.deposit_id ? 'Deposit…' : 'Pay from a deposit', ''], ['merge', 'Merge with another table', ''], ['cancel', 'Cancel order', 'text-red-600'], ['walkout', 'Walked out without paying', 'text-red-600']] as const).map(([k, l, c]) => (
              <button key={k} role="menuitem" type="button" onClick={() => { setMoreOpen(false); setDialog({ kind: k }); }} className={cx('block w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium hover:bg-stone-100', c || 'text-stone-900')}>{l}</button>
            ))}
          </div>
        </>)}
      </div>
    </div>
  ) : (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
      <div>
        <p className="mb-1.5 text-xs font-medium text-white/50">{walkIn ? 'Customer (optional)' : 'Table'}</p>
        <div className="flex items-center gap-2">
          {walkIn ? (
            <input aria-label="Customer name" value={tableNo} onChange={(e) => setTableNo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); searchRef.current?.focus(); } }} placeholder="Name, or leave empty"
              className="h-12 w-52 rounded-xl bg-white/10 px-3 text-lg font-semibold text-white ring-1 ring-teal-300/60 placeholder:text-sm placeholder:font-medium placeholder:text-white/40 focus:bg-white/15 focus:outline-none focus:ring-2 focus:ring-teal-300" />
          ) : (
            <input aria-label="Table number" value={tableNo} onChange={(e) => setTableNo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); searchRef.current?.focus(); } }} placeholder="No."
              list="pos-tables" style={{ width: `${Math.min(14, Math.max(5, tableNo.length + 2))}ch` }}
              className={cx('h-12 min-w-[5rem] rounded-xl bg-white/10 px-2 text-center font-bold tabular-nums text-white ring-1 ring-white/15 placeholder:text-base placeholder:font-medium placeholder:text-white/35 focus:bg-white/15 focus:outline-none focus:ring-2 focus:ring-orange-400', tableNo.length > 3 ? 'text-lg' : 'text-2xl')} />
          )}
          <datalist id="pos-tables">{[...new Set(snap.tables.map((x) => x.name))].map((n) => <option key={n} value={n} />)}</datalist>
          <button type="button" onClick={() => { setWalkIn((v) => !v); setTableNo(''); setColour(''); }} aria-pressed={walkIn}
            className={cx('flex h-12 items-center gap-1.5 rounded-xl px-3 text-sm font-medium transition', walkIn ? 'bg-teal-500 text-white' : 'bg-white/[0.07] text-white/75 ring-1 ring-white/10 hover:bg-white/15 hover:text-white')}>
            <Footprints className="h-4 w-4" />{walkIn ? 'Walk-in' : 'No table'}
          </button>
        </div>
      </div>
      {!walkIn && colours.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-medium text-white/50">Colour{colour ? <span className="text-white/80"> · {colour}</span> : ''}</p>
          <div className="flex h-12 items-center gap-2" role="radiogroup" aria-label="Table colour">
            {colours.map((c) => {
              const on = colour === c;
              return (
                <button key={c} type="button" role="radio" aria-checked={on} aria-label={c} title={c} onClick={() => setColour(c)}
                  className={cx('flex h-10 w-10 items-center justify-center rounded-full transition', sw(c)?.fill ?? 'bg-stone-300', on ? `scale-105 ring-[3px] ring-orange-400 ring-offset-2 ${isLate ? 'ring-offset-orange-950' : 'ring-offset-stone-900'}` : 'ring-1 ring-white/25 hover:scale-105')}>
                  {on && <Check className={cx('h-5 w-5', sw(c)?.tick)} strokeWidth={3} />}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="min-w-0 flex-1 basis-full sm:basis-auto">
        <p className="mb-1.5 text-xs font-medium text-white/50">{walkIn ? 'Served by' : 'Waiter'}</p>
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0" role="radiogroup" aria-label="Waiter">
          {sellers.map((w) => {
            const on = waiterId === w.id;
            return (
              <button key={w.id} type="button" role="radio" aria-checked={on} aria-label={w.name} onClick={() => setWaiterId(w.id)}
                className={cx('flex h-10 shrink-0 items-center gap-2 rounded-full pl-1 pr-3.5 text-sm font-medium transition', on ? 'bg-orange-500 text-white shadow-sm shadow-orange-950/40' : 'bg-white/[0.07] text-white/75 hover:bg-white/15 hover:text-white')}>
                <span className={cx('flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-semibold', on ? 'bg-white/25' : 'bg-white/10')}>{initials(w.name)}</span>{w.name}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  // ---------- the order (ticket) ----------
  const ticketColour = order ? snap.tables.find((x) => x.id === order.table_id)?.colour : walkIn ? 'walkin' : colour;
  const ticketHeader = (
    <div className="flex min-w-0 items-center gap-3">
      {(order || (tableNo.trim() && (colour || walkIn))) && ticketColour ? <Coaster colour={ticketColour} className="h-9 w-9" />
        : <span className="flex h-9 w-9 items-center justify-center rounded-full bg-stone-100 text-stone-400"><GlassWater className="h-4 w-4" /></span>}
      <div className="min-w-0 text-left">
        <p className="truncate font-semibold text-stone-900">
          {order ? (order.table_label ?? order.receipt_no) : walkIn ? `Walk-in${tableNo.trim() ? ` · ${tableNo.trim()}` : ''}` : tableNo.trim() ? `Table ${tableNo.trim()}` : 'New order'}
          {!order && !walkIn && tableNo.trim() && colour && <span className="font-normal text-stone-500"> · {colour}</span>}
        </p>
        <p className="truncate text-sm text-stone-500">{waiterName || 'No waiter picked'}{order ? ` · ${order.receipt_no}` : ''}</p>
        {orderDeposit && <p className="m-0 mt-0.5 inline-flex rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-medium text-green-700">Deposit: {orderDeposit.customer_name} · {money(orderDeposit.balance)} left</p>}
      </div>
    </div>
  );

  const cartLines = (
    <div>
      {!live.length && !draft.length && (
        <div className="flex flex-col items-center px-6 py-8 text-center">
          <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-orange-50 text-orange-500"><GlassWater className="h-6 w-6" /></span>
          <p className="font-medium text-stone-700">Nothing on this order yet</p>
          <p className="mt-1 text-sm text-stone-500">Tap drinks on the left, or search and press Enter.</p>
        </div>
      )}
      <ul className="divide-y divide-stone-100">
        {live.map((l) => (
          <li key={l.id} className="py-2.5">
            <button type="button" onClick={() => setDialog({ kind: 'line', lineId: l.id })} title="Note, discount or void" className="flex w-full items-center gap-2 rounded-lg text-left hover:bg-stone-50">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-stone-700">
                  {l.quantity} × {l.name}
                  {l.custom && <span className="ml-1.5 rounded bg-blue-50 px-1 text-[10px] font-medium text-blue-700">Custom</span>}
                  {l.pending && <span className="ml-1.5 rounded bg-amber-50 px-1 text-[10px] font-medium text-amber-700">Not sent yet</span>}
                </p>
                <p className="text-xs tabular-nums text-stone-500">
                  Sent · {money(l.unit_price)} each{!!l.discount && <span className="text-green-700"> · −{money(l.discount)}</span>}
                  {l.note && <span className="ml-1 italic">· {l.note}</span>}
                </p>
              </div>
              <span className="w-[4.5rem] text-right text-sm font-semibold tabular-nums text-stone-900">{money(l.unit_price * l.quantity - (l.discount ?? 0))}</span>
              <MoreHorizontal className="h-4 w-4 shrink-0 text-stone-300" />
            </button>
          </li>
        ))}
        {live.length > 0 && draft.length > 0 && <li className="pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-orange-600">New round</li>}
        {draft.map((item) => (
          <li key={item.key} className="line-in py-2.5">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-stone-900" title={nameOf(item)}>{nameOf(item)}{item.custom && <span className="ml-1.5 rounded bg-blue-50 px-1 text-[10px] font-medium text-blue-700">Custom</span>}</p>
                <p className="text-xs tabular-nums text-stone-500">{money(priceOf(item))} each{item.note && <span className="ml-1 italic">· {item.note}</span>}</p>
              </div>
              <div className="flex items-center rounded-full bg-stone-100 p-0.5">
                <button type="button" aria-label={`One less ${nameOf(item)}`} onClick={() => changeQty(item.key, -1)} className="flex h-8 w-8 items-center justify-center rounded-full text-stone-600 hover:bg-white hover:shadow-sm"><Minus className="h-3.5 w-3.5" /></button>
                <span className="w-6 text-center text-sm font-semibold tabular-nums">{item.quantity}</span>
                <button type="button" aria-label={`One more ${nameOf(item)}`} onClick={() => changeQty(item.key, 1)} className="flex h-8 w-8 items-center justify-center rounded-full text-orange-600 hover:bg-white hover:shadow-sm"><Plus className="h-3.5 w-3.5" /></button>
              </div>
              <span className="w-[4.5rem] text-right text-sm font-semibold tabular-nums text-stone-900">{money(priceOf(item) * item.quantity)}</span>
              <div className="flex flex-col">
                <button type="button" aria-label={`Remove ${nameOf(item)}`} onClick={() => setDraft((d) => d.filter((x) => x.key !== item.key))} className="rounded p-0.5 text-stone-300 hover:text-red-600"><X className="h-4 w-4" /></button>
                <button type="button" aria-label={`Note for ${nameOf(item)}`} onClick={() => { setNotingKey(item.key); setNoteDraft(item.note ?? ''); }} className="rounded p-0.5 text-stone-300 hover:text-orange-600"><StickyNote className="h-3.5 w-3.5" /></button>
              </div>
            </div>
            {notingKey === item.key && (
              <div className="mt-2 flex gap-1.5">
                <input autoFocus aria-label="Note" value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveNote()} placeholder="e.g. no ice, well done"
                  className="h-8 flex-1 rounded-lg border border-stone-200 px-2 text-xs focus:border-orange-400 focus:outline-none" />
                <button type="button" onClick={saveNote} className="rounded-lg bg-stone-900 px-3 text-xs font-medium text-white">Save</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {showCustom ? (
        <div className="mt-2 flex gap-1.5 rounded-xl bg-blue-50/60 p-2 ring-1 ring-blue-100">
          <input autoFocus aria-label="Custom charge name" value={customName} onChange={(e) => setCustomName(e.target.value)} placeholder="e.g. Corkage" className="h-9 min-w-0 flex-1 rounded-lg border border-stone-200 bg-white px-2 text-sm focus:border-blue-400 focus:outline-none" />
          <input aria-label="Custom charge price" value={customPrice ? Number(customPrice).toLocaleString('en-US') : ''} onChange={(e) => setCustomPrice(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && addCustom()} inputMode="numeric" placeholder="Price"
            className="h-9 w-24 rounded-lg border border-stone-200 bg-white px-2 text-sm tabular-nums focus:border-blue-400 focus:outline-none" />
          <button type="button" onClick={addCustom} disabled={!customName.trim() || !customPrice} className="rounded-lg bg-blue-600 px-3 text-sm font-medium text-white disabled:opacity-40">Add</button>
          <button type="button" aria-label="Close custom charge" onClick={() => setShowCustom(false)} className="px-1 text-stone-400"><X className="h-4 w-4" /></button>
        </div>
      ) : (
        <button type="button" onClick={() => setShowCustom(true)} className="mt-1 flex items-center gap-1.5 py-1.5 text-xs font-medium text-blue-700 hover:underline"><Tag className="h-3.5 w-3.5" /> Add a custom charge (corkage, service…)</button>
      )}
    </div>
  );

  const actions = (
    <div className="space-y-2.5">
      <div className={cx(cartOpen ? 'flex' : 'hidden', 'items-baseline justify-between lg:flex')}>
        <span className="text-sm text-stone-500">{count} item{count === 1 ? '' : 's'}{paid > 0 && <span className="text-green-700"> · {money(paid)} paid</span>}</span>
        <span className="text-2xl font-bold tabular-nums tracking-tight text-stone-900"><span className="text-sm font-medium text-stone-400">UGX</span> {money(total)}</span>
      </div>
      {hint && <p className={cx('text-center text-xs', conflict ? 'text-amber-700' : 'text-stone-500')} data-testid="pos-hint">{hint}</p>}
      <div className="grid grid-cols-2 gap-2">
        {([['cash', 'Cash', <Banknote key="b" className="h-4 w-4" />], ['momo', 'Mobile Money', <Smartphone key="s" className="h-4 w-4" />]] as const).map(([m, l, icon]) => (
          <button key={m} type="button" disabled={quickPayBlocked} onClick={() => void (m === 'cash' ? quickCash() : openPay('momo'))}
            className="flex h-12 flex-col items-center justify-center rounded-xl bg-emerald-600 font-semibold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.98] disabled:bg-stone-100 disabled:text-stone-400 disabled:shadow-none lg:h-14">
            <span className="flex items-center gap-1.5">{icon} {l}</span>
            <span className="text-[11px] font-normal tabular-nums opacity-80">exact {money(total)}</span>
          </button>
        ))}
      </div>
      {!walkInCounter && (
        <button type="button" disabled={blocked || !draft.length} onClick={() => void saveToTable()}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 font-semibold text-white shadow-sm transition hover:bg-orange-700 active:scale-[0.99] disabled:bg-stone-100 disabled:text-stone-400 disabled:shadow-none lg:h-12">
          <Clock className="h-4 w-4" /> {tableLocked ? 'Save to table' : 'Save to table (pay later)'}
        </button>
      )}
      <button type="button" disabled={quickPayBlocked} onClick={() => void openPay('cash')}
        className={cx(cartOpen ? 'block' : 'hidden', 'h-9 w-full rounded-lg text-sm font-medium text-emerald-700 hover:bg-emerald-50 disabled:text-stone-300 disabled:hover:bg-transparent lg:block')}>
        Change, mixed payment, discount or credit
      </button>
      {walkInCounter && <p className="text-center text-[11px] text-stone-400">Walk-ins pay now. To keep it open (pay later), type the customer's name.</p>}
      <div className={cx(cartOpen ? 'flex' : 'hidden', 'items-center justify-between border-t border-stone-100 pt-2 text-sm lg:flex')}>
        <button type="button" disabled={(!draft.length && !live.length) || (!tableLocked && blocked)} onClick={() => void printBill()} className="flex items-center gap-1.5 text-stone-500 hover:text-stone-900 disabled:opacity-40"><Printer className="h-4 w-4" /> Print bill</button>
        <button type="button" onClick={async () => setHistory(await recentReceipts())} className="flex items-center gap-1.5 text-stone-500 hover:text-stone-900"><ReceiptIcon className="h-4 w-4" /> Receipts</button>
        <button type="button" onClick={reset} className="text-stone-500 hover:text-red-600">{tableLocked ? 'Stop editing' : 'Clear order'}</button>
      </div>
    </div>
  );

  const dLine = dialog?.kind === 'line' ? order?.lines.find((l) => l.id === dialog.lineId) : undefined;

  return (<>
    <div className="flex min-h-full flex-col animate-rise lg:h-[calc(100dvh-92px)] lg:min-h-0 lg:flex-row lg:gap-3" data-testid="pos-layout">
      {/* Left: one page that scrolls as a whole on desktop. */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[22px] bg-[#f6f2ed]/80 lg:min-h-0 lg:overflow-y-auto lg:border lg:border-white/70 lg:shadow-[inset_0_1px_0_rgba(255,255,255,0.8),0_0_0_1px_rgba(22,20,31,0.06),0_10px_30px_-14px_rgba(22,20,31,0.18)] lg:backdrop-blur-xl">
        <div className={cx(band, 'space-y-3 px-4 py-4 sm:px-5')}>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-medium text-white/50">{snap.branch.name} · business day {new Date(snap.day!.day + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</p>
            <SyncPill />
          </div>
          {t.notes[0] && <p className="rounded-lg bg-amber-400/15 px-3 py-2 text-xs text-amber-100">{t.notes[0]}</p>}
          {tableDetails}
        </div>

        {conflict && (
          <div className="flex flex-wrap items-center gap-3 border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-sm text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Table {conflict.table_label} is already open, {conflict.waiter}, UGX {money(conflict.total)}.</span>
            <button type="button" onClick={() => setEditing(conflict.id)} className="rounded-lg bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-700">Add to that table instead</button>
          </div>
        )}

        {!tableLocked && otherOpen.length > 0 && (
          <div className="border-b border-stone-200 bg-white px-4 py-3 sm:px-5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-stone-500">Open tables · tap to add a round</p>
              <Link to="/app/waiting" className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-orange-700 ring-1 ring-orange-200 hover:bg-orange-50"><ArrowRightLeft className="h-3.5 w-3.5" />Move, merge or split</Link>
            </div>
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-5 sm:px-5">
              {otherOpen.map((o) => (
                <button key={o.id} type="button" onClick={() => setEditing(o.id)} title={`Add to ${o.table_label ?? o.receipt_no}`}
                  className="flex shrink-0 items-center gap-2.5 rounded-xl bg-stone-50 py-2 pl-2.5 pr-3.5 text-left ring-1 ring-stone-200 transition hover:bg-orange-50 hover:ring-orange-300">
                  <Coaster colour={snap.tables.find((x) => x.id === o.table_id)?.colour} className="h-7 w-7" />
                  <span><span className="block text-base font-bold leading-tight tabular-nums text-stone-900">{o.table_label ?? o.receipt_no}</span>
                    <span className="block text-[11px] leading-tight text-stone-500">{o.waiter} · {money(o.total - (o.paid ?? 0))}</span></span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Search + categories stay in reach while scrolling the products. */}
        <div className="sticky top-0 z-20 space-y-2.5 border-b border-black/[0.06] bg-[#f6f2ed]/85 px-4 pb-2.5 pt-3 backdrop-blur-xl sm:px-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-stone-400" />
            <input ref={searchRef} id="q" aria-label="Search products" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={onSearchKey} autoComplete="off"
              placeholder='Search. Type "3 nile" and press Enter to add three'
              className="h-12 w-full rounded-xl bg-white pl-11 pr-24 text-base shadow-sm ring-1 ring-stone-200 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-orange-400" />
            {search && (
              <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
                {shown.length > 0 && <kbd className="hidden items-center gap-1 rounded-md bg-stone-100 px-1.5 py-0.5 text-[11px] font-medium text-stone-500 sm:flex"><CornerDownLeft className="h-3 w-3" /> Enter</kbd>}
                <button type="button" aria-label="Clear search" onClick={() => { setSearch(''); searchRef.current?.focus(); }} className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"><X className="h-4 w-4" /></button>
              </div>
            )}
          </div>
          {!searching ? (
            <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 sm:-mx-5 sm:px-5" role="tablist" aria-label="Categories">
              {cats.map((c) => {
                const on = category === c.id;
                const n = c.id === 'popular' ? undefined : counts.get(c.id);
                return (
                  <button key={c.id} type="button" role="tab" aria-selected={on} onClick={() => setCategory(c.id)}
                    className={cx('flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition', on ? 'bg-stone-900 text-white' : 'bg-white text-stone-700 ring-1 ring-stone-200 hover:ring-stone-300')}>
                    {c.id !== 'popular' && <span className={cx('h-2 w-2 rounded-full', barFor(c.name, catIndex.get(c.id) ?? 0))} />}
                    {c.name}
                    {n !== undefined && <span className={cx('text-xs tabular-nums', on ? 'text-white/60' : 'text-stone-400')}>{n}</span>}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="h-9 pt-2 text-xs text-stone-500">
              {shown.length ? <>Enter adds <strong className="text-stone-800">{searchQty} × {shown[activeIndex]?.name}</strong> · use ↑ ↓ to choose another</> : 'Nothing matches that. Try fewer letters'}
            </p>
          )}
        </div>

        <div className="px-4 pb-6 pt-3 sm:px-5">
          {snap.products.length === 0 && <p className="py-10 text-center text-sm text-stone-500">No items yet. {can(me, 'menu.edit') ? <Link to="/app/menu" className="font-semibold text-orange-700">Add your menu in Inventory</Link> : 'Ask a manager to add the menu.'}</p>}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2.5">
            {shown.map((p, idx) => {
              const n = inDraft(p.id);
              const isOut = out(p);
              const low = !isOut && p.track_stock && p.stock <= 5;
              const highlighted = searching && idx === activeIndex;
              return (
                <div key={p.id} className="relative">
                  <button type="button" onClick={() => { add(p); if (searching) { setSearch(''); searchRef.current?.focus(); } }}
                    className={cx('group relative flex h-24 w-full flex-col justify-between overflow-hidden rounded-2xl p-3 pt-3.5 text-left transition active:scale-[0.97]',
                      n ? 'bg-orange-50 shadow-sm ring-2 ring-orange-500'
                        : highlighted ? 'bg-white shadow-sm ring-2 ring-orange-300'
                        : 'bg-white shadow-sm ring-1 ring-stone-200/80 hover:-translate-y-0.5 hover:shadow-md hover:ring-stone-300')}>
                    <span aria-hidden className={cx('absolute inset-x-0 top-0 h-1', barFor(catName(p.category_id), catIndex.get(p.category_id) ?? 0))} />
                    <span className="line-clamp-2 pr-6 text-[15px] font-medium leading-snug text-stone-900">{p.name}</span>
                    <span className="flex items-end justify-between gap-2">
                      <span className="text-lg font-bold tabular-nums tracking-tight text-stone-900">{money(p.price)}</span>
                      {isOut ? <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 ring-1 ring-rose-200">Out of stock</span>
                        : low ? <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 ring-1 ring-rose-200">{p.stock} left</span>
                        : p.track_stock ? <span className="text-[11px] tabular-nums text-stone-400">{p.stock} left</span> : null}
                    </span>
                  </button>
                  {n > 0 && (
                    <div className="absolute -right-1.5 -top-1.5 flex items-center rounded-full bg-orange-600 text-white shadow-md ring-2 ring-white">
                      <button type="button" aria-label={`One less ${p.name}`} onClick={() => removeOneOf(p.id)} className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-orange-700"><Minus className="h-3.5 w-3.5" /></button>
                      <span className="pr-2.5 text-sm font-bold tabular-nums">{n}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {!searching && category === 'popular' && shown.length === 0 && <p className="py-10 text-center text-sm text-stone-500">Best sellers show here once there are sales. Pick a category above.</p>}
        </div>
      </div>

      {/* The order. Phone: sticks to the bottom and opens up. Desktop: its own column. */}
      <aside aria-label="Current order" data-testid="pos-ticket"
        className="sticky bottom-0 z-30 flex shrink-0 flex-col border-t border-stone-200 bg-white/95 shadow-[0_-8px_24px_rgba(0,0,0,0.08)] backdrop-blur-xl lg:static lg:w-[23.5rem] lg:overflow-hidden lg:rounded-[22px] lg:border lg:border-white/80 lg:shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_0_0_1px_rgba(22,20,31,0.06),0_24px_60px_-22px_rgba(22,20,31,0.3)]">
        <button type="button" onClick={() => setCartOpen((v) => !v)} aria-expanded={cartOpen} className="flex items-center justify-between gap-3 px-4 py-3 lg:pointer-events-none lg:py-4">
          {ticketHeader}
          <span className="flex items-center gap-2 lg:hidden">
            <span className="text-right"><span className="block text-lg font-bold leading-tight tabular-nums text-stone-900">{money(total)}</span><span className="block text-[11px] text-stone-500">{count} item{count === 1 ? '' : 's'}</span></span>
            <span className="text-stone-400">{cartOpen ? <ChevronDown className="h-5 w-5" /> : <ChevronUp className="h-5 w-5" />}</span>
          </span>
        </button>
        <div className={cx(cartOpen ? 'max-h-[40vh]' : 'max-h-0', 'overflow-y-auto border-t border-stone-100 px-4 transition-[max-height] lg:block lg:max-h-none lg:min-h-0 lg:flex-1')}>{cartLines}</div>
        <div className="border-t border-stone-200 bg-stone-50/60 px-4 py-3 lg:p-4">{actions}</div>
      </aside>
    </div>

    {paying && (() => { const o = snap.orders.find((x) => x.id === paying.id); return o ? <PaymentDialog order={o} userId={me.user.id} start={paying.start} onClose={(r) => { setPaying(null); if (r) { reset(); setShowReceipt(r); nav('/app/pos', { replace: true }); } }} /> : null; })()}
    {dialog?.kind === 'line' && dLine && order && <LineDialog line={dLine} order={order} onClose={() => setDialog(null)} />}
    {dialog?.kind === 'move' && order && <MoveDialog order={order} onClose={() => setDialog(null)} />}
    {dialog?.kind === 'merge' && <MergeDialog start={order} onClose={() => setDialog(null)} />}
    {dialog?.kind === 'deposit' && order && <LinkDepositDialog order={order} onClose={() => setDialog(null)} />}
    {dialog?.kind === 'split' && order && <SplitDialog orderId={order.id} onClose={() => setDialog(null)} onFullyPaid={() => { setDialog(null); reset(); }} />}
    {(dialog?.kind === 'cancel' || dialog?.kind === 'walkout') && order && <CloseBillDialog order={order} kind={dialog.kind} onClose={() => setDialog(null)} onDone={reset} />}
    {printing && <PrintPortal r={printing} onDone={() => setPrinting(null)} />}
    {showReceipt && (
      <Modal title="Payment received" sub={showReceipt.change > 0 ? <span className="text-base font-semibold text-green-700">Give change: {ugx(showReceipt.change)}</span> : `${showReceipt.receiptNo} · ${ugx(showReceipt.total)}`} icon={<CheckCircle2 className="text-green-600" />} onClose={() => setShowReceipt(null)} width={420}>
        {(close) => (<>
          <div className="flex justify-center"><div className="rounded shadow-[0_10px_30px_-12px_rgba(22,20,31,0.3)]"><ReceiptPaper r={showReceipt} /></div></div>
          <Footer><Btn onClick={close}>Done</Btn><Btn variant="primary" onClick={() => setPrinting(showReceipt)}><Printer />Print receipt</Btn></Footer>
        </>)}
      </Modal>
    )}
    {history && (
      <Modal title="Receipts on this till" sub="The last receipts printed here. Reprint one if a customer asks." onClose={() => setHistory(null)} width={520}>
        {(close) => (<>
          {!history.length && <p className="text-sm text-stone-500">No receipts yet.</p>}
          <ul className="divide-y divide-stone-100">
            {history.map((r) => (
              <li key={r.receiptNo} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-stone-900">{r.receiptNo} · {r.table ?? 'No table'}</p>
                  <p className="text-xs text-stone-500">{new Date(r.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · {ugx(r.total)}</p></div>
                <Btn size="sm" onClick={() => setPrinting(r)}><Printer />Reprint</Btn>
              </li>
            ))}
          </ul>
          <Footer><Btn onClick={close}>Close</Btn></Footer>
        </>)}
      </Modal>
    )}
  </>);
}
