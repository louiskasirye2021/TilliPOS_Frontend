import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { billTotals, formatMoney } from '../shared';
import { kv } from '../lib/idb';
import type { Order, Snapshot } from '../lib/till';

/** Everything printed on a receipt (or on a bill before paying). Made on the till, so it works offline. */
export interface ReceiptData {
  kind: 'receipt' | 'bill';
  business: string; tin?: string | null; header?: string; footer?: string; address?: string | null; phone?: string | null;
  receiptNo: string; table: string | null; waiter: string | null; cashier?: string | null; at: string;
  lines: { name: string; quantity: number; unitPrice: number }[];
  subtotal: number; discount: number; discountPercent: number; total: number; vat: number; vatRegistered: boolean;
  payments: { method: string; amount: number; tendered: number; reference?: string | null }[];
  change: number; paperWidth: '58' | '80';
}

const METHOD: Record<string, string> = { cash: 'Cash', mtn: 'MTN MoMo', airtel: 'Airtel Money', card: 'Card', bank: 'Bank', credit: 'Credit', deposit: 'Deposit' };
const n = (x: number) => x.toLocaleString('en-US');

export function receiptFrom(snap: Snapshot, o: Order, opts: { kind: 'receipt' | 'bill'; discountPercent?: number; payments?: ReceiptData['payments']; change?: number; cashier?: string | null; at?: string }): ReceiptData {
  const live = o.lines.filter((l) => !l.voided);
  // Same lines merged, as people read them on paper.
  const merged: ReceiptData['lines'] = [];
  for (const l of live) {
    const m = merged.find((x) => x.name === l.name && x.unitPrice === l.unit_price);
    if (m) m.quantity += l.quantity; else merged.push({ name: l.name, quantity: l.quantity, unitPrice: l.unit_price });
  }
  const pct = opts.discountPercent ?? o.discount_percent ?? 0;
  const t = billTotals(live.map((l) => ({ unitPrice: l.unit_price, quantity: l.quantity, discount: l.discount ?? 0, vatExempt: snap.products.find((p) => p.id === l.product_id)?.vat_exempt })),
    { discountPercent: pct, discountAmount: pct ? 0 : o.discount_amount ?? 0, vatRegistered: snap.business.vat_registered, vatRate: snap.business.vat_rate });
  const r = snap.settings?.receipt;
  return {
    kind: opts.kind, business: snap.business.name, tin: snap.business.tin, header: r?.header, footer: r?.footer ?? 'Thank you. Come again!',
    address: snap.branch.address, phone: snap.branch.phone, receiptNo: o.receipt_no, table: o.table_label,
    waiter: r?.showWaiter === false ? null : o.waiter, cashier: opts.cashier ?? null, at: opts.at ?? new Date().toISOString(),
    lines: merged, subtotal: t.subtotal, discount: t.discount, discountPercent: pct, total: t.total, vat: t.vat, vatRegistered: snap.business.vat_registered,
    payments: opts.payments ?? [], change: opts.change ?? 0, paperWidth: r?.paperWidth === '58' ? '58' : '80',
  };
}

/** Keep the last receipts on the till, so they can be reprinted offline. */
export async function saveReceipt(r: ReceiptData) {
  const list = (await kv.get<ReceiptData[]>('receipts')) ?? [];
  await kv.set('receipts', [r, ...list.filter((x) => x.receiptNo !== r.receiptNo)].slice(0, 100));
}
export const recentReceipts = async () => (await kv.get<ReceiptData[]>('receipts')) ?? [];

