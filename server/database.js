import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import postgres from 'postgres';

const schema = [
  `CREATE TABLE IF NOT EXISTS books (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, author TEXT NOT NULL, subject TEXT NOT NULL,
    semester INTEGER NOT NULL CHECK (semester BETWEEN 1 AND 8), description TEXT NOT NULL,
    color TEXT NOT NULL, created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS chapters (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id), title TEXT NOT NULL,
    object_key TEXT NOT NULL UNIQUE, created_at BIGINT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS chapters_by_book ON chapters(book_id, created_at)',
  'CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, role TEXT NOT NULL, expires_at BIGINT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS sessions_by_expiration ON sessions(expires_at)',
];

const hostedSchema = [
  `CREATE TABLE IF NOT EXISTS cu_login_limits (
    ip TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS cu_upload_parts (
    upload_id TEXT NOT NULL, part INTEGER NOT NULL, owner TEXT NOT NULL, book_id TEXT NOT NULL,
    payload BYTEA NOT NULL, expires_at BIGINT NOT NULL, PRIMARY KEY (upload_id, part)
  )`,
  'CREATE INDEX IF NOT EXISTS cu_upload_parts_expiration ON cu_upload_parts(expires_at)',
];

export async function openDatabase({ dataDir, serverless, connection }) {
  if (connection) {
    const sql = postgres(connection, {
      max: 3,
      prepare: false,
      idle_timeout: 20,
      connect_timeout: 8,
      ...(serverless ? { ssl: { rejectUnauthorized: true } } : {}),
    });
    try {
      await sql.begin(async tx => {
        await tx`SELECT pg_advisory_xact_lock(2140833014)`;
        for (const statement of [...schema, ...hostedSchema]) await tx.unsafe(statement);
      });
    } catch (error) {
      await sql.end({ timeout: 1 });
      throw error;
    }
    return {
      hosted: true,
      query(statement, ...values) {
        let position = 0;
        return sql.unsafe(statement.replaceAll('?', () => `$${++position}`), values);
      },
      close: () => sql.end({ timeout: 5 }),
    };
  }

  if (serverless) throw new Error('Connect a managed Postgres database and set DATABASE_URL or POSTGRES_URL.');
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(resolve(dataDir, 'library.sqlite'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  for (const statement of schema) db.exec(statement);
  const statements = new Map();
  return {
    hosted: false,
    query(statement, ...values) {
      if (!statements.has(statement)) statements.set(statement, db.prepare(statement));
      const prepared = statements.get(statement);
      return statement.startsWith('SELECT') ? prepared.all(...values) : prepared.run(...values);
    },
    close: () => db.close(),
  };
}

export function postgresLoginLimits(db) {
  let windowMs;
  return {
    init(options) { windowMs = options.windowMs; },
    async increment(ip) {
      const now = Date.now();
      const [row] = await db.query(`
        INSERT INTO cu_login_limits VALUES (?, 1, ?)
        ON CONFLICT (ip) DO UPDATE SET
          hits = CASE WHEN cu_login_limits.expires_at <= ? THEN 1 ELSE cu_login_limits.hits + 1 END,
          expires_at = CASE WHEN cu_login_limits.expires_at <= ? THEN excluded.expires_at ELSE cu_login_limits.expires_at END
        RETURNING hits, expires_at
      `, ip, now + windowMs, now, now);
      return { totalHits: row.hits, resetTime: new Date(Number(row.expires_at)) };
    },
    async decrement(ip) {
      await db.query('UPDATE cu_login_limits SET hits = GREATEST(0, hits - 1) WHERE ip = ?', ip);
    },
    async resetKey(ip) {
      await db.query('DELETE FROM cu_login_limits WHERE ip = ?', ip);
    },
  };
}
