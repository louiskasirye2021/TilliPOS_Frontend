import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '@tilli/core';
import { newBusiness, setup, teardown } from './helpers.js';

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await teardown(ctx.db, ctx.adminDb); });
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

/** A bar with a menu, two tables, a till, a cashier and a waiter, and the day open. */
async function bar(name = 'Sync Bar') {
  const b = await newBusiness(ctx.app, name);
  const O = auth(b.token);
  const branchId = (await request(ctx.app).get('/api/v1/me').set(O)).body.branches[0].id as string;
  const beers = (await request(ctx.app).post('/api/v1/categories').set(O).send({ name: 'Beers', station: 'bar' })).body.id;
  const food = (await request(ctx.app).post('/api/v1/categories').set(O).send({ name: 'Food', station: 'kitchen' })).body.id;
  const nile = (await request(ctx.app).post('/api/v1/products').set(O).send({ categoryId: beers, name: 'Nile Special', price: 6000, openingStock: 24 })).body.id;
  const chips = (await request(ctx.app).post('/api/v1/products').set(O).send({ categoryId: food, name: 'Chips', price: 8000, trackStock: false })).body.id;
  const tables = (await request(ctx.app).post('/api/v1/tables').set(O).send({ tables: [{ name: '6', colour: 'Yellow' }, { name: '7', colour: 'Yellow' }] })).body.ids as string[];
  const dev = (await request(ctx.app).post('/api/v1/devices').set(O).send({ branchId, name: 'Till 1' })).body;
  const D = { 'X-Device-Token': dev.deviceToken };
  const mk = async (n: string, role: string, pin: string) => {
    const id = (await request(ctx.app).post('/api/v1/staff').set(O).send({ name: n, role, pin, branchIds: [branchId] })).body.id;
    return { id, token: (await request(ctx.app).post('/api/v1/devices/this/pin').set(D).send({ userId: id, pin })).body.accessToken as string };
  };
  const cashier = await mk('Grace N', 'Cashier', '4831');
  const waiter = await mk('Sam W', 'Waiter', '5927');
  const day = (await request(ctx.app).post('/api/v1/days/open').set(auth(cashier.token)).send({ startingFloat: 100000 })).body;
  const push = (token: string, ops: unknown[], pending = 0) => request(ctx.app).post('/api/v1/sync/push').set({ ...auth(token), ...D }).send({ ops, pending });
  return { b, O, branchId, nile, chips, tables, dev, D, cashier, waiter, dayId: day.day.id as string, push };
}
const op = (type: string, data: unknown, extra: Record<string, unknown> = {}) => ({ id: uuidv7(), type, at: new Date().toISOString(), data, ...extra });

