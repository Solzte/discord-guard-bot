// src/scripts/initDatabase.js
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createConnection } from 'mariadb';
import { config } from '../config.js';
import { rootLogger } from '../utils/Logger.js';

const log = rootLogger.child('db:init');

/**
 * Pterodactyl / shared hosting often gives a single database; CREATE DATABASE / USE may be forbidden.
 * We skip those statements and run only table DDL. Connection opens with config.database.database.
 */
function isSchemaOwnershipStatement(sql) {
  const s = sql.trim();
  return /^\s*CREATE\s+DATABASE\b/i.test(s) || /^\s*USE\s+/i.test(s);
}

/**
 * Split raw schema text into DDL chunks. Older code used `/;\s+[\r\n]+/` but in JS `\s`
 * also matches newlines, so the pattern never split correctly (`Applied 0 statements`).
 *
 * We strip full-line `--` comments first so semicolons inside comments (e.g. "settings; bypasses")
 * do not break statements. Our schema has no semicolons inside string literals; safe for this file.
 */
function splitSchemaStatements(raw) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const withoutLineComments = lines
    .filter((ln) => !ln.trim().startsWith('--'))
    .join('\n');

  /** @type {string[]} */
  const out = [];
  for (const chunk of withoutLineComments.split(';')) {
    const body = chunk
      .split('\n')
      .map((ln) => ln.trim())
      .filter((ln) => ln.length > 0)
      .join('\n')
      .trim();
    if (body.length === 0) continue;
    if (isSchemaOwnershipStatement(body)) continue;
    out.push(body);
  }
  return out;
}

/**
 * Apply `schema.sql` against the configured MariaDB instance.
 * Statements are split on `;` and executed sequentially.
 */
async function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const sqlPath = join(here, '..', '..', 'schema.sql');
  const raw = await readFile(sqlPath, 'utf8');
  const statements = splitSchemaStatements(raw);

  if (statements.length === 0) {
    log.fatal(
      'No table DDL could be extracted from schema.sql (0 statements). '
        + 'Check the file is present and splitting logic still matches.',
      new Error('no statements parsed'),
    );
    process.exit(1);
  }

  const dbOpts = {
    host: config.database.host,
    port: config.database.port,
    user: config.database.user,
    password: config.database.password,
    database: config.database.database,
    multipleStatements: true,
    connectTimeout: 15_000,
  };

  log.info('Connecting to MariaDB...', {
    host: dbOpts.host,
    port: dbOpts.port,
    user: dbOpts.user,
    database: dbOpts.database,
  });

  let conn;
  try {
    conn = await createConnection(dbOpts);
  } catch (err) {
    log.fatal(
      'Could not connect to the database. Check host/port, DB_USER/DB_PASSWORD, and '
        + 'on Pterodactyl/hosting verify **DB_NAME** matches the database assigned to the user. '
        + 'For a brand-new local install you may need to create the `guardbot` schema first.',
      err,
    );
    process.exit(1);
  }

  try {
    for (const stmt of statements) {
      await conn.query(stmt);
    }
    log.info(`Applied ${statements.length} table statement(s) from schema.sql (skipped CREATE DATABASE / USE)`);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  log.fatal('Schema init failed', err);
  process.exit(1);
});
