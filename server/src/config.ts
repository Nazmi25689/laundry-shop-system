import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');

dotenv.config({ path: path.join(repoRoot, '.env') });

export interface AppConfig {
  port: number;
  nodeEnv: string;
  timezone: string;
  defaultTenantId: string;
  hmacSecret: string;
  databaseUrl: string;
  pgliteDataDir: string;
  photoStorageDir: string;
  aiApiUrl: string;
  aiApiKey: string;
  aiModel: string;
  singleOwnerMode: boolean;
  nowProvider: () => Date;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const defaultPhotoDir = path.resolve(repoRoot, process.env.PHOTO_STORAGE_DIR || './data/photos');
  const defaultPgliteDir = path.resolve(repoRoot, process.env.PGLITE_DATA_DIR || './data/pglite');

  return {
    port: Number(process.env.PORT || 3001),
    nodeEnv: process.env.NODE_ENV || 'development',
    timezone: process.env.APP_TIMEZONE || 'Asia/Shanghai',
    defaultTenantId: process.env.DEFAULT_TENANT_ID || '11111111-1111-4111-8111-111111111111',
    hmacSecret: process.env.APP_HMAC_SECRET || 'dev-change-this-secret-in-production-32chars',
    databaseUrl: process.env.DATABASE_URL || '',
    pgliteDataDir: defaultPgliteDir,
    photoStorageDir: defaultPhotoDir,
    aiApiUrl: process.env.AI_API_URL || '',
    aiApiKey: process.env.AI_API_KEY || '',
    aiModel: process.env.AI_MODEL || '',
    singleOwnerMode: String(process.env.SINGLE_OWNER_MODE ?? 'true').toLowerCase() !== 'false',
    nowProvider: () => new Date(),
    ...overrides,
  };
}