describe('a night at the till', () => {
  it('opens a bill, adds drinks and food, pays with MoMo and cash, and End Day balances', async () => {
    const t = await bar();
    expect(t.dayId).toBeTruthy();
    const orderId = uuidv7();
    const l1 = uuidv7(), l2 = uuidv7();
    const r1 = await t.push(t.waiter.token, [
      op('order.open', { orderId, dayId: t.dayId, tableId: t.tables[0], receiptNo: 'B1-T1-0001' }),
      op('order.lines', { orderId, lines: [{ id: l1, productId: t.nile, quantity: 3, unitPrice: 6000 }, { id: l2, productId: t.chips, quantity: 1 }] }),
    ]);
    expect(r1.status).toBe(200);
    expect(r1.body.results.map((r: { status: string }) => r.status)).toEqual(['ok', 'ok']);

    const pull = await request(ctx.app).get('/api/v1/sync/pull').set({ ...auth(t.waiter.token), ...t.D });
    expect(pull.body.orders).toHaveLength(1);
    expect(pull.body.orders[0]).toMatchObject({ table_label: '6 Yellow', total: 26000, waiter: 'Sam W' });
    expect(pull.body.products.find((p: { name: string }) => p.name === 'Nile Special').stock).toBe(21);
    expect(pull.body.device.lastReceipt).toBe('B1-T1-0001');

    // A waiter can't give a discount; a cashier can give up to 10%.
    const pay = (pct: number) => op('order.pay', { orderId, discountPercent: pct, tenders: [{ id: uuidv7(), method: 'mtn', amount: 10000, reference: 'MP2412' }, { id: uuidv7(), method: 'cash', amount: 20000 }] });
    expect((await t.push(t.waiter.token, [pay(5)])).body.results[0]).toMatchObject({ status: 'rejected', code: 'discount_too_big' });
    expect((await t.push(t.cashier.token, [pay(15)])).body.results[0]).toMatchObject({ status: 'rejected', code: 'discount_too_big' });
    expect((await t.push(t.cashier.token, [pay(0)])).body.results[0].status).toBe('ok');

    const order = (await request(ctx.app).get(`/api/v1/orders/${orderId}`).set(t.O)).body;
    expect(order).toMatchObject({ status: 'paid', total: 26000 });
    expect(order.payments.map((p: { method: string; amount: number }) => [p.method, p.amount])).toEqual([['mtn', 10000], ['cash', 16000]]);

    const cur = (await request(ctx.app).get('/api/v1/days/current').set(t.O)).body.current;
    expect(cur).toMatchObject({ sales: 26000, expectedCash: 116000 });
    expect(cur.byMethod).toMatchObject({ cash: 16000, mtn: 10000 });

    const closed = await request(ctx.app).post(`/api/v1/days/${t.dayId}/close`).set(auth(t.cashier.token)).send({ countedCash: 113500 });
    expect(closed.status).toBe(200);
    expect(closed.body).toMatchObject({ expectedCash: 116000, difference: -2500 });
    expect(closed.body.day.status).toBe('closed');
  });

  it('a resent batch never doubles a sale or the stock taken', async () => {
    const t = await bar();
    const orderId = uuidv7();
    const ops = [op('order.open', { orderId, dayId: t.dayId, receiptNo: 'B1-T1-0001', tableLabel: 'Takeaway' }), op('order.lines', { orderId, lines: [{ id: uuidv7(), productId: t.nile, quantity: 2 }] })];
    await t.push(t.waiter.token, ops);
    const again = await t.push(t.waiter.token, ops);
    expect(again.body.results.map((r: { status: string }) => r.status)).toEqual(['duplicate', 'duplicate']);
    const pull = await request(ctx.app).get('/api/v1/sync/pull').set({ ...auth(t.waiter.token), ...t.D });
    expect(pull.body.orders[0].total).toBe(12000);
    expect(pull.body.products.find((p: { name: string }) => p.name === 'Nile Special').stock).toBe(22);
  });

  it('records offline work under the person who did it, and flags a table opened twice', async () => {
    const t = await bar();
    const a = uuidv7(), b = uuidv7();
    // Two tills offline both opened table 7; the waiter's ops arrive while the cashier is signed in.
    const res = await t.push(t.cashier.token, [
      op('order.open', { orderId: a, dayId: t.dayId, tableId: t.tables[1], receiptNo: 'B1-T1-0001' }, { userId: t.waiter.id }),
      op('order.open', { orderId: b, dayId: t.dayId, tableId: t.tables[1], receiptNo: 'B1-T1-0002' }, { userId: t.waiter.id }),
    ]);
    expect(res.body.results[1].notes[0]).toMatch(/already had an open bill/);
    const o = (await request(ctx.app).get(`/api/v1/orders/${a}`).set(t.O)).body;
    expect(o.waiter).toBe('Sam W');
  });

  it('voiding needs permission and a reason, and puts the stock back', async () => {
    const t = await bar();
    const orderId = uuidv7(), line = uuidv7();
    await t.push(t.waiter.token, [op('order.open', { orderId, dayId: t.dayId, receiptNo: 'B1-T1-0009' }), op('order.lines', { orderId, lines: [{ id: line, productId: t.nile, quantity: 4 }] })]);
    expect((await t.push(t.waiter.token, [op('line.void', { lineId: line, reason: 'Wrong beer' })])).body.results[0].code).toBe('forbidden');
    // The owner (Manager-level) voids from the till.
    const ownerOnTill = await request(ctx.app).post('/api/v1/sync/push').set({ ...t.O, ...t.D }).send({ ops: [op('order.void', { orderId, reason: 'Customer left' })] });
    expect(ownerOnTill.body.results[0].status).toBe('ok');
    const pull = await request(ctx.app).get('/api/v1/sync/pull').set({ ...auth(t.waiter.token), ...t.D });
    expect(pull.body.orders).toHaveLength(0);
    expect(pull.body.products.find((p: { name: string }) => p.name === 'Nile Special').stock).toBe(24);
    const log = (await request(ctx.app).get('/api/v1/activity').set(t.O)).body.activity.map((a: { action: string }) => a.action);
    expect(log).toContain('order.voided');
  });

  it('End Day carries open bills to the next day, and waits for every till to send its sales', async () => {
    const t = await bar();
    const orderId = uuidv7();
    await t.push(t.waiter.token, [op('order.open', { orderId, dayId: t.dayId, receiptNo: 'B1-T1-0001', tableLabel: 'Bar' }), op('order.lines', { orderId, lines: [{ id: uuidv7(), productId: t.chips, quantity: 1 }] })]);
    const cur = (await request(ctx.app).get('/api/v1/days/current').set(t.O)).body.current;
    expect(cur.openBills[0]).toMatchObject({ receiptNo: 'B1-T1-0001', total: 8000 });

    // Credit sale needs a name.
    const credit = (name?: string) => op('order.pay', { orderId, customerName: name, tenders: [{ id: uuidv7(), method: 'credit', amount: 8000 }] });
    expect((await t.push(t.cashier.token, [credit()])).body.results[0].code).toBe('customer_required');
    // The till says it still has 3 ops queued.
    expect((await t.push(t.cashier.token, [credit('Musa K')], 3)).body.results[0].status).toBe('ok');
    const r2 = await request(ctx.app).post(`/api/v1/days/${t.dayId}/close`).set(auth(t.cashier.token)).send({ countedCash: 100000 });
    expect(r2.body.code).toBe('tills_not_synced');
    expect(r2.body.tills[0]).toMatchObject({ name: 'Till 1', pending: 3 });
    await t.push(t.cashier.token, [], 0);
    const r3 = await request(ctx.app).post(`/api/v1/days/${t.dayId}/close`).set(auth(t.cashier.token)).send({ countedCash: 100000 });
    expect(r3.status).toBe(200);
    expect(r3.body).toMatchObject({ sales: 8000, expectedCash: 100000, difference: 0 });
    expect(r3.body.byMethod.credit).toBe(8000);
    expect(r3.body.byStaff).toEqual([{ name: 'Grace N', cash: 0, momo: 0, other: 8000 }]);
    // Ops for a closed day are rejected, not lost silently.
    const late = await t.push(t.waiter.token, [op('order.open', { orderId: uuidv7(), dayId: t.dayId, receiptNo: 'B1-T1-0002' })]);
    expect(late.body.results[0]).toMatchObject({ status: 'rejected', code: 'day_closed' });
  });

  it('a till cannot push into another business', async () => {
    const t = await bar('Alpha Sync');
    const other = await bar('Beta Sync');
    const r = await request(ctx.app).post('/api/v1/sync/push').set({ ...auth(t.cashier.token), ...other.D }).send({ ops: [] });
    expect(r.status).toBe(403);
    // Nor reference another business's day, product or table.
    const res = await t.push(t.cashier.token, [op('order.open', { orderId: uuidv7(), dayId: other.dayId, receiptNo: 'B1-T1-0001' })]);
    expect(res.body.results[0]).toMatchObject({ status: 'rejected', code: 'bad_day' });
    const oid = uuidv7();
    await t.push(t.cashier.token, [op('order.open', { orderId: oid, dayId: t.dayId, receiptNo: 'B1-T1-0003' })]);
    const res2 = await t.push(t.cashier.token, [op('order.lines', { orderId: oid, lines: [{ id: uuidv7(), productId: other.nile, quantity: 1 }] })]);
    expect(res2.body.results[0]).toMatchObject({ status: 'rejected', code: 'bad_product' });
  });
});

