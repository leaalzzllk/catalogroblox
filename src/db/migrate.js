'use strict';

const fs = require('fs');
const path = require('path');
const { getDatabasePool } = require('./pool');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

function readMigrations() {
  return fs.readdirSync(MIGRATIONS_DIR)
    .filter((name) => /^\d+_.+\.sql$/.test(name))
    .sort()
    .map((name) => ({
      version: Number(name.split('_', 1)[0]),
      name,
      sql: fs.readFileSync(path.join(MIGRATIONS_DIR, name), 'utf8'),
    }));
}

async function runMigrations(database = getDatabasePool()) {
  const migrations = readMigrations();
  await database.transaction(async (client) => {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await client.query('SELECT pg_advisory_xact_lock($1)', [734921]);

    const appliedResult = await client.query('SELECT version FROM schema_migrations');
    const appliedVersions = new Set(appliedResult.rows.map((row) => Number(row.version)));

    for (const migration of migrations) {
      if (appliedVersions.has(migration.version)) continue;
      await client.query(migration.sql);
      await client.query(
        'INSERT INTO schema_migrations (version, name) VALUES ($1, $2)',
        [migration.version, migration.name],
      );
    }
  });

  const result = await database.query('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations');
  return Number(result.rows[0].version);
}

async function assertMigrationsCurrent(database = getDatabasePool()) {
  const table = await database.query(
    "SELECT to_regclass('public.schema_migrations') IS NOT NULL AS exists",
  );
  if (!table.rows[0].exists) {
    throw new Error('PostgreSQL schema is not migrated. Run npm run db:migrate before starting the service.');
  }
  const result = await database.query('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations');
  const currentVersion = Number(result.rows[0].version);
  const latestVersion = readMigrations().reduce((latest, migration) => Math.max(latest, migration.version), 0);
  if (currentVersion < latestVersion) {
    throw new Error('PostgreSQL schema is not migrated. Run npm run db:migrate before starting the service.');
  }
  return currentVersion;
}

if (require.main === module) {
  require('dotenv').config();
  runMigrations()
    .then((version) => {
      console.log(`PostgreSQL migrations applied; schema version ${version}.`);
    })
    .then(() => getDatabasePool().close())
    .catch(async (error) => {
      console.error(error.message);
      process.exitCode = 1;
      try {
        await getDatabasePool().close();
      } catch (closeError) {
        console.error('Could not close the PostgreSQL pool cleanly.');
      }
    });
}

module.exports = { runMigrations, assertMigrationsCurrent };
