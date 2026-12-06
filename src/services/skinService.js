'use strict';

const usePostgres = process.env.NODE_ENV === 'production' || Boolean(process.env.DATABASE_URL);

if (usePostgres) {
  const { getDatabasePool, closeDatabasePool } = require('../db/pool');
  const { createPostgresSkinService } = require('./postgresSkinService');
  const postgresService = createPostgresSkinService(getDatabasePool);
  module.exports = {
    ...postgresService,
    backend: 'postgresql',
    close: closeDatabasePool,
  };
} else {
  const jsonService = require('./jsonSkinService');
  module.exports = {
    ...jsonService,
    backend: 'json',
    async initialize() {},
    async health() {
      return { status: 'ok', backend: 'json' };
    },
    async close() {},
  };
}
