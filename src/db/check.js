'use strict';

const { getDatabasePool } = require('./pool');
const { assertMigrationsCurrent } = require('./migrate');

async function checkDatabase() {
  const database = getDatabasePool();
  await database.ping();
  const version = await assertMigrationsCurrent(database);
  console.log(`PostgreSQL connection OK; schema version ${version}.`);
}

if (require.main === module) {
  require('dotenv').config();
  checkDatabase()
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

module.exports = { checkDatabase };
