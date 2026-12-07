import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lastCodeFor } from '../src/lib/sms.js';
import { newBusiness, setup, teardown } from './helpers.js';

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await teardown(ctx.db, ctx.adminDb); });
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('sign-up', () => {
  it('creates the business, main branch, seven roles, owner and a 30-day trial', async () => {
    const b = await newBusiness(ctx.app, 'Kigo Lounge');
    const me = await request(ctx.app).get('/api/v1/me').set(auth(b.token));
    expect(me.status).toBe(200);
    expect(me.body.business.name).toBe('Kigo Lounge');
    expect(me.body.role).toBe('Owner');
    expect(me.body.branches).toHaveLength(1);
    expect(me.body.branches[0].table_scheme).toBe('number_colour');
    expect(me.body.subscription.status).toBe('trial');
    const days = (new Date(me.body.subscription.trial_ends_at).getTime() - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(30);
    const roles = await ctx.adminDb.query('SELECT name FROM roles WHERE business_id = $1', [b.businessId]);
    expect(roles.rowCount).toBe(7);
  });

  it('accepts 0772…, 772… and +256772… as the same number and refuses a second account', async () => {
    const b = await newBusiness(ctx.app);
    const again = await request(ctx.app).post('/api/v1/signup').send({ businessName: 'Xavier Bar', kind: 'bar', ownerName: 'X Y', phone: b.normalized, password: 'another pass 1' });
    expect(again.status).toBe(409);
  });

  it('rejects a wrong code and locks the code after 5 tries', async () => {
    const s = await request(ctx.app).post('/api/v1/signup').send({ businessName: 'Slow Bar', kind: 'restaurant', ownerName: 'Ann B', phone: '0701 234 567', password: 'longenough' });
    expect(s.status).toBe(201);
    const real = lastCodeFor('+256701234567')!;
    const wrong = real === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await request(ctx.app).post('/api/v1/signup/verify-phone').send({ phone: '0701234567', code: wrong })).status).toBe(400);
    const sixth = await request(ctx.app).post('/api/v1/signup/verify-phone').send({ phone: '0701234567', code: real });
    expect(sixth.status).toBe(429);
  });
});

describe('owner sign-in', () => {
  it('signs in with the phone and password, refreshes, and locks after 5 wrong passwords', async () => {
    const b = await newBusiness(ctx.app);
    const ok = await request(ctx.app).post('/api/v1/session').send({ login: b.phone, password: 'correct horse 1' });
    expect(ok.status).toBe(200);
    expect(ok.body.business.id).toBe(b.businessId);

    const r1 = await request(ctx.app).post('/api/v1/session/refresh').send({ refreshToken: ok.body.refreshToken });
    expect(r1.status).toBe(200);
    // The old refresh token is single-use.
    expect((await request(ctx.app).post('/api/v1/session/refresh').send({ refreshToken: ok.body.refreshToken })).status).toBe(401);

    for (let i = 0; i < 4; i++) expect((await request(ctx.app).post('/api/v1/session').send({ login: b.phone, password: 'nope' })).status).toBe(401);
    expect((await request(ctx.app).post('/api/v1/session').send({ login: b.phone, password: 'nope' })).status).toBe(423);
    expect((await request(ctx.app).post('/api/v1/session').send({ login: b.phone, password: 'correct horse 1' })).status).toBe(423);
  });

  it('resets a forgotten password with a code', async () => {
    const b = await newBusiness(ctx.app);
    await request(ctx.app).post('/api/v1/session/forgot').send({ phone: b.phone }).expect(200);
    const code = lastCodeFor(b.normalized)!;
    const r = await request(ctx.app).post('/api/v1/session/reset').send({ phone: b.phone, code, password: 'brand new pass' });
    expect(r.status).toBe(200);
    expect((await request(ctx.app).post('/api/v1/session').send({ login: b.phone, password: 'brand new pass' })).status).toBe(200);
    // The old refresh token was revoked by the reset.
    expect((await request(ctx.app).post('/api/v1/session/refresh').send({ refreshToken: b.refresh })).status).toBe(401);
  });
});