describe('carrying bills over', () => {
  it('a bill still open at End Day moves to the next day and is paid there', async () => {
    const t = await bar('Carry Bar');
    const orderId = uuidv7();
    await t.push(t.waiter.token, [op('order.open', { orderId, dayId: t.dayId, receiptNo: 'B1-T1-0001', tableId: t.tables[0] }), op('order.lines', { orderId, lines: [{ id: uuidv7(), productId: t.nile, quantity: 1 }] })]);
    const closed = await request(ctx.app).post(`/api/v1/days/${t.dayId}/close`).set(auth(t.cashier.token)).send({ countedCash: 100000 });
    expect(closed.status).toBe(200);
    expect(closed.body.carried).toEqual([{ receiptNo: 'B1-T1-0001', table: '6 Yellow', total: 6000 }]);
    // While no day is open the bill can't be paid.
    const pay = () => op('order.pay', { orderId, tenders: [{ id: uuidv7(), method: 'cash', amount: 6000 }] });
    expect((await t.push(t.cashier.token, [pay()])).body.results[0].code).toBe('day_closed');
    // Next day (same calendar day in the test, so move the closed one out of the way).
    await ctx.adminDb.query(`UPDATE business_days SET day = day - 1 WHERE id = $1`, [t.dayId]);
    const next = (await request(ctx.app).post('/api/v1/days/open').set(auth(t.cashier.token)).send({ startingFloat: 50000 })).body;
    expect(next.openBills).toHaveLength(1);
    expect((await t.push(t.cashier.token, [pay()])).body.results[0].status).toBe('ok');
    const cur = (await request(ctx.app).get('/api/v1/days/current').set(t.O)).body.current;
    expect(cur).toMatchObject({ sales: 6000, expectedCash: 56000 });
  });
});

describe('payment settings', () => {
  it('refuses methods the business switched off, and MoMo without a transaction ID', async () => {
    const t = await bar('Pay Rules Bar');
    await request(ctx.app).put('/api/v1/settings/payments').set(t.O).send({ methods: ['cash', 'mtn'], requireReference: true }).expect(200);
    const orderId = uuidv7();
    await t.push(t.cashier.token, [op('order.open', { orderId, dayId: t.dayId, receiptNo: 'B1-T1-0001', tableLabel: 'Bar' }), op('order.lines', { orderId, lines: [{ id: uuidv7(), productId: t.chips, quantity: 1 }] })]);
    const pay = (method: string, reference?: string) => op('order.pay', { orderId, tenders: [{ id: uuidv7(), method, amount: 8000, reference }] });
    expect((await t.push(t.cashier.token, [pay('card', 'X1')])).body.results[0].code).toBe('method_off');
    expect((await t.push(t.cashier.token, [pay('mtn')])).body.results[0].code).toBe('reference_required');
    expect((await t.push(t.cashier.token, [pay('mtn', 'MP99')])).body.results[0].status).toBe('ok');
    const pull = await request(ctx.app).get('/api/v1/sync/pull').set({ ...auth(t.cashier.token), ...t.D });
    expect(pull.body.settings.payments.methods).toEqual(['cash', 'mtn']);
  });
});
