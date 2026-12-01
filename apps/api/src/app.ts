import express from 'express';
import type { Db } from './db/pool.js';
import { errorHandler, HttpError } from './lib/errors.js';
import { deviceRoutes } from './routes/devices.js';
import { meRoutes } from './routes/me.js';
import { menuRoutes } from './routes/menu.js';
import { serviceRoutes } from './routes/service.js';
import { setupRoutes } from './routes/setup.js';
import { sessionRoutes } from './routes/session.js';
import { signupRoutes } from './routes/signup.js';

export function createApp(db: Db) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use((req, res, next) => {
    const origin = process.env.WEB_ORIGIN ?? 'http://localhost:5173';
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Token');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });

  app.get('/api/v1/health', async (_req, res) => {
    await db.query('SELECT 1');
    res.json({ ok: true });
  });
  app.use('/api/v1/signup', signupRoutes(db));
  app.use('/api/v1/session', sessionRoutes(db));
  app.use('/api/v1/devices', deviceRoutes(db));
  app.use('/api/v1', menuRoutes(db));
  app.use('/api/v1', serviceRoutes(db));
  app.use('/api/v1', setupRoutes(db));
  app.use('/api/v1', meRoutes(db));
  app.use((_req, _res, next) => next(new HttpError(404, 'Not found', 'not_found')));
  app.use(errorHandler);
  return app;
}
