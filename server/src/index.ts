import { loadConfig } from './config.js';
import { createDbClient } from './db/client.js';
import { runMigrations, seedDefaultStaff } from './db/migrate.js';
import { seedDemoOrders } from './db/seedDemo.js';
import { createApp } from './app.js';

async function main() {
  const config = loadConfig();
  const db = await createDbClient({
    databaseUrl: config.databaseUrl,
    pgliteDataDir: config.pgliteDataDir,
  });

  await runMigrations(db);
  await seedDefaultStaff(db, config.defaultTenantId);

  if (String(process.env.AUTO_SEED_DEMO || '').toLowerCase() === 'true') {
    await seedDemoOrders(db, config);
  }

  const { app } = createApp({ db, config });
  app.listen(config.port, () => {
    console.log(
      `[laundry-server] listening on http://localhost:${config.port} (db=${db.driver}, tenant=${config.defaultTenantId})`,
    );
    console.log('[laundry-server] demo accounts: boss/boss123456 (MANAGER), clerk/clerk123456 (CLERK)');
  });
}

main().catch((err) => {
  console.error('[laundry-server] startup failed:', err);
  process.exit(1);
});
