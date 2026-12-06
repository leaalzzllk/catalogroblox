'use strict';

const { Pool } = require('pg');

const NETWORK_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'ETIMEDOUT',
  '57P01',
  '57P02',
  '57P03',
  '53300',
]);

function readIntegerEnv(name, defaultValue, maximum) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return defaultValue;

  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new Error(`${name} must be an integer between 1 and ${maximum}.`);
  }
  return parsed;
}

function createDatabaseError(error) {
  const databaseCode = typeof error.code === 'string' ? error.code : undefined;
  const unavailable = NETWORK_ERROR_CODES.has(databaseCode);
  const wrapped = new Error(unavailable
    ? 'Banco de dados temporariamente indisponivel.'
    : 'Falha ao processar dados no banco.');
  wrapped.status = unavailable ? 503 : 500;
  wrapped.code = unavailable ? 'DATABASE_UNAVAILABLE' : 'DATABASE_ERROR';
  if (databaseCode) wrapped.databaseCode = databaseCode;
  return wrapped;
}

function createDatabasePool(options = {}) {
  const connectionString = options.connectionString === undefined
    ? process.env.DATABASE_URL
    : options.connectionString;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required for PostgreSQL storage.');
  }
  if (!/^postgres(?:ql)?:\/\//i.test(connectionString)) {
    throw new Error('DATABASE_URL must use the postgres:// or postgresql:// scheme.');
  }

  const pool = new Pool({
    connectionString,
    max: options.max || readIntegerEnv('DATABASE_POOL_MAX', 10, 50),
    connectionTimeoutMillis: options.connectionTimeoutMillis
      || readIntegerEnv('DATABASE_CONNECTION_TIMEOUT_MS', 5000, 120000),
    idleTimeoutMillis: options.idleTimeoutMillis
      || readIntegerEnv('DATABASE_IDLE_TIMEOUT_MS', 10000, 120000),
  });

  pool.on('error', (error) => {
    const code = typeof error.code === 'string' ? error.code : 'unknown';
    console.error(`[postgres] idle connection error (${code})`);
  });

  async function query(text, values) {
    try {
      return await pool.query(text, values);
    } catch (error) {
      throw createDatabaseError(error);
    }
  }

  async function transaction(callback) {
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const result = await callback(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      if (client) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          const code = typeof rollbackError.code === 'string' ? rollbackError.code : 'unknown';
          console.error(`[postgres] transaction rollback failed (${code})`);
        }
      }
      throw createDatabaseError(error);
    } finally {
      if (client) client.release();
    }
  }

  return {
    query,
    transaction,
    async ping() {
      await query('SELECT 1');
      return true;
    },
    async close() {
      await pool.end();
    },
  };
}

let sharedPool;

function getDatabasePool() {
  if (!sharedPool) sharedPool = createDatabasePool();
  return sharedPool;
}

async function closeDatabasePool() {
  if (!sharedPool) return;
  const pool = sharedPool;
  sharedPool = undefined;
  await pool.close();
}

module.exports = {
  createDatabasePool,
  getDatabasePool,
  closeDatabasePool,
};
