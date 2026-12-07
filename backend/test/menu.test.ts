import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newBusiness, setup, teardown } from './helpers.js';

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await teardown(ctx.db, ctx.adminDb); });
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

async function owner(name = 'Menu Bar') {
  const b = await newBusiness(ctx.app, name);
  const branchId = (await request(ctx.app).get('/api/v1/me').set(auth(b.token))).body.branches[0].id as string;
  return { ...b, branchId };
}

describe('menu', () => {
  it('adds categories and products with opening stock, and shows them on the menu', async () => {
    const o = await owner();
    const cat = await request(ctx.app).post('/api/v1/categories').set(auth(o.token)).send({ name: 'Beers', station: 'bar' });
    expect(cat.status).toBe(201);
    expect((await request(ctx.app).post('/api/v1/categories').set(auth(o.token)).send({ name: 'Beers' })).status).toBe(409);

    const p = await request(ctx.app).post('/api/v1/products').set(auth(o.token))
      .send({ categoryId: cat.body.id, name: 'Nile Special', price: 6000, cost: 3800, unit: 'bottle', openingStock: 48 });
    expect(p.status).toBe(201);
    expect((await request(ctx.app).post('/api/v1/products').set(auth(o.token)).send({ categoryId: cat.body.id, name: 'Bad', price: 10.5 })).status).toBe(400);

    const menu = await request(ctx.app).get('/api/v1/menu').set(auth(o.token));
    expect(menu.status).toBe(200);
    expect(menu.body.categories.map((c: { name: string }) => c.name)).toEqual(['Beers']);
    expect(menu.body.products[0]).toMatchObject({ name: 'Nile Special', price: 6000, stock: 48, unit: 'bottle' });
  });

  it('uses a branch price when one is set, and logs price changes', async () => {
    const o = await owner();
    const cat = (await request(ctx.app).post('/api/v1/categories').set(auth(o.token)).send({ name: 'Grill', station: 'grill' })).body.id;
    const id = (await request(ctx.app).post('/api/v1/products').set(auth(o.token)).send({ categoryId: cat, name: 'Goat ribs', price: 25000, trackStock: false })).body.id;
    await request(ctx.app).put(`/api/v1/products/${id}/branch-price`).set(auth(o.token)).send({ branchId: o.branchId, price: 28000 }).expect(204);
    let p = (await request(ctx.app).get('/api/v1/menu').set(auth(o.token))).body.products[0];
    expect(p.price).toBe(28000);
    expect(p.base_price).toBe(25000);
    await request(ctx.app).put(`/api/v1/products/${id}/branch-price`).set(auth(o.token)).send({ branchId: o.branchId, price: null }).expect(204);
    await request(ctx.app).patch(`/api/v1/products/${id}`).set(auth(o.token)).send({ price: 27000 }).expect(204);
    p = (await request(ctx.app).get('/api/v1/menu').set(auth(o.token))).body.products[0];
    expect(p.price).toBe(27000);
    const log = (await request(ctx.app).get('/api/v1/activity').set(auth(o.token))).body.activity;
    expect(log.find((a: { action: string }) => a.action === 'product.price_changed').details).toEqual({ name: 'Goat ribs', from: 25000, to: 27000 });
  });
});

describe('stock', () => {
  it('receives, writes off damaged items with a reason, and keeps a history', async () => {
    const o = await owner();
    const cat = (await request(ctx.app).post('/api/v1/categories').set(auth(o.token)).send({ name: 'Sodas' })).body.id;
    const id = (await request(ctx.app).post('/api/v1/products').set(auth(o.token)).send({ categoryId: cat, name: 'Coke 500ml', price: 2500, openingStock: 24 })).body.id;
    const recv = await request(ctx.app).post('/api/v1/stock/movements').set(auth(o.token)).send({ branchId: o.branchId, productId: id, kind: 'received', quantity: 24, unitCost: 1500 });
    expect(recv.body.quantity).toBe(48);
    expect((await request(ctx.app).post('/api/v1/stock/movements').set(auth(o.token)).send({ branchId: o.branchId, productId: id, kind: 'damaged', quantity: 2 })).status).toBe(400);
    const dmg = await request(ctx.app).post('/api/v1/stock/movements').set(auth(o.token)).send({ branchId: o.branchId, productId: id, kind: 'damaged', quantity: 2, reason: 'Broken in the crate' });
    expect(dmg.body.quantity).toBe(46);
    const hist = await request(ctx.app).get(`/api/v1/stock/movements?productId=${id}&branchId=${o.branchId}`).set(auth(o.token));
    expect(hist.body.movements.map((m: { kind: string; quantity: number }) => [m.kind, m.quantity])).toEqual([['damaged', -2], ['received', 24], ['opening', 24]]);
  });

  it('a waiter can read the menu but cannot change prices or stock', async () => {
    const o = await owner();
    const dev = await request(ctx.app).post('/api/v1/devices').set(auth(o.token)).send({ branchId: o.branchId, name: 'Till' });
    const st = await request(ctx.app).post('/api/v1/staff').set(auth(o.token)).send({ name: 'Wendy W', role: 'Waiter', pin: '5827', branchIds: [o.branchId] });
    const w = (await request(ctx.app).post('/api/v1/devices/this/pin').set({ 'X-Device-Token': dev.body.deviceToken }).send({ userId: st.body.id, pin: '5827' })).body.accessToken;
    expect((await request(ctx.app).get('/api/v1/menu').set(auth(w))).status).toBe(200);
    expect((await request(ctx.app).post('/api/v1/categories').set(auth(w)).send({ name: 'X' })).status).toBe(403);
    expect((await request(ctx.app).post('/api/v1/stock/movements').set(auth(w)).send({ branchId: o.branchId, productId: o.branchId, kind: 'received', quantity: 1 })).status).toBe(403);
  });

  it('one business cannot touch another business\'s products or stock', async () => {
    const a = await owner('Alpha');
    const b = await owner('Beta');
    const cat = (await request(ctx.app).post('/api/v1/categories').set(auth(b.token)).send({ name: 'Spirits' })).body.id;
    const pid = (await request(ctx.app).post('/api/v1/products').set(auth(b.token)).send({ categoryId: cat, name: 'Waragi tot', price: 3000, openingStock: 10 })).body.id;
    expect((await request(ctx.app).get('/api/v1/menu').set(auth(a.token))).body.products).toEqual([]);
    expect((await request(ctx.app).patch(`/api/v1/products/${pid}`).set(auth(a.token)).send({ price: 1 })).status).toBe(404);
    expect((await request(ctx.app).post('/api/v1/products').set(auth(a.token)).send({ categoryId: cat, name: 'Sneaky', price: 1 })).status).toBe(400);
    expect((await request(ctx.app).post('/api/v1/stock/movements').set(auth(a.token)).send({ branchId: b.branchId, productId: pid, kind: 'received', quantity: 5 })).status).toBe(404);
    const still = (await request(ctx.app).get('/api/v1/menu').set(auth(b.token))).body.products[0];
    expect(still).toMatchObject({ price: 3000, stock: 10 });
  });
});