export function ReceiptPaper({ r }: { r: ReceiptData }) {
  const row = (a: string, b: string, bold = false) => <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontWeight: bold ? 700 : 400 }}><span>{a}</span><span>{b}</span></div>;
  const rule = <div style={{ borderTop: '1px dashed #888', margin: '6px 0' }} />;
  const when = new Date(r.at);
  return (
    <div className="receipt-paper" style={{ width: r.paperWidth === '58' ? '48mm' : '72mm', padding: '4mm 2mm', background: '#fff', color: '#000', fontFamily: 'ui-monospace, Menlo, Consolas, monospace', fontSize: r.paperWidth === '58' ? 10.5 : 12, lineHeight: 1.45 }}>
      <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '1.25em' }}>{r.business}</div>
      {r.header && r.header.trim() !== r.business.trim() && <div style={{ textAlign: 'center', whiteSpace: 'pre-wrap' }}>{r.header}</div>}
      {(!r.header || r.header.trim() === r.business.trim()) && r.address && <div style={{ textAlign: 'center' }}>{r.address}</div>}
      {(!r.header || r.header.trim() === r.business.trim()) && r.phone && <div style={{ textAlign: 'center' }}>Tel {r.phone}</div>}
      {r.tin && <div style={{ textAlign: 'center' }}>TIN {r.tin}</div>}
      {rule}
      <div style={{ textAlign: 'center', fontWeight: 700 }}>{r.kind === 'bill' ? 'BILL (NOT PAID)' : 'RECEIPT'}</div>
      {row(r.receiptNo, when.toLocaleDateString('en-GB') + ' ' + when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))}
      {r.table && <div>Table: {r.table}</div>}
      {r.waiter && <div>Served by: {r.waiter}</div>}
      {rule}
      {r.lines.map((l, i) => (
        <div key={i}>
          <div>{l.name}</div>
          {row(`  ${l.quantity} × ${n(l.unitPrice)}`, n(l.quantity * l.unitPrice))}
        </div>
      ))}
      {rule}
      {r.discount > 0 && <>{row('Subtotal', n(r.subtotal))}{row(r.discountPercent ? `Discount ${r.discountPercent}%` : 'Discount', '-' + n(r.discount))}</>}
      {row('TOTAL', formatMoney(r.total), true)}
      {r.vatRegistered && row('incl. VAT 18%', n(r.vat))}
      {r.kind === 'receipt' && <>
        {rule}
        {r.payments.map((p, i) => <div key={i}>{row(METHOD[p.method] ?? p.method, n(p.method === 'cash' ? p.tendered : p.amount))}{p.reference && <div>  Ref {p.reference}</div>}</div>)}
        {r.change > 0 && row('Change', n(r.change))}
        {r.cashier && <div>Cashier: {r.cashier}</div>}
      </>}
      {rule}
      <div style={{ textAlign: 'center', whiteSpace: 'pre-wrap' }}>{r.footer}</div>
      <div style={{ textAlign: 'center', marginTop: 4, fontSize: '0.85em' }}>Powered by Tilli</div>
    </div>
  );
}

/** Prints one receipt on the till's printer (58 or 80 mm), via the browser's print dialog. */
export function PrintPortal({ r, onDone }: { r: ReceiptData; onDone: () => void }) {
  const [el] = useState(() => { const d = document.createElement('div'); d.id = 'print-root'; return d; });
  useEffect(() => {
    document.body.appendChild(el);
    const style = document.createElement('style');
    style.textContent = `@media print { @page { size: ${r.paperWidth}mm auto; margin: 0; } body > *:not(#print-root) { display: none !important; } #print-root { display: block !important; } }
      @media screen { #print-root { position: fixed; left: -10000px; top: 0; } }`;
    document.head.appendChild(style);
    const after = () => onDone();
    window.addEventListener('afterprint', after);
    const t = setTimeout(() => window.print(), 50);
    return () => { clearTimeout(t); window.removeEventListener('afterprint', after); style.remove(); el.remove(); };
  }, [el, r, onDone]);
  return createPortal(<ReceiptPaper r={r} />, el);
}

/** A receipt for reprinting a sale from the server (Sales page). */
export interface ServerOrder {
  receipt_no: string; table_label: string | null; waiter: string; closed_at: string | null; opened_at: string; total: number; discount: number; subtotal: number; vat: number;
  discount_percent: string | number; lines: { name: string; unit_price: number; quantity: number; voided_at: string | null }[];
  payments: { method: string; tendered: number; amount: number; reference: string | null }[];
}
export function receiptFromServer(o: ServerOrder, biz: { name: string; tin?: string | null; vat_registered: boolean; address?: string | null; phone?: string | null }, r?: { header?: string; footer?: string; showWaiter?: boolean; paperWidth?: string }): ReceiptData {
  const merged: ReceiptData['lines'] = [];
  for (const l of o.lines.filter((x) => !x.voided_at)) {
    const m = merged.find((x) => x.name === l.name && x.unitPrice === Number(l.unit_price));
    if (m) m.quantity += l.quantity; else merged.push({ name: l.name, quantity: l.quantity, unitPrice: Number(l.unit_price) });
  }
  const paid = o.payments.reduce((a, p) => a + Number(p.tendered), 0);
  return {
    kind: 'receipt', business: biz.name, tin: biz.tin, header: r?.header, footer: r?.footer ?? 'Thank you. Come again!', address: biz.address, phone: biz.phone,
    receiptNo: o.receipt_no, table: o.table_label, waiter: r?.showWaiter === false ? null : o.waiter, at: o.closed_at ?? o.opened_at,
    lines: merged, subtotal: Number(o.subtotal), discount: Number(o.discount), discountPercent: Number(o.discount_percent), total: Number(o.total), vat: Number(o.vat), vatRegistered: biz.vat_registered,
    payments: o.payments.map((p) => ({ method: p.method, tendered: Number(p.tendered), amount: Number(p.amount), reference: p.reference })),
    change: Math.max(0, paid - Number(o.total)), paperWidth: r?.paperWidth === '58' ? '58' : '80',
  };
}
