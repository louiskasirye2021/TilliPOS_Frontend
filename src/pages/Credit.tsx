import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { FileSpreadsheet, FileText, History, MessageCircle, Search, Wallet } from 'lucide-react';
import { formatMoney } from '../shared';
import { api } from '../lib/api';
import { useMe } from '../lib/me';
import { nice, time } from '../lib/dates';
import { downloadPdf, downloadXlsx } from '../lib/exporters';
import { PageHero } from '../components/AppShell';
import { Modal, Stat, Tabs, useToast } from '../components/ui';
import { Btn, DueBox, Field, Footer, Input, MoneyInput, Notice, Seg } from '../components/form';

interface CreditRow { id: string; receipt_no: string; table_label: string | null; customer_name: string | null; customer_phone: string | null; day: string; onCredit: number; repaid: number; owed: number; last_repaid_at: string | null }
interface CreditData { summary: { owed: number; customers: number; repaidToday: number; oldest: { name: string | null; day: string } | null }; credit: CreditRow[] }
const ugx = (n: number) => n.toLocaleString('en-US');
const METHOD: Record<string, string> = { cash: 'Cash', mtn: 'MTN MoMo', airtel: 'Airtel Money', card: 'Card', bank: 'Bank' };
const daysSince = (d: string) => Math.max(0, Math.round((Date.now() - new Date(d + 'T12:00:00').getTime()) / 86_400_000));
/** WhatsApp link with a polite reminder, for a Ugandan number like 0772… or +256772… */
const waLink = (row: CreditRow, business: string) => {
  const digits = (row.customer_phone ?? '').replace(/\D/g, '');
  const intl = digits.startsWith('256') ? digits : digits.startsWith('0') ? '256' + digits.slice(1) : digits.length === 9 ? '256' + digits : digits;
  const text = `Hello ${row.customer_name ?? ''}, this is ${business}. A friendly reminder that UGX ${ugx(row.owed)} is still due on your bill of ${nice(row.day)} (${row.receipt_no}). You can pay at the counter or by Mobile Money. Thank you!`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
};

