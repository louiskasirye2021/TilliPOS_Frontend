import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newBusiness, setup, teardown } from './helpers.js';

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await teardown(ctx.db, ctx.adminDb); });
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('setup wizard', () => {
  it('saves business details, table naming, receipt and payment settings, and progress', async () => {
    const b = await newBusiness(ctx.app, 'Wizard Bar');
    const O = auth(b.token);
    const s0 = (await request(ctx.app).get('/api/v1/setup').set(O)).body;
    expect(s0.business.name).toBe('Wizard Bar');
    expect(s0.counts).toEqual({ tables: 0, products: 0, staff: 0 });
    expect(s0.settings).toEqual({});

    await request(ctx.app).patch('/api/v1/business').set(O).send({ name: 'Wizard Bar & Grill', tin: '1000123456', vatRegistered: true }).expect(204);
    expect((await request(ctx.app).patch('/api/v1/business').set(O).send({ tin: '12' })).status).toBe(400);
    await request(ctx.app).patch(`/api/v1/branches/${s0.branch.id}`).set(O).send({ tableScheme: 'area_number', address: 'Kololo, Kampala' }).expect(204);
    await request(ctx.app).put('/api/v1/settings/receipt').set(O).send({ header: 'Plot 12, Kololo', footer: 'Asante!', paperWidth: '58' }).expect(200);
    await request(ctx.app).put('/api/v1/settings/payments').set(O).send({ methods: ['cash', 'mtn', 'airtel'], mtnNumber: '0772000000' }).expect(200);
    await request(ctx.app).put('/api/v1/settings/setup').set(O).send({ step: 6, done: true }).expect(200);
    expect((await request(ctx.app).put('/api/v1/settings/anything').set(O).send({ x: 1 })).status).toBe(400);

    const s1 = (await request(ctx.app).get('/api/v1/setup').set(O)).body;
    expect(s1.business).toMatchObject({ name: 'Wizard Bar & Grill', tin: '1000123456', vat_registered: true });
    expect(s1.branch).toMatchObject({ table_scheme: 'area_number', address: 'Kololo, Kampala' });
    expect(s1.settings.receipt).toEqual({ header: 'Plot 12, Kololo', footer: 'Asante!', showWaiter: true, paperWidth: '58' });
    expect(s1.settings.payments.methods).toEqual(['cash', 'mtn', 'airtel']);
    expect(s1.settings.setup).toEqual({ step: 6, done: true });
  });

  it('starts from a ready-made menu once, and only into an empty menu', async () => {
    const b = await newBusiness(ctx.app, 'Template Bar');
    const O = auth(b.token);
    const r = await request(ctx.app).post('/api/v1/menu/template').set(O).send({ kind: 'bar' });
    expect(r.status).toBe(201);
    expect(r.body.items).toBeGreaterThan(10);
    const menu = (await request(ctx.app).get('/api/v1/menu').set(O)).body;
    expect(menu.categories.map((c: { name: string }) => c.name)).toEqual(['Beer', 'Spirits', 'Soft drinks', 'Food']);
    expect((await request(ctx.app).post('/api/v1/menu/template').set(O).send({ kind: 'restaurant' })).status).toBe(409);
  });

  it('a waiter cannot change setup, and one business cannot change another\'s branch', async () => {
    const a = await newBusiness(ctx.app, 'Setup A');
    const b = await newBusiness(ctx.app, 'Setup B');
    const bBranch = (await request(ctx.app).get('/api/v1/setup').set(auth(b.token))).body.branch.id;
    expect((await request(ctx.app).patch(`/api/v1/branches/${bBranch}`).set(auth(a.token)).send({ name: 'Hacked' })).status).toBe(404);
    const aBranch = (await request(ctx.app).get('/api/v1/setup').set(auth(a.token))).body.branch.id;
    const dev = (await request(ctx.app).post('/api/v1/devices').set(auth(a.token)).send({ branchId: aBranch, name: 'Till' })).body;
    const w = (await request(ctx.app).post('/api/v1/staff').set(auth(a.token)).send({ name: 'Wes W', role: 'Waiter', pin: '5827', branchIds: [aBranch] })).body.id;
    const wt = (await request(ctx.app).post('/api/v1/devices/this/pin').set({ 'X-Device-Token': dev.deviceToken }).send({ userId: w, pin: '5827' })).body.accessToken;
    expect((await request(ctx.app).get('/api/v1/setup').set(auth(wt))).status).toBe(403);
    expect((await request(ctx.app).put('/api/v1/settings/receipt').set(auth(wt)).send({})).status).toBe(403);
  });
});
