import { describe, expect, it } from 'vitest';
import {
  addDays, assertWhole, businessDay, can, cashDifference, changeDue, DEFAULT_ROLES, expectedCash, formatMoney,
  lineTotal, percentOff, sum, uuidv7, UUID_RE, vatIncluded,
} from '../src/index.js';

describe('money', () => {
  it('keeps amounts whole', () => {
    expect(lineTotal(3, 733.33)).toBe(2200);
    expect(lineTotal(4, 6000)).toBe(24000);
    expect(() => assertWhole(10.5)).toThrow();
    expect(sum([24000, 5000, 5000])).toBe(34000);
  });
  it('formats shillings', () => {
    expect(formatMoney(1272500)).toBe('UGX 1,272,500');
    expect(formatMoney(-2500)).toBe('−UGX 2,500');
  });
  it('works out discounts and VAT', () => {
    expect(percentOff(25000, 20)).toBe(5000);
    expect(vatIncluded(29000, 18)).toBe(4424);
  });
});

describe('till', () => {
  it('matches the End of Day example from the mockups', () => {
    const expected = expectedCash({ startingFloat: 100000, cashSales: 1184500, cashRefunds: 12000 });
    expect(expected).toBe(1272500);
    expect(cashDifference(1270000, expected)).toBe(-2500);
  });
  it('counts every way cash goes in and out of the drawer', () => {
    expect(expectedCash({
      startingFloat: 100000, cashSales: 500000, creditRepaidInCash: 20000, depositsTakenInCash: 50000,
      rentReceivedIntoTill: 300000, cashRefunds: 5000, depositsRefundedInCash: 10000, payoutsFromTill: 40000,
      expensesPaidFromTill: 60000,
    })).toBe(855000);
  });
  it('refuses fractions and negatives', () => {
    expect(() => expectedCash({ cashSales: 10.5 })).toThrow();
    expect(() => expectedCash({ cashSales: -1 })).toThrow();
  });
  it('works out change', () => {
    expect(changeDue(34000, 50000)).toBe(16000);
    expect(() => changeDue(34000, 20000)).toThrow();
  });
});

describe('business day', () => {
  const kampala = { timeZone: 'Africa/Kampala', cutoffHour: 6 };
  it('books after-midnight sales to the previous day', () => {
    // 01:30 in Kampala on 2 Dec = 22:30 UTC on 1 Dec
    expect(businessDay(new Date('2026-12-01T22:30:00Z'), kampala)).toBe('2026-12-01');
  });
  it('uses the calendar date after the cut-off', () => {
    expect(businessDay(new Date('2026-12-02T07:00:00Z'), kampala)).toBe('2026-12-02');
  });
  it('always uses the open day when there is one', () => {
    expect(businessDay(new Date('2026-12-03T10:00:00Z'), { ...kampala, openDayDate: '2026-12-01' })).toBe('2026-12-01');
  });
  it('adds days across months', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
  });
});

describe('ids', () => {
  it('makes time-ordered v7 uuids', () => {
    const a = uuidv7(1000), b = uuidv7(2000);
    expect(a).toMatch(UUID_RE);
    expect(a[14]).toBe('7');
    expect(a < b).toBe(true);
  });
});

describe('permissions', () => {
  it('gives the owner everything and the waiter only selling', () => {
    expect(can(DEFAULT_ROLES.Owner!, 'billing.manage')).toBe(true);
    expect(can(DEFAULT_ROLES.Waiter!, 'day.end')).toBe(false);
  });
});

import { billTotals, settle } from '../src/orders.js';
describe('bills', () => {
  it('adds lines, skips voided ones and takes the discount', () => {
    const t = billTotals([{ unitPrice: 6000, quantity: 3 }, { unitPrice: 25000, quantity: 1 }, { unitPrice: 9000, quantity: 2, voided: true }], { discountPercent: 10 });
    expect(t).toEqual({ subtotal: 43000, discount: 4300, total: 38700, vat: 0 });
  });
  it('works out the VAT inside the prices, leaving exempt lines out', () => {
    const t = billTotals([{ unitPrice: 11800, quantity: 1 }, { unitPrice: 5000, quantity: 1, vatExempt: true }], { vatRegistered: true, vatRate: 18 });
    expect(t.total).toBe(16800);
    expect(t.vat).toBe(1800);
  });
  it('gives change from cash only and refuses short or over-paid non-cash', () => {
    expect(settle(38700, [{ method: 'mtn', amount: 20000 }, { method: 'cash', amount: 20000 }])).toEqual({ applied: [20000, 18700], change: 1300 });
    expect(() => settle(38700, [{ method: 'cash', amount: 30000 }])).toThrow(/cover/);
    expect(() => settle(38700, [{ method: 'card', amount: 40000 }])).toThrow(/more than the bill/);
  });
});
