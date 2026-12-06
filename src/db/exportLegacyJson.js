'use strict';

const fs = require('fs');
const path = require('path');
const { getDatabasePool } = require('./pool');

async function exportLegacyStore(database = getDatabasePool()) {
  const [skinsResult, playersResult, outfitsResult] = await Promise.all([
    database.query('SELECT data FROM skins ORDER BY created_at ASC'),
    database.query('SELECT roblox_user_id, state FROM players ORDER BY roblox_user_id ASC'),
    database.query('SELECT * FROM outfits ORDER BY created_at ASC'),
  ]);
  const claims = [];
  const purchases = [];
  const avatarStates = [];
  for (const player of playersResult.rows) {
    const state = player.state || {};
    for (const claim of Array.isArray(state.claims) ? state.claims : []) {
      claims.push(claim);
    }
    for (const purchase of Array.isArray(state.purchases) ? state.purchases : []) {
      purchases.push(purchase);
    }
    if (state.avatarState) avatarStates.push(state.avatarState);
  }

  const outfits = outfitsResult.rows.map((row) => ({
    ...row.extra_data,
    id: row.id,
    name: row.name,
    userId: row.owner_id,
    shareCode: row.share_code,
    items: row.items,
    favorites: row.favorites,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  }));
  return {
    skins: skinsResult.rows.map((row) => row.data),
    claims,
    purchases,
    avatarStates,
    outfits,
  };
}

async function writeLegacyExport(outputPath, database = getDatabasePool()) {
  if (!outputPath) {
    throw new Error('Provide an output file path; the source data/skins.json is never overwritten.');
  }
  const resolvedPath = path.resolve(outputPath);
  const store = await exportLegacyStore(database);
  fs.writeFileSync(resolvedPath, `${JSON.stringify(store, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  return {
    path: resolvedPath,
    skins: store.skins.length,
    claims: store.claims.length,
    purchases: store.purchases.length,
    avatarStates: store.avatarStates.length,
    outfits: store.outfits.length,
  };
}

if (require.main === module) {
  require('dotenv').config();
  writeLegacyExport(process.argv[2])
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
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

module.exports = { exportLegacyStore, writeLegacyExport };
