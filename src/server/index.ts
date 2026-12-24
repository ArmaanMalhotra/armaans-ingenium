// Server entry point: `npm start` (or `npm run dev`).
import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from './app.ts';
import { config } from './config.ts';
import { openPglite, type Db } from './db.ts';
import { openPostgres } from './db-pg.ts';
import { siteDay } from './equipment.ts';
import { lockDataDir } from './lock.ts';
import { nodePlatform, pgliteDir, scheduleBackups } from './platform-node.ts';
import { setPlatform } from './platform.ts';
import { seedDemo } from './seed.ts';
import { startSimulator } from './simulator.ts';

setPlatform(nodePlatform);
function refuse(e: Error): never {
  console.error(e.message);
  process.exit(1);
}
if (config.pdfFont && !fs.existsSync(config.pdfFont)) refuse(new Error(`PDF_FONT: ${config.pdfFont} does not exist.`));
try {
  siteDay();
} catch {
  refuse(new Error(`TIME_ZONE: "${config.timeZone}" is not a time zone. Use a name like America/Los_Angeles or Europe/Berlin.`));
}
fs.mkdirSync(path.resolve(config.dataDir), { recursive: true });
if (!config.databaseUrl) await lockDataDir(path.resolve(config.dataDir)).catch(refuse);
const db: Db = config.databaseUrl ? await openPostgres(config.databaseUrl) : await openPglite(pgliteDir());
if (config.seedDemo) await seedDemo(db, { quiet: false });
if (process.env.SIM_TELEMETRY === 'true') startSimulator();

const app = createApp(db);
if (fs.existsSync(config.webDir)) {
  const root = path.relative(process.cwd(), config.webDir) || '.';
  const indexHtml = fs.readFileSync(path.join(config.webDir, 'index.html'), 'utf8');
  app.use('/*', serveStatic({ root }));
  app.get('*', (c) => c.html(indexHtml));
}
scheduleBackups(db);

const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`${config.appName} listening on http://localhost:${info.port}  (database: ${db.kind === 'pglite' ? pgliteDir() : 'PostgreSQL server'})`);
});

server.on('error', async (e: NodeJS.ErrnoException) => {
  await db.close(); // leave the database clean before giving up
  refuse(e.code === 'EADDRINUSE' ? new Error(`Port ${config.port} is already in use. Set PORT to another number.`) : e);
});

const shutdown = async () => {
  server.close();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
