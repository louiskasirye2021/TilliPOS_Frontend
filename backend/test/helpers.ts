import pg from 'pg';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createPool, type Db } from '../src/db/pool.js';
import { migrate } from '../src/db/migrate.js';
import { lastCodeFor } from '../src/lib/sms.js';

process.env.SMS_MODE = 'silent';
const ADMIN = process.env.DATABASE_ADMIN_URL ?? 'postgres://postgres@localhost:5432/postgres';
const DB_NAME = `tilli_test_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;

function url(base: string, db: string, user?: string, pw?: string) {
  const u = new URL(base);
  u.pathname = `/${db}`;
  if (user) { u.username = user; u.password = pw ?? ''; }
  return u.toString();
}

export async function setup() {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${DB_NAME}`);
  await admin.end();
  await migrate({ adminUrl: ADMIN, database: DB_NAME, appPassword: 'tilli_app', log: () => {} });
  // The app connects as tilli_app, exactly like production, so RLS is really tested.
  const db = createPool(url(ADMIN, DB_NAME, 'tilli_app', 'tilli_app'));
  const adminDb = createPool(url(ADMIN, DB_NAME));
  return { db, adminDb, app: createApp(db) };
}

export async function teardown(db: Db, adminDb: Db) {
  await db.end();
  await adminDb.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
  await admin.end();
}

let n = 0;
/** Sign up and verify a business; returns the owner's token. */
export async function newBusiness(app: ReturnType<typeof createApp>, name = 'Test Bar') {
  n += 1;
  const phone = `07${String(70000000 + Math.floor(Math.random() * 9999999) + n).slice(0, 8)}`;
  const s = await request(app).post('/api/v1/signup').send({ businessName: name, kind: 'bar', ownerName: 'Owner ' + n, phone, password: 'correct horse 1' });
  if (s.status !== 201) throw new Error(JSON.stringify(s.body));
  const code = lastCodeFor(s.body.phone)!;
  const v = await request(app).post('/api/v1/signup/verify-phone').send({ phone, code });
  if (v.status !== 200) throw new Error(JSON.stringify(v.body));
  return { phone, normalized: s.body.phone as string, businessId: s.body.businessId as string, token: v.body.accessToken as string, refresh: v.body.refreshToken as string };
}
