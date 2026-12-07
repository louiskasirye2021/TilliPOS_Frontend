import { config } from './config.js';
import { createApp } from './app.js';
import { createPool } from './db/pool.js';

const db = createPool(config.databaseUrl);
createApp(db).listen(config.port, () => console.log(`Tilli API on http://localhost:${config.port}/api/v1`));
