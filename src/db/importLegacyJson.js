'use strict';

const fs = require('fs');
const path = require('path');
const { getDatabasePool } = require('./pool');

const DEFAULT_SOURCE = path.resolve(__dirname, '..', '..', 'data', 'skins.json');
const COLLECTIONS = ['skins', 'claims', 'purchases', 'avatarStates', 'outfits'];
const DEFAULT_PLAYER_STATE = { claims: [], purchases: [], avatarState: null };

function assertLegacyStore(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Legacy JSON must contain a top-level object.');
  }
  for (const collection of COLLECTIONS) {
    if (value[collection] !== undefined && !Array.isArray(value[collection])) {
      throw new Error(`Legacy JSON collection "${collection}" must be an array.`);
    }
  }
}

function makeReport() {
  const report = { players: { inserted: 0, ignored: 0, failed: 0 }, collections: {} };
  for (const collection of COLLECTIONS) {
    report.collections[collection] = { inserted: 0, ignored: 0, failed: 0 };
  }
  report.failures = [];
  return report;
}

function safeFailureCode(error) {
  return typeof error.code === 'string' ? error.code : 'IMPORT_RECORD_FAILED';
}

function recordError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

async function runRecord(client, report, collection, index, action) {
  await client.query('SAVEPOINT legacy_import_record');
  try {
    const inserted = await action();
    await client.query('RELEASE SAVEPOINT legacy_import_record');
    report.collections[collection][inserted ? 'inserted' : 'ignored'] += 1;
  } catch (error) {
    await client.query('ROLLBACK TO SAVEPOINT legacy_import_record');
    await client.query('RELEASE SAVEPOINT legacy_import_record');
    report.collections[collection].failed += 1;
    report.failures.push({ collection, index, code: safeFailureCode(error) });
  }
}

function collectUserIds(store) {
  const ids = new Set();
  for (const collection of ['claims', 'purchases', 'avatarStates', 'outfits']) {
    for (const entry of store[collection] || []) {
      if (entry && entry.userId !== undefined && entry.userId !== null) {
        const userId = String(entry.userId).trim();
        if (userId) ids.add(userId);
      }
    }
  }
  return ids;
}

async function insertPlayers(client, store, report) {
  for (const userId of collectUserIds(store)) {
    await client.query('SAVEPOINT legacy_import_player');
    try {
      const result = await client.query(
        'INSERT INTO players (roblox_user_id) VALUES ($1) ON CONFLICT (roblox_user_id) DO NOTHING RETURNING roblox_user_id',
        [userId],
      );
      await client.query('RELEASE SAVEPOINT legacy_import_player');
      report.players[result.rowCount ? 'inserted' : 'ignored'] += 1;
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT legacy_import_player');
      await client.query('RELEASE SAVEPOINT legacy_import_player');
      report.players.failed += 1;
      report.failures.push({ collection: 'players', index: report.players.inserted + report.players.ignored + report.players.failed - 1, code: safeFailureCode(error) });
    }
  }
}

async function mergePlayerArray(client, userId, field, entry, uniqueKey) {
  if (!userId) throw new Error('PLAYER_ID_MISSING');
  const playerResult = await client.query(
    'SELECT state FROM players WHERE roblox_user_id = $1 FOR UPDATE',
    [userId],
  );
  if (!playerResult.rowCount) throw new Error('PLAYER_NOT_FOUND');
  const state = playerResult.rows[0].state || { ...DEFAULT_PLAYER_STATE };
  const entries = Array.isArray(state[field]) ? state[field] : [];
  const duplicate = entries.some((existing) => uniqueKey(existing) === uniqueKey(entry));
  if (duplicate) return false;
  entries.push(entry);
  state[field] = entries;
  await client.query(
    'UPDATE players SET state = $2::jsonb, updated_at = NOW() WHERE roblox_user_id = $1',
    [userId, JSON.stringify(state)],
  );
  return true;
}