export function Credit() {
  const { me } = useMe();
  const [tab, setTab] = useState<'owed' | 'paid' | 'all'>('owed');
  const [q, setQ] = useState('');
  const [data, setData] = useState<CreditData | null>(null);
  const [paying, setPaying] = useState<CreditRow | null>(null);
  const [history, setHistory] = useState<CreditRow | null>(null);
  const toast = useToast();
  const load = useCallback(() => api<CreditData>(`/credit?status=${tab}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`).then(setData).catch(() => {}), [tab, q]);
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);
  const th = { padding: '10px', fontWeight: 600, fontSize: 12, textTransform: 'uppercase' as const, letterSpacing: '.05em', color: '#6b6878', whiteSpace: 'nowrap' as const };
  const rows = data?.credit ?? [];
  const HEAD = ['Customer', 'Phone', 'Receipt', 'Table', 'Bill date', 'Days', 'Bill (UGX)', 'Paid back', 'Still owed'];
  const asRows = () => rows.map((c) => [c.customer_name, c.customer_phone, c.receipt_no, c.table_label, c.day, daysSince(c.day), c.onCredit, c.repaid, c.owed]);

  return (<>
    <PageHero title="Credit Sales" sub="Bills left to pay later, and what's been paid back">
      <Btn className="border-white/20 bg-white/10 text-white hover:bg-white/20" disabled={!rows.length} onClick={() => void downloadPdf(`Credit_${new Date().toISOString().slice(0, 10)}.pdf`, {
        business: me?.business.name ?? 'Tilli', title: 'Credit sales', subtitle: tab === 'owed' ? 'Still owed' : tab === 'paid' ? 'Paid back' : 'All',
        figures: [['Still owed', `UGX ${ugx(data?.summary.owed ?? 0)}`], ['Customers', String(data?.summary.customers ?? 0)], ['Paid back today', `UGX ${ugx(data?.summary.repaidToday ?? 0)}`]],
        sections: [{ head: HEAD, rows: asRows(), numeric: [5, 6, 7, 8] }],
      })}><FileText />PDF</Btn>
      <Btn variant="primary" disabled={!rows.length} onClick={() => void downloadXlsx(`Credit_${new Date().toISOString().slice(0, 10)}.xlsx`, [{ name: 'Credit', head: HEAD, rows: asRows() }])}><FileSpreadsheet />Excel</Btn>
    </PageHero>
    <div className="grid gap-3 sm:grid-cols-3">
      <Stat i={0} label="Still owed to the business" value={data?.summary.owed ?? 0} sub={`${data?.summary.customers ?? 0} ${data?.summary.customers === 1 ? 'customer' : 'customers'}`} />
      <Stat i={1} label="Paid back today" value={data?.summary.repaidToday ?? 0} />
      <section className="glass rise" style={{ borderRadius: 20, padding: 18, ['--i' as string]: 2 }}>
        <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: '#6b6878' }}>Oldest bill</p>
        <p style={{ margin: '6px 0 0', fontSize: 24, fontWeight: 700 }}>{data?.summary.oldest ? `${daysSince(data.summary.oldest.day)} days` : '—'}</p>
        {data?.summary.oldest && <p style={{ margin: '4px 0 0', fontSize: 13, color: '#6b6878' }}>{data.summary.oldest.name} · {nice(data.summary.oldest.day)}</p>}
      </section>
    </div>
    <div className="flex flex-wrap items-center gap-2.5">
      <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
        <Input aria-label="Search" className="h-11 pl-9" placeholder="Customer, phone or table" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Tabs label="Show" value={tab} onChange={setTab} items={[{ value: 'owed', label: 'Still owed' }, { value: 'paid', label: 'Paid back' }, { value: 'all', label: 'All' }]} />
    </div>
    <section className="glass" style={{ borderRadius: 20, padding: '8px 12px', overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 860 }}>
        <thead><tr style={{ textAlign: 'left' }}>{['Customer', 'Phone', 'Bill date', 'Bill (UGX)', 'Paid back', 'Still owed', ''].map((h) => <th key={h} style={{ ...th, textAlign: ['Bill (UGX)', 'Paid back', 'Still owed'].includes(h) ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
        <tbody className="stagger">
          {data === null && <tr><td colSpan={7}><div className="skeleton" style={{ height: 100, margin: 8 }} /></td></tr>}
          {rows.map((c, i) => (
            <tr key={c.id} style={{ borderTop: '1px solid rgba(22,20,31,.06)', ['--i' as string]: Math.min(i, 12) }}>
              <td style={{ padding: '12px 10px', fontWeight: 700 }}>{c.customer_name}<div style={{ fontSize: 12, fontWeight: 400, color: '#8a8799' }}>{c.receipt_no}{c.table_label ? ` · ${c.table_label}` : ''}</div></td>
              <td className="num" style={{ padding: 10, color: '#55526a' }}>{c.customer_phone ?? '—'}</td>
              <td style={{ padding: 10 }}>{nice(c.day)}<div className={`text-xs ${daysSince(c.day) > 14 && c.owed > 0 ? 'font-semibold text-red-600' : 'text-stone-400'}`}>{daysSince(c.day)} days ago</div></td>
              <td className="num" style={{ padding: 10, textAlign: 'right' }}>{ugx(c.onCredit)}</td>
              <td className="num" style={{ padding: 10, textAlign: 'right' }}>{ugx(c.repaid)}</td>
              <td className="num" style={{ padding: 10, textAlign: 'right', fontWeight: 800 }}>{c.owed > 0 ? ugx(c.owed) : <span style={{ color: '#15803d' }}>Paid</span>}</td>
              <td style={{ padding: 10 }}>
                <div className="flex justify-end gap-1.5">
                  <Btn size="sm" onClick={() => setHistory(c)}><History />See repayments</Btn>
                  {c.owed > 0 && c.customer_phone && <a href={waLink(c, me?.business.name ?? '')} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-green-300 bg-white px-3 text-xs font-medium text-green-700 hover:bg-green-50"><MessageCircle className="h-4 w-4" />Remind</a>}
                  {c.owed > 0 && <Btn size="sm" variant="pay" onClick={() => setPaying(c)}><Wallet />Take payment</Btn>}
                </div>
              </td>
            </tr>
          ))}
          {data?.credit.length === 0 && <tr><td colSpan={7} style={{ padding: 18, color: '#6b6878' }}>{tab === 'owed' ? 'Nobody owes the business anything.' : 'Nothing here.'}</td></tr>}
        </tbody>
      </table>
    </section>
    {paying && <Repay row={paying} onClose={() => setPaying(null)} onDone={(left) => { toast(left ? `Saved. ${formatMoney(left)} still owed.` : `${paying.customer_name} has paid it all back`); setPaying(null); void load(); }} />}
    {history && <HistorySheet row={history} onClose={() => setHistory(null)} onPay={() => { setPaying(history); setHistory(null); }} />}
  </>);
}

function HistorySheet({ row, onClose, onPay }: { row: CreditRow; onClose: () => void; onPay: () => void }) {
  const [d, setD] = useState<{ payments: { id: string; method: string; amount: number; reference: string | null; taken_at: string; by: string | null }[]; lines: { name: string; quantity: number; unitPrice: number }[] } | null>(null);
  useEffect(() => { api<NonNullable<typeof d>>(`/credit/${row.id}/payments`).then(setD).catch(() => {}); }, [row.id]);
  return (
    <Modal title={`${row.customer_name}'s bill`} sub={`${row.receipt_no}${row.table_label ? ` · ${row.table_label}` : ''} · ${nice(row.day)}`} icon={<History />} onClose={onClose} width={560}>
      {(close) => (<div className="space-y-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          {[['Bill', row.onCredit, 'border-gray-200 bg-gray-50 text-stone-900'], ['Paid back', row.repaid, 'border-green-200 bg-green-50 text-green-700'], ['Still owed', row.owed, 'border-orange-200 bg-orange-50 text-orange-600']].map(([l, v, c]) => (
            <div key={l as string} className={`rounded-xl border p-2.5 ${c}`}><p className="text-[11px] uppercase tracking-wide text-gray-500">{l}</p><p className="text-lg font-bold tabular-nums">{ugx(v as number)}</p></div>
          ))}
        </div>
        <Field label="What they took">
          {!d ? <div className="skeleton h-16" /> : (
            <ul className="divide-y divide-stone-100 rounded-lg border border-gray-200 px-3 text-sm">
              {d.lines.map((l, i) => <li key={i} className="flex justify-between py-2"><span>{l.quantity} × {l.name}</span><span className="tabular-nums">{ugx(l.unitPrice * l.quantity)}</span></li>)}
            </ul>
          )}
        </Field>
        <Field label="Repayments">
          {d && !d.payments.length && <p className="text-sm text-stone-500">Nothing paid back yet.</p>}
          {d && d.payments.length > 0 && (
            <ul className="divide-y divide-stone-100 rounded-lg border border-gray-200 px-3 text-sm">
              {d.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                  <span><span className="font-medium">{nice(p.taken_at.slice(0, 10))} {time(p.taken_at)}</span><span className="block text-xs text-stone-500">{METHOD[p.method] ?? p.method}{p.reference ? ` · ${p.reference}` : ''}{p.by ? ` · taken by ${p.by}` : ''}</span></span>
                  <span className="font-semibold tabular-nums text-green-700">{ugx(p.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Field>
        <Footer><Btn onClick={close}>Close</Btn>{row.owed > 0 && <Btn variant="pay" onClick={onPay}><Wallet />Take payment</Btn>}</Footer>
      </div>)}
    </Modal>
  );
}

function Repay({ row, onClose, onDone }: { row: CreditRow; onClose: () => void; onDone: (left: number) => void }) {
  const [method, setMethod] = useState('cash');
  const [amount, setAmount] = useState(String(row.owed));
  const [ref, setRef] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const n = Number(amount || 0);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { const r = await api<{ owed: number }>(`/credit/${row.id}/repay`, { body: { method, amount: n, reference: ref || undefined } }); onDone(r.owed); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const blocker = n <= 0 ? 'Enter the amount' : n > row.owed ? `More than the ${formatMoney(row.owed)} owed` : method !== 'cash' && !ref.trim() ? 'Type the transaction ID' : '';
  return (
    <Modal title="Take payment" tone="orange" sub={`${row.customer_name} · ${row.receipt_no}`} onClose={onClose}>
      {(close) => (<form onSubmit={submit} className="space-y-4">
        <DueBox label="Still owed" amount={formatMoney(row.owed)} sub={`bill ${ugx(row.onCredit)}${row.repaid ? ` · ${ugx(row.repaid)} paid back` : ''}`} />
        <Field label="How they paid"><Seg label="How they paid" value={method} onChange={setMethod} items={Object.entries(METHOD)} /></Field>
        <Field label="Amount paid now (UGX)" htmlFor="rp-a">
          <MoneyInput id="rp-a" className="h-12 text-lg" value={amount} onChange={setAmount} />
          <div className="flex gap-2">
            <Btn size="sm" onClick={() => setAmount(String(row.owed))}>All of it</Btn>
            <Btn size="sm" onClick={() => setAmount(String(Math.round(row.owed / 2 / 500) * 500))}>About half</Btn>
          </div>
        </Field>
        {method !== 'cash' && <Field label="Transaction ID" htmlFor="rp-r"><Input id="rp-r" className="font-mono uppercase" value={ref} onChange={(e) => setRef(e.target.value.toUpperCase())} /></Field>}
        {n > 0 && n <= row.owed && <p className="text-sm text-stone-600">{n === row.owed ? 'This clears the bill.' : <>Still owed after this: <strong className="tabular-nums">{formatMoney(row.owed - n)}</strong></>} It counts in today's End of Day{method === 'cash' ? ', in the cash drawer' : ''}.</p>}
        {err && <Notice tone="red">{err}</Notice>}
        <Footer hint={blocker}>
          <Btn onClick={close}>Cancel</Btn>
          <Btn type="submit" variant="pay" disabled={busy || !!blocker}>{busy ? 'Saving…' : `Take ${formatMoney(n)}`}</Btn>
        </Footer>
      </form>)}
    </Modal>
  );
}
