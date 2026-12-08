import { assertWhole, lineTotal, percentOff, sum, vatIncluded, type Money } from './money.js';

/**
 * One calculation of a bill's totals, used by the till (offline) and the
 * server, so the receipt on the till and the server's figures always match.
 */
export interface BillLine { unitPrice: Money; quantity: number; vatExempt?: boolean; voided?: boolean; discount?: Money }
export interface BillTotals { subtotal: Money; discount: Money; total: Money; vat: Money }

/**
 * subtotal = items at full price; discount = item discounts + the bill discount
 * (a percentage, or a fixed amount); total = what the customer pays.
 */
export function billTotals(lines: readonly BillLine[], opts: { discountPercent?: number; discountAmount?: Money; vatRegistered?: boolean; vatRate?: number } = {}): BillTotals {
  const live = lines.filter((l) => !l.voided);
  const net = (l: BillLine) => lineTotal(l.quantity, l.unitPrice) - Math.min(l.discount ?? 0, lineTotal(l.quantity, l.unitPrice));
  const subtotal = sum(live.map((l) => lineTotal(l.quantity, l.unitPrice)));
  const afterItems = sum(live.map(net));
  const pct = opts.discountPercent ?? 0;
  if (pct < 0 || pct > 100) throw new Error('Discount must be between 0 and 100%');
  const amount = opts.discountAmount ?? 0;
  if (amount < 0) throw new Error('A discount can\'t be negative');
  const billDiscount = pct ? percentOff(afterItems, pct) : Math.min(assertWhole(amount, 'discount'), afterItems);
  const total = afterItems - billDiscount;
  let vat = 0;
  if (opts.vatRegistered) {
    // VAT is inside the prices; the bill discount is shared across lines in proportion.
    const taxable = sum(live.filter((l) => !l.vatExempt).map(net));
    const taxableAfterDiscount = afterItems ? Math.round((taxable * total) / afterItems) : 0;
    vat = vatIncluded(taxableAfterDiscount, opts.vatRate ?? 18);
  }
  return { subtotal: assertWhole(subtotal), discount: subtotal - total, total, vat };
}

/**
 * Check a set of payments against a bill. Cash may be more than what's due
 * (change is given); other methods may not overpay.
 * Returns what each payment actually covers, and the change.
 */
export interface Tender { method: 'cash' | 'mtn' | 'airtel' | 'card' | 'bank' | 'credit' | 'deposit'; amount: Money }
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
