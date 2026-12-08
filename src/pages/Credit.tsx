import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatMoney } from '../shared';
import { api } from '../lib/api';
import { nice } from '../lib/dates';
import { PageHero } from '../components/AppShell';
import { Modal, Stat, Tabs, useToast } from '../components/ui';
import { Btn, Footer } from '../components/form';

interface CreditRow { id: string; receipt_no: string; table_label: string | null; customer_name: string | null; customer_phone: string | null; day: string; onCredit: number; repaid: number; owed: number; last_repaid_at: string | null }
interface CreditData { summary: { owed: number; customers: number; repaidToday: number; oldest: { name: string | null; day: string } | null }; credit: CreditRow[] }
const ugx = (n: number) => n.toLocaleString('en-US');
const mask = (p: string | null) => (p ? p.replace(/^(\+?\d{4})\d+(\d{3})$/, '$1•• ••• $2') : '—');
const daysSince = (d: string) => Math.max(0, Math.round((Date.now() - new Date(d + 'T12:00:00').getTime()) / 86_400_000));

export function Credit() {
  const [tab, setTab] = useState<'owed' | 'paid' | 'all'>('owed');
  const [q, setQ] = useState('');
  const [data, setData] = useState<CreditData | null>(null);
  const [paying, setPaying] = useState<CreditRow | null>(null);
  const toast = useToast();
  const load = useCallback(() => api<CreditData>(`/credit?status=${tab}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`).then(setData).catch(() => {}), [tab, q]);
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);
  const th = { padding: '10px', fontWeight: 600, fontSize: 12, textTransform: 'uppercase' as const, letterSpacing: '.05em', color: '#6b6878', whiteSpace: 'nowrap' as const };

  return (<>
    <PageHero title="Credit Sales" sub="Bills left to pay later, and what's been paid back" />
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
      <Stat i={0} label="Still owed to the business" value={data?.summary.owed ?? 0} sub={`${data?.summary.customers ?? 0} ${data?.summary.customers === 1 ? 'customer' : 'customers'}`} />
      <Stat i={1} label="Paid back today" value={data?.summary.repaidToday ?? 0} />
      <section className="glass rise" style={{ borderRadius: 20, padding: 18, ['--i' as string]: 2 }}>
        <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: '#6b6878' }}>Oldest bill</p>
        <p style={{ margin: '6px 0 0', fontSize: 24, fontWeight: 700 }}>{data?.summary.oldest ? `${daysSince(data.summary.oldest.day)} days` : '—'}</p>
        {data?.summary.oldest && <p style={{ margin: '4px 0 0', fontSize: 13, color: '#6b6878' }}>{data.summary.oldest.name} · {nice(data.summary.oldest.day)}</p>}
      </section>
    </div>
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
      <input aria-label="Customer, phone or table" className="field glass" style={{ height: 44, flex: '1 1 220px', maxWidth: 340 }} placeholder="Customer, phone or table" value={q} onChange={(e) => setQ(e.target.value)} />
      <Tabs label="Show" value={tab} onChange={setTab} items={[{ value: 'owed', label: 'Still owed' }, { value: 'paid', label: 'Paid back' }, { value: 'all', label: 'All' }]} />
    </div>
    <section className="glass" style={{ borderRadius: 20, padding: '8px 12px', overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 720 }}>
        <thead><tr style={{ textAlign: 'left' }}>{['Customer', 'Phone', 'Bill date', 'Bill (UGX)', 'Paid back', 'Still owed', ''].map((h) => <th key={h} style={{ ...th, textAlign: ['Bill (UGX)', 'Paid back', 'Still owed'].includes(h) ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
        <tbody className="stagger">
          {data === null && <tr><td colSpan={7}><div className="skeleton" style={{ height: 100, margin: 8 }} /></td></tr>}
          {data?.credit.map((c, i) => (
            <tr key={c.id} style={{ borderTop: '1px solid rgba(22,20,31,.06)', ['--i' as string]: Math.min(i, 12) }}>
              <td style={{ padding: '12px 10px', fontWeight: 700 }}>{c.customer_name}<div style={{ fontSize: 12, fontWeight: 400, color: '#8a8799' }}>{c.receipt_no}{c.table_label ? ` · ${c.table_label}` : ''}</div></td>
              <td className="num" style={{ padding: 10, color: '#55526a' }}>{mask(c.customer_phone)}</td>
              <td style={{ padding: 10 }}>{nice(c.day)}</td>
              <td className="num" style={{ padding: 10, textAlign: 'right' }}>{ugx(c.onCredit)}</td>
              <td className="num" style={{ padding: 10, textAlign: 'right' }}>{ugx(c.repaid)}</td>
              <td className="num" style={{ padding: 10, textAlign: 'right', fontWeight: 800 }}>{c.owed > 0 ? ugx(c.owed) : <span style={{ color: '#15803d' }}>Paid</span>}</td>
              <td style={{ padding: 10, textAlign: 'right' }}>{c.owed > 0 && <button className="btn-orange" style={{ height: 36, fontSize: 13 }} onClick={() => setPaying(c)}>Take payment</button>}</td>
            </tr>
          ))}
          {data?.credit.length === 0 && <tr><td colSpan={7} style={{ padding: 18, color: '#6b6878' }}>{tab === 'owed' ? 'Nobody owes the business anything.' : 'Nothing here.'}</td></tr>}
        </tbody>
      </table>
    </section>
    {paying && <Repay row={paying} onClose={() => setPaying(null)} onDone={(left) => { toast(left ? `Saved. ${formatMoney(left)} still owed.` : `${paying.customer_name} has paid it all back`); setPaying(null); void load(); }} />}
  </>);
}

function Repay({ row, onClose, onDone }: { row: CreditRow; onClose: () => void; onDone: (left: number) => void }) {
  const [method, setMethod] = useState('cash');
  const [amount, setAmount] = useState(row.owed.toLocaleString('en-US'));
  const [ref, setRef] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const n = Number(amount.replace(/\D/g, '') || 0);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { const r = await api<{ owed: number }>(`/credit/${row.id}/repay`, { body: { method, amount: n, reference: ref || undefined } }); onDone(r.owed); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const M: [string, string][] = [['cash', 'Cash'], ['mtn', 'MTN MoMo'], ['airtel', 'Airtel Money'], ['card', 'Card'], ['bank', 'Bank']];
  return (
    <Modal title={`${row.customer_name} pays back`} tone="orange" sub={`${row.receipt_no} · still owed ${formatMoney(row.owed)}`} onClose={onClose}>
      {(close) => (<form onSubmit={submit}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
          {M.map(([m, l]) => <button type="button" key={m} aria-pressed={method === m} onClick={() => setMethod(m)} className={method === m ? 'chip on' : 'chip'}>{l}</button>)}
        </div>
        <label className="lbl" htmlFor="rp-a">Amount (UGX)</label>
        <input id="rp-a" className="field num" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, '') ? Number(e.target.value.replace(/\D/g, '')).toLocaleString('en-US') : '')} />
        {method !== 'cash' && <><label className="lbl" htmlFor="rp-r">Transaction ID</label><input id="rp-r" className="field" value={ref} onChange={(e) => setRef(e.target.value)} required /></>}
        {err && <div className="err">{err}</div>}
        <p style={{ margin: '10px 0 0', fontSize: 13, color: '#6b6878' }}>It counts in today's End of Day{method === 'cash' ? ', in the cash drawer' : ''}.</p>
        <Footer hint={n <= 0 ? 'Enter the amount' : n > row.owed ? `More than the ${formatMoney(row.owed)} owed` : undefined}>
          <Btn onClick={close}>Cancel</Btn>
          <Btn type="submit" variant="pay" disabled={busy || n <= 0}>{busy ? 'Saving…' : `Take ${formatMoney(n)}`}</Btn>
        </Footer>
      </form>)}
    </Modal>
  );
}
