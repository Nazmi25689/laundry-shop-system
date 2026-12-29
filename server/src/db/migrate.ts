import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DbClient } from './client.js';
import { hashPassword } from '../utils/crypto.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, '..', '..', 'migrations');

export async function runMigrations(db: DbClient): Promise<void> {
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await db.exec(sql);
  }
}

export async function seedDefaultStaff(db: DbClient, tenantId: string): Promise<void> {
  const existing = await db.query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM staff_users WHERE tenant_id = $1',
    [tenantId],
  );
  if (Number(existing.rows[0]?.count || 0) > 0) {
    return;
  }

  const managerHash = hashPassword('boss123456');
  const clerkHash = hashPassword('clerk123456');

  await db.query(
    `INSERT INTO staff_users (tenant_id, id, username, display_name, password_hash, role, is_active)
     VALUES
       ($1, '22222222-2222-4222-8222-222222222201', 'boss', '店长（演示）', $2, 'MANAGER', TRUE),
       ($1, '22222222-2222-4222-8222-222222222202', 'clerk', '店员小王（演示）', $3, 'CLERK', TRUE)
     ON CONFLICT (tenant_id, username) DO NOTHING`,
    [tenantId, managerHash, clerkHash],
  );
}