function validDate(value) {
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function importLegacyStore(store, database = getDatabasePool()) {
  assertLegacyStore(store);
  const report = makeReport();

  await database.transaction(async (client) => {
    await insertPlayers(client, store, report);

    for (const [index, skin] of (store.skins || []).entries()) {
      await runRecord(client, report, 'skins', index, async () => {
        if (!skin || typeof skin !== 'object' || Array.isArray(skin) || !String(skin.code || '').trim()) {
          throw recordError('SKIN_RECORD_INVALID');
        }
        const result = await client.query(
          'INSERT INTO skins (code, name, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (code) DO NOTHING RETURNING code',
          [String(skin.code).trim().toUpperCase(), String(skin.name || 'Skin sem nome'), JSON.stringify(skin)],
        );
        return result.rowCount > 0;
      });
    }

    for (const [index, claim] of (store.claims || []).entries()) {
      await runRecord(client, report, 'claims', index, async () => {
        if (!claim || typeof claim !== 'object' || !claim.code || !claim.userId) {
          throw recordError('CLAIM_RECORD_INVALID');
        }
        const userId = String(claim.userId).trim();
        return mergePlayerArray(client, userId, 'claims', claim, (entry) => `${entry.code}:${entry.userId}`);
      });
    }

    for (const [index, purchase] of (store.purchases || []).entries()) {
      await runRecord(client, report, 'purchases', index, async () => {
        if (!purchase || typeof purchase !== 'object' || !purchase.code || !purchase.userId) {
          throw recordError('PURCHASE_RECORD_INVALID');
        }
        const userId = String(purchase.userId).trim();
        return mergePlayerArray(client, userId, 'purchases', purchase, (entry) => `${entry.code}:${entry.userId}`);
      });
    }

    for (const [index, avatarState] of (store.avatarStates || []).entries()) {
      await runRecord(client, report, 'avatarStates', index, async () => {
        if (!avatarState || typeof avatarState !== 'object' || !avatarState.userId) {
          throw recordError('AVATAR_STATE_INVALID');
        }
        const userId = String(avatarState.userId).trim();
        const playerResult = await client.query(
          'SELECT state FROM players WHERE roblox_user_id = $1 FOR UPDATE',
          [userId],
        );
        if (!playerResult.rowCount) throw new Error('PLAYER_NOT_FOUND');
        const state = playerResult.rows[0].state || { ...DEFAULT_PLAYER_STATE };
        if (state.avatarState) return false;
        state.avatarState = avatarState;
        await client.query(
          'UPDATE players SET state = $2::jsonb, updated_at = NOW() WHERE roblox_user_id = $1',
          [userId, JSON.stringify(state)],
        );
        return true;
      });
    }

    for (const [index, outfit] of (store.outfits || []).entries()) {
      await runRecord(client, report, 'outfits', index, async () => {
        if (!outfit || typeof outfit !== 'object' || Array.isArray(outfit)
          || !outfit.id || !outfit.userId || !outfit.shareCode
          || (outfit.items !== undefined && !Array.isArray(outfit.items))
          || (outfit.favorites !== undefined && !Array.isArray(outfit.favorites))) {
          throw recordError('OUTFIT_RECORD_INVALID');
        }
        const userId = String(outfit.userId).trim();
        const playerResult = await client.query(
          'SELECT 1 FROM players WHERE roblox_user_id = $1',
          [userId],
        );
        if (!playerResult.rowCount) throw new Error('PLAYER_NOT_FOUND');
        const extraData = { ...outfit };
        for (const key of ['id', 'userId', 'name', 'shareCode', 'items', 'favorites', 'createdAt', 'updatedAt']) {
          delete extraData[key];
        }
        const result = await client.query(
          `INSERT INTO outfits
            (id, owner_id, name, share_code, items, favorites, extra_data, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb,
             COALESCE($8::timestamptz, NOW()), COALESCE($9::timestamptz, NOW()))
           ON CONFLICT DO NOTHING
           RETURNING id`,
          [
            String(outfit.id),
            userId,
            String(outfit.name || 'Outfit sem nome'),
            String(outfit.shareCode).trim().toUpperCase(),
            JSON.stringify(Array.isArray(outfit.items) ? outfit.items : []),
            JSON.stringify(Array.isArray(outfit.favorites) ? outfit.favorites : []),
            JSON.stringify(extraData),
            validDate(outfit.createdAt),
            validDate(outfit.updatedAt),
          ],
        );
        return result.rowCount > 0;
      });
    }
  });

  report.total = {
    inserted: report.players.inserted + Object.values(report.collections).reduce((sum, value) => sum + value.inserted, 0),
    ignored: report.players.ignored + Object.values(report.collections).reduce((sum, value) => sum + value.ignored, 0),
    failed: report.players.failed + Object.values(report.collections).reduce((sum, value) => sum + value.failed, 0),
  };
  return report;
}

async function importLegacyFile(filePath = DEFAULT_SOURCE, database = getDatabasePool()) {
  const raw = fs.readFileSync(filePath, 'utf8');
  let store;
  try {
    store = JSON.parse(raw);
  } catch (error) {
    throw new Error('Legacy skins JSON is invalid; the source file was not modified.');
  }
  return importLegacyStore(store, database);
}

if (require.main === module) {
  require('dotenv').config();
  importLegacyFile(process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_SOURCE)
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

module.exports = { importLegacyStore, importLegacyFile };
