// src/scripts/initDatabase.js
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createConnection } from 'mariadb';
import { config } from '../config.js';
import { rootLogger } from '../utils/Logger.js';

const log = rootLogger.child('db:init');

/**
 * Apply `schema.sql` against the configured MariaDB instance.
 * Statements are split on `;` and executed sequentially.
 */
async function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const sqlPath = join(here, '..', '..', 'schema.sql');
  const raw = await readFile(sqlPath, 'utf8');
  const statements = raw
    .split(/;\s*[\r\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith('--'));

  const conn = await createConnection({
    host: config.database.host,
    port: config.database.port,
    user: config.database.user,
    password: config.database.password,
    multipleStatements: true,
  });

  try {
    for (const stmt of statements) {
      await conn.query(stmt);
    }
    log.info(`Applied ${statements.length} statements from schema.sql`);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  log.fatal('Schema init failed', err);
  process.exit(1);
});