describe('tills and staff PINs', () => {
  it('registers a till, adds a cashier, signs in with a PIN and locks after 5 wrong PINs', async () => {
    const b = await newBusiness(ctx.app);
    const me = await request(ctx.app).get('/api/v1/me').set(auth(b.token));
    const branchId = me.body.branches[0].id;
    const dev = await request(ctx.app).post('/api/v1/devices').set(auth(b.token)).send({ branchId, name: 'Till 1 · Bar' });
    expect(dev.status).toBe(201);
    expect(dev.body.receiptPrefix).toBe('B1-T1');

    expect((await request(ctx.app).post('/api/v1/staff').set(auth(b.token)).send({ name: 'Grace N', role: 'Cashier', pin: '1234', branchIds: [branchId] })).status).toBe(400);
    const st = await request(ctx.app).post('/api/v1/staff').set(auth(b.token)).send({ name: 'Grace N', role: 'Cashier', pin: '4831', branchIds: [branchId] });
    expect(st.status).toBe(201);

    const T = { 'X-Device-Token': dev.body.deviceToken };
    const list = await request(ctx.app).get('/api/v1/devices/this/staff').set(T);
    expect(list.body.staff.map((s: { name: string }) => s.name)).toEqual(['Grace N']);

    const pin = await request(ctx.app).post('/api/v1/devices/this/pin').set(T).send({ userId: st.body.id, pin: '4831' });
    expect(pin.status).toBe(200);
    const staffMe = await request(ctx.app).get('/api/v1/me').set(auth(pin.body.accessToken));
    expect(staffMe.body.role).toBe('Cashier');
    expect(staffMe.body.permissions).toContain('sell');
    // A cashier can't manage staff or register tills.
    expect((await request(ctx.app).get('/api/v1/staff').set(auth(pin.body.accessToken))).status).toBe(403);
    expect((await request(ctx.app).post('/api/v1/devices').set(auth(pin.body.accessToken)).send({ branchId, name: 'x' })).status).toBe(403);

    for (let i = 0; i < 4; i++) expect((await request(ctx.app).post('/api/v1/devices/this/pin').set(T).send({ userId: st.body.id, pin: '9999' })).status).toBe(401);
    expect((await request(ctx.app).post('/api/v1/devices/this/pin').set(T).send({ userId: st.body.id, pin: '9999' })).status).toBe(423);
    expect((await request(ctx.app).post('/api/v1/devices/this/pin').set(T).send({ userId: st.body.id, pin: '4831' })).status).toBe(423);
    await request(ctx.app).post(`/api/v1/staff/${st.body.id}/unlock`).set(auth(b.token)).expect(204);
    expect((await request(ctx.app).post('/api/v1/devices/this/pin').set(T).send({ userId: st.body.id, pin: '4831' })).status).toBe(200);

    // A blocked till can't be used.
    await request(ctx.app).post(`/api/v1/devices/${dev.body.id}/block`).set(auth(b.token)).expect(204);
    expect((await request(ctx.app).get('/api/v1/devices/this/staff').set(T)).status).toBe(403);

    const log = await request(ctx.app).get('/api/v1/activity').set(auth(b.token));
    const actions = log.body.activity.map((a: { action: string }) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['business.created', 'device.registered', 'staff.added', 'staff.locked', 'staff.unlocked', 'device.blocked']));
  });

  it('enforces the plan\'s till limit', async () => {
    const b = await newBusiness(ctx.app);
    const branchId = (await request(ctx.app).get('/api/v1/me').set(auth(b.token))).body.branches[0].id;
    for (let i = 1; i <= 5; i++) expect((await request(ctx.app).post('/api/v1/devices').set(auth(b.token)).send({ branchId, name: `Till ${i}` })).status).toBe(201);
    const sixth = await request(ctx.app).post('/api/v1/devices').set(auth(b.token)).send({ branchId, name: 'Till 6' });
    expect(sixth.status).toBe(402);
  });
});

describe('isolation between businesses', () => {
  it('one business cannot see or touch another\'s data through the API', async () => {
    const a = await newBusiness(ctx.app, 'Alpha Bar');
    const b = await newBusiness(ctx.app, 'Beta Grill');
    const bMe = await request(ctx.app).get('/api/v1/me').set(auth(b.token));
    const bBranch = bMe.body.branches[0].id;

    // Alpha can't register a till on Beta's branch, add staff to it, or see Beta's staff.
    expect((await request(ctx.app).post('/api/v1/devices').set(auth(a.token)).send({ branchId: bBranch, name: 'sneaky' })).status).toBe(404);
    expect((await request(ctx.app).post('/api/v1/staff').set(auth(a.token)).send({ name: 'Spy S', role: 'Cashier', pin: '4831', branchIds: [bBranch] })).status).toBe(400);
    const aStaff = await request(ctx.app).get('/api/v1/staff').set(auth(a.token));
    expect(aStaff.body.staff.every((s: { name: string }) => !s.name.includes(bMe.body.user.name))).toBe(true);

    // Alpha can't switch into Beta.
    expect((await request(ctx.app).post('/api/v1/session/business').set(auth(a.token)).send({ businessId: b.businessId })).status).toBe(403);
  });

  it('row-level security hides other businesses even from a query with no WHERE clause', async () => {
    const a = await newBusiness(ctx.app, 'Gamma');
    await newBusiness(ctx.app, 'Delta');
    const c = await ctx.db.connect();
    try {
      await c.query('BEGIN');
      // No business set: nothing is visible.
      expect((await c.query('SELECT * FROM businesses')).rowCount).toBe(0);
      expect((await c.query('SELECT * FROM users')).rowCount).toBe(0);
      await c.query("SELECT set_config('app.business_id', $1, true)", [a.businessId]);
      const all = await c.query('SELECT name FROM businesses');
      expect(all.rows).toEqual([{ name: 'Gamma' }]);
      const users = await c.query('SELECT DISTINCT business_id FROM users');
      expect(users.rows.map((r) => r.business_id)).toEqual([a.businessId]);
      // Writing a row for another business is refused.
      await expect(c.query(`INSERT INTO settings (business_id, key, value) VALUES ('00000000-0000-7000-8000-000000000001', 'x', '1')`)).rejects.toThrow(/row-level security/);
      await c.query('ROLLBACK');
      // The activity log can't be rewritten.
      await c.query('BEGIN');
      await c.query("SELECT set_config('app.business_id', $1, true)", [a.businessId]);
      await expect(c.query(`UPDATE activity_log SET action = 'x'`)).rejects.toThrow(/permission denied/);
      await c.query('ROLLBACK');
    } finally {
      c.release();
    }
  });

  it('the app role is not a superuser and cannot bypass row-level security', async () => {
    const r = await ctx.db.query(`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`);
    expect(r.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  });
});
