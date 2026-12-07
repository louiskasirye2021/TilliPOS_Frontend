/**
 * Money is always a whole number in the smallest unit of the currency
 * (shillings for UGX). Unit costs may carry decimals (a crate of 24 for
 * 17,600 is 733.33 a bottle), but anything paid, owed or reported is rounded
 * to a whole amount, so cash-ups and balances stay whole. Same rule as
 * the earlier POS's utils/money.js.
 */
export type Money = number;

export function assertWhole(amount: number, what = 'amount'): Money {
  if (!Number.isFinite(amount) || !Number.isInteger(amount)) {
    throw new Error(`${what} must be a whole number in the smallest unit, got ${amount}`);
  }
  return amount;
}

/** Quantity × unit price, rounded to a whole amount. */
export function lineTotal(quantity: number, unitPrice: number): Money {
  return Math.round((Number(quantity) || 0) * (Number(unitPrice) || 0));
}

/** Unit costs keep two decimals. */
export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function sum(amounts: readonly number[]): Money {
  return amounts.reduce((total, a) => total + assertWhole(a), 0);
}

/** "UGX 1,272,500"; negative amounts as "−UGX 2,500". */
export function formatMoney(amount: Money, currency = 'UGX'): string {
  const sign = amount < 0 ? '−' : '';
  return `${sign}${currency} ${Math.abs(amount).toLocaleString('en-US')}`;
}

/** Percentage discount on a whole amount, rounded to a whole amount. */
export function percentOff(amount: Money, percent: number): Money {
  if (percent < 0 || percent > 100) throw new Error('percent must be between 0 and 100');
  return Math.round((amount * percent) / 100);
}

/** VAT included in a VAT-inclusive price: price × rate / (100 + rate). */
export function vatIncluded(grossAmount: Money, ratePercent: number): Money {
  return Math.round((grossAmount * ratePercent) / (100 + ratePercent));
}
