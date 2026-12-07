import { assertWhole, type Money } from './money.js';

/**
 * The one definition of the cash expected in a till at End of Day. Used by
 * the live figure, the End of Day report and the dashboard, so they can never
 * disagree (lesson from our earlier POS: one shared calculation).
 *
 * Everything that put cash into the drawer adds; everything that took cash
 * out subtracts. Money that never touched the drawer (Mobile Money, cards,
 * rent paid to the bank) is not an input here at all.
 */
export interface DrawerMovements {
  startingFloat: Money;
  cashSales: Money;
  creditRepaidInCash: Money;
  depositsTakenInCash: Money;
  rentReceivedIntoTill: Money;
  cashRefunds: Money;
  depositsRefundedInCash: Money;
  payoutsFromTill: Money;
  expensesPaidFromTill: Money;
}

export const emptyDrawer: DrawerMovements = {
  startingFloat: 0, cashSales: 0, creditRepaidInCash: 0, depositsTakenInCash: 0, rentReceivedIntoTill: 0,
  cashRefunds: 0, depositsRefundedInCash: 0, payoutsFromTill: 0, expensesPaidFromTill: 0,
};

export function expectedCash(m: Partial<DrawerMovements>): Money {
  const d = { ...emptyDrawer, ...m };
  for (const [k, v] of Object.entries(d)) {
    assertWhole(v, k);
    if (v < 0) throw new Error(`${k} cannot be negative`);
  }
  const into = d.startingFloat + d.cashSales + d.creditRepaidInCash + d.depositsTakenInCash + d.rentReceivedIntoTill;
  const out = d.cashRefunds + d.depositsRefundedInCash + d.payoutsFromTill + d.expensesPaidFromTill;
  return into - out;
}

/** Counted minus expected: negative is short, positive is over. */
export function cashDifference(counted: Money, expected: Money): Money {
  return assertWhole(counted, 'counted') - assertWhole(expected, 'expected');
}

/** Change to hand back for a cash payment. Throws if the cash given is short. */
export function changeDue(amountDue: Money, cashGiven: Money): Money {
  const change = assertWhole(cashGiven, 'cash given') - assertWhole(amountDue, 'amount due');
  if (change < 0) throw new Error('Cash given is less than the amount due');
  return change;
}
