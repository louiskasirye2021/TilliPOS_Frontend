import { assertWhole, lineTotal, percentOff, sum, vatIncluded, type Money } from './money.js';

/**
 * One calculation of a bill's totals, used by the till (offline) and the
 * server, so the receipt on the till and the server's figures always match.
 */
export interface BillLine { unitPrice: Money; quantity: number; vatExempt?: boolean; voided?: boolean }
export interface BillTotals { subtotal: Money; discount: Money; total: Money; vat: Money }

export function billTotals(lines: readonly BillLine[], opts: { discountPercent?: number; vatRegistered?: boolean; vatRate?: number } = {}): BillTotals {
  const live = lines.filter((l) => !l.voided);
  const subtotal = sum(live.map((l) => lineTotal(l.quantity, l.unitPrice)));
  const pct = opts.discountPercent ?? 0;
  if (pct < 0 || pct > 100) throw new Error('Discount must be between 0 and 100%');
  const discount = percentOff(subtotal, pct);
  const total = subtotal - discount;
  let vat = 0;
  if (opts.vatRegistered) {
    // VAT is inside the prices; the discount is shared across lines in proportion.
    const taxable = sum(live.filter((l) => !l.vatExempt).map((l) => lineTotal(l.quantity, l.unitPrice)));
    const taxableAfterDiscount = subtotal ? Math.round((taxable * total) / subtotal) : 0;
    vat = vatIncluded(taxableAfterDiscount, opts.vatRate ?? 18);
  }
  return { subtotal: assertWhole(subtotal), discount, total, vat };
}

/**
 * Check a set of payments against a bill. Cash may be more than what's due
 * (change is given); other methods may not overpay.
 * Returns what each payment actually covers, and the change.
 */
export interface Tender { method: 'cash' | 'mtn' | 'airtel' | 'card' | 'bank' | 'credit'; amount: Money }
export function settle(total: Money, tenders: readonly Tender[]): { applied: Money[]; change: Money } {
  tenders.forEach((t, i) => { assertWhole(t.amount, `payment ${i + 1}`); if (t.amount <= 0) throw new Error('Each payment must be more than 0'); });
  const nonCash = sum(tenders.filter((t) => t.method !== 'cash').map((t) => t.amount));
  if (nonCash > total) throw new Error('Mobile money, card, bank and credit can\'t be more than the bill');
  const cash = sum(tenders.filter((t) => t.method === 'cash').map((t) => t.amount));
  if (nonCash + cash < total) throw new Error('The payments don\'t cover the bill');
  const change = nonCash + cash - total;
  let changeLeft = change;
  // Change comes out of the cash payments, last one first.
  const applied = tenders.map((t) => t.amount);
  for (let i = tenders.length - 1; i >= 0 && changeLeft > 0; i--) {
    if (tenders[i]!.method !== 'cash') continue;
    const take = Math.min(applied[i]!, changeLeft);
    applied[i]! -= take;
    changeLeft -= take;
  }
  return { applied, change };
}
