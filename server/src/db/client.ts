import fs from 'node:fs';
import { Pool, type PoolClient } from 'pg';
import { PGlite } from '@electric-sql/pglite';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbExecutor {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

export interface DbClient extends DbExecutor {
  exec(sql: string): Promise<void>;
  withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  readonly driver: 'pg' | 'pglite';
}

export interface CreateDbOptions {
  databaseUrl?: string;
  pgliteDataDir?: string; // pass 'memory://' for in-memory test DB
}

export async function createDbClient(options: CreateDbOptions): Promise<DbClient> {
  if (options.databaseUrl && /^postgres(ql)?:\/\//i.test(options.databaseUrl)) {
    const pool = new Pool({ connectionString: options.databaseUrl });
    return {
      driver: 'pg',
      async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
        const res = await pool.query(sql, params);
        return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
      },
      async exec(sql: string) {
        await pool.query(sql);
      },
      async withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
        const client: PoolClient = await pool.connect();
        try {
          await client.query('BEGIN');
          const tx: DbExecutor = {
            async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
              const res = await client.query(sql, params);
              return { rows: res.rows as R[], rowCount: res.rowCount ?? res.rows.length };
            },
          };
          const result = await fn(tx);
          await client.query('COMMIT');
          return result;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      },
      async close() {
        await pool.end();
      },
    };
  }

  const dataDir = options.pgliteDataDir || 'memory://';
  if (dataDir !== 'memory://') {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const pglite = dataDir === 'memory://' ? new PGlite() : new PGlite(dataDir);
  await pglite.waitReady;

  // Serialize transactions on single-connection PGlite to guarantee clean isolation
  let txQueue: Promise<unknown> = Promise.resolve();

  const runExclusive = <T>(work: () => Promise<T>): Promise<T> => {
    const next = txQueue.then(work, work);
    txQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  return {
    driver: 'pglite',
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
      return runExclusive(async () => {
        const res = await pglite.query<T>(sql, params);
        return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
      });
    },
    async exec(sql: string) {
      await runExclusive(async () => {
        await pglite.exec(sql);
      });
    },
    async withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      return runExclusive(async () => {
        await pglite.exec('BEGIN');
        const tx: DbExecutor = {
          async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
            const res = await pglite.query<R>(sql, params);
            return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
          },
        };
        try {
          const result = await fn(tx);
          await pglite.exec('COMMIT');
          return result;
        } catch (err) {
          try {
            await pglite.exec('ROLLBACK');
          } catch {
            // ignore rollback error when already aborted
          }
          throw err;
        }
      });
    },
    async close() {
      await pglite.close();
    },
  };
}
