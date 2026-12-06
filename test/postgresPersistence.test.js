'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { PGlite } = require('@electric-sql/pglite');
const { PGLiteSocketServer } = require('@electric-sql/pglite-socket');
const { createDatabasePool } = require('../src/db/pool');
const { runMigrations, assertMigrationsCurrent } = require('../src/db/migrate');
const { importLegacyStore, importLegacyFile } = require('../src/db/importLegacyJson');
const { writeLegacyExport } = require('../src/db/exportLegacyJson');
const { createPostgresSkinService } = require('../src/services/postgresSkinService');

test('PostgreSQL storage, migration, ownership and recovery', async (t) => {
  const pglite = new PGlite();
  const server = new PGLiteSocketServer({
    db: pglite,
    port: 0,
    host: '127.0.0.1',
    maxConnections: 10,
  });
  let database;
  const connectionString = () => `postgres://postgres:postgres@${server.getServerConn()}/postgres`;

  try {
    await server.start();
    database = createDatabasePool({
      connectionString: connectionString(),
      max: 10,
      connectionTimeoutMillis: 1000,
      idleTimeoutMillis: 1000,
    });

    await t.test('migrations are repeatable and report the active version', async () => {
      assert.equal(await runMigrations(database), 1);
      assert.equal(await runMigrations(database), 1);
      assert.equal(await assertMigrationsCurrent(database), 1);
    });

    await t.test('the existing skins.json imports completely and remains unchanged', async () => {
      const sourcePath = path.resolve(__dirname, '..', 'data', 'skins.json');
      const originalBytes = fs.readFileSync(sourcePath);
      const originalHash = crypto.createHash('sha256').update(originalBytes).digest('hex');
      const legacy = JSON.parse(originalBytes.toString('utf8'));
      const first = await importLegacyFile(sourcePath, database);

      for (const collection of ['skins', 'claims', 'purchases', 'avatarStates', 'outfits']) {
        const expectedCount = Array.isArray(legacy[collection]) ? legacy[collection].length : 0;
        assert.equal(first.collections[collection].inserted, expectedCount, `${collection} import count`);
        assert.equal(first.collections[collection].failed, 0, `${collection} import failures`);
      }

      const second = await importLegacyFile(sourcePath, database);
      for (const collection of ['skins', 'claims', 'purchases', 'avatarStates', 'outfits']) {
        assert.equal(second.collections[collection].ignored, legacy[collection].length, `${collection} idempotence`);
      }

      const importedSkin = await database.query('SELECT data FROM skins WHERE code = $1', [
        String(legacy.skins[0].code).toUpperCase(),
      ]);
      assert.deepEqual(importedSkin.rows[0].data, legacy.skins[0]);
      const finalHash = crypto.createHash('sha256').update(fs.readFileSync(sourcePath)).digest('hex');
      assert.equal(finalHash, originalHash);
    });

    const service = createPostgresSkinService(() => database);

    await t.test('skin, purchase, claim and avatar state persist', async () => {
      const skin = await service.createSkin({
        name: 'Postgres test skin',
        assets: [123, 123, '456'],
      });
      assert.match(skin.code, /^[A-Z0-9]{8}$/);
      assert.deepEqual(skin.assets, [123, 456]);
      assert.equal((await service.getSkinByCode(skin.code)).name, 'Postgres test skin');

      const claim = await service.claimSkin(skin.code, '123456789');
      assert.equal(claim.userId, '123456789');
      assert.equal((await service.claimSkin(skin.code, '123456789')).claimedAt, claim.claimedAt);
      assert.equal((await service.listUserClaims('123456789')).length, 1);

      const purchase = await service.purchaseSkin(skin.code, '123456789');
      assert.equal(purchase.code, skin.code);
      assert.equal((await service.listUserPurchases('123456789')).length, 1);
      assert.equal((await service.listAvatarInventory('123456789')).length, 1);
      await service.equipAvatarItem('123456789', { code: skin.code, bodyPart: 'hat' });
      assert.equal((await service.getAvatarPreview('123456789')).equipped.hat.code, skin.code);
      assert.equal(await service.unequipAvatarItem('123456789', 'hat'), true);

      assert.equal((await service.equipSkin(skin.code, '123456789')).userId, '123456789');
      assert.equal((await service.getSkinByCode(skin.code)).equipped, true);
      assert.equal(await service.unequipSkin(skin.code, '123456789'), true);
      assert.equal((await service.getSkinByCode(skin.code)).equipped, false);
    });

    await t.test('outfits remain isolated and mutations require ownership', async () => {
      const outfit = await service.createOutfit({
        userId: '123456789',
        name: 'Owner outfit',
        items: [{ code: 'ITEM-1', bodyPart: 'hat' }],
      });
      assert.match(outfit.id, /^\d{13}$/);
      assert.equal((await service.getOutfitByCode(outfit.shareCode)).name, 'Owner outfit');
      assert.equal((await service.testOutfit(outfit.shareCode, '')).outfit.id, outfit.id);
      assert.deepEqual(await service.listUserOutfits('987654321'), []);
      assert.equal(await service.updateOutfit(outfit.shareCode, { name: 'Hijack' }, '987654321'), null);
      assert.equal(await service.deleteOutfit(outfit.shareCode, '987654321'), false);

      const updated = await service.updateOutfit(outfit.shareCode, { name: 'Updated' }, '123456789');
      assert.equal(updated.name, 'Updated');
      assert.equal((await service.favoriteOutfit(outfit.shareCode, '987654321')).success, true);
      assert.equal((await service.getOutfitByCode(outfit.shareCode)).favorites[0], '987654321');
      assert.equal(await service.deleteOutfit(outfit.shareCode, '123456789'), true);
      assert.equal(await service.getOutfitByCode(outfit.shareCode), null);
    });

    await t.test('legacy JSON imports preserve data and reruns do not duplicate records', async () => {
      const legacy = {
        skins: [
          { code: 'LEGACY01', name: 'Imported skin', assets: [77], createdAt: '2024-01-01T00:00:00.000Z' },
          { name: 'Invalid legacy record' },
        ],
        claims: [{ code: 'LEGACY01', userId: 'legacy-player-7', claimedAt: '2024-01-02T00:00:00.000Z' }],
        purchases: [{ code: 'LEGACY01', userId: 'legacy-player-7', purchasedAt: '2024-01-03T00:00:00.000Z' }],
        avatarStates: [{
          userId: 'legacy-player-7',
          inventory: [{ code: 'LEGACY01', bodyPart: 'hair' }],
          equipped: { hair: { code: 'LEGACY01', bodyPart: 'hair' } },
        }],
        outfits: [{
          id: 'legacy-outfit-1',
          userId: 'legacy-player-7',
          name: 'Imported outfit',
          shareCode: 'old-share',
          items: [{ code: 'LEGACY01', bodyPart: 'hair' }],
          favorites: [],
          createdAt: '2024-01-04T00:00:00.000Z',
          updatedAt: '2024-01-04T00:00:00.000Z',
          sourceMarker: 'retained',
        }],
      };

      const first = await importLegacyStore(legacy, database);
      assert.deepEqual(first.collections.skins, { inserted: 1, ignored: 0, failed: 1 });
      assert.equal(first.collections.claims.inserted, 1);
      assert.equal(first.collections.purchases.inserted, 1);
      assert.equal(first.collections.avatarStates.inserted, 1);
      assert.equal(first.collections.outfits.inserted, 1);

      const second = await importLegacyStore(legacy, database);
      assert.deepEqual(second.collections.skins, { inserted: 0, ignored: 1, failed: 1 });
      assert.equal(second.collections.claims.ignored, 1);
      assert.equal(second.collections.purchases.ignored, 1);
      assert.equal(second.collections.avatarStates.ignored, 1);
      assert.equal(second.collections.outfits.ignored, 1);

      assert.equal((await service.getSkinByCode('LEGACY01')).name, 'Imported skin');
      assert.equal((await service.getOutfitByCode('OLD-SHARE')).sourceMarker, 'retained');

      const exportPath = path.join(os.tmpdir(), `skins-export-${crypto.randomUUID()}.json`);
      try {
        const exportReport = await writeLegacyExport(exportPath, database);
        const exported = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
        assert.equal(exportReport.skins, JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'data', 'skins.json'), 'utf8')).skins.length + 2);
        assert.ok(exported.outfits.some((outfit) => outfit.sourceMarker === 'retained'));
        assert.ok(exported.avatarStates.some((state) => state.userId === 'legacy-player-7'));
      } finally {
        if (fs.existsSync(exportPath)) fs.unlinkSync(exportPath);
      }
    });

    await t.test('simultaneous players remain separated after pool reconnection', async () => {
      const playerIds = ['201', '202', '203', '204', '205'];
      const outfits = await Promise.all(playerIds.map((userId) => service.createOutfit({
        userId,
        name: `Player ${userId}`,
        items: [],
      })));
      await database.close();
      database = createDatabasePool({
        connectionString: connectionString(),
        max: 10,
        connectionTimeoutMillis: 1000,
        idleTimeoutMillis: 1000,
      });
      const restartedService = createPostgresSkinService(() => database);
      for (let index = 0; index < playerIds.length; index += 1) {
        const playerOutfits = await restartedService.listUserOutfits(playerIds[index]);
        assert.deepEqual(playerOutfits.map((outfit) => outfit.id), [outfits[index].id]);
      }
      await assert.rejects(() => service.listUserOutfits('not-a-roblox-id'), {
        code: 'INVALID_PLAYER_ID',
      });
    });
  } finally {
    if (database) await database.close();
    await server.stop();
    await pglite.close();
  }
});

test('database connection failures return safe availability errors', async () => {
  const database = createDatabasePool({
    connectionString: 'postgres://test-secret:password@127.0.0.1:1/postgres',
    max: 1,
    connectionTimeoutMillis: 100,
    idleTimeoutMillis: 100,
  });
  try {
    await assert.rejects(database.ping(), (error) => (
      error.status === 503
      && !error.message.includes('password')
      && !error.message.includes('test-secret')
    ));
  } finally {
    await database.close();
  }
});
