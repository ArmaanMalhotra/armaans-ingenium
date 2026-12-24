import fs from 'node:fs';
// `npm run seed`: put demo data into the configured database.
import path from 'node:path';
import { config } from './config.ts';
import { openPglite, type Db } from './db.ts';
import { openPostgres } from './db-pg.ts';
import { lockDataDir } from './lock.ts';
import { nodePlatform } from './platform-node.ts';
import { setPlatform } from './platform.ts';
import { seedDemo } from './seed.ts';

setPlatform(nodePlatform);
fs.mkdirSync(path.resolve(config.dataDir), { recursive: true });
if (!config.databaseUrl)
  await lockDataDir(path.resolve(config.dataDir)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
const db: Db = config.databaseUrl ? await openPostgres(config.databaseUrl) : await openPglite(path.resolve(config.dataDir, 'db'));
await seedDemo(db);
await db.close();
