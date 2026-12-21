import pg from 'pg';
import { mkdir } from 'node:fs/promises';

pg.types.setTypeParser(1082, (value) => value);
export async function connect({ url, dataDir }) {
  if (url) {
    const pool = new pg.Pool({
      connectionString: url,
      max: Number(process.env.PGPOOL_MAX || 12),
      connectionTimeoutMillis: 5000,
      statement_timeout: 15000,
    });
    pool.on('error', (error) => console.error('Postgres connection error', error.code));
    return {
      db: pool,
      sql: (sql) => pool.query(sql),
      close: () => pool.end(),
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const result = await fn(client);
          await client.query('COMMIT');
          return result;
        } catch (e) {
          await client.query('ROLLBACK');
          throw e;
        } finally {
          client.release();
        }
      },
    };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  if (dataDir) await mkdir(dataDir, { recursive: true });
  const local = new PGlite(dataDir);
  const wrap = (client) => ({
    async query(sql, params = []) {
      const r = await client.query(sql, params, { parsers: { 1082: (value) => value } });
      return { ...r, rowCount: r.rows.length || r.affectedRows };
    },
  });
  return {
    db: wrap(local),
    listen: (topic, cb) => local.listen(topic, cb),
    sql: (sql) => local.exec(sql),
    close: () => local.close(),
    tx: (fn) => local.transaction((client) => fn(wrap(client))),
  };
}
