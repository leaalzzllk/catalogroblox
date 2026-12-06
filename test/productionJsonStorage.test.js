'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const previousNodeEnv = process.env.NODE_ENV;
const previousDataFile = process.env.SKIN_DATA_FILE;
const previousDatabaseUrl = process.env.DATABASE_URL;
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-json-production-'));
process.env.NODE_ENV = 'production';
delete process.env.DATABASE_URL;
process.env.SKIN_DATA_FILE = path.join(tempDir, 'skins.json');

const skinService = require('../src/services/skinService');

test('production uses JSON storage without a database URL', async (t) => {
  t.after(() => {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousDataFile === undefined) delete process.env.SKIN_DATA_FILE;
    else process.env.SKIN_DATA_FILE = previousDataFile;
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  assert.equal(skinService.backend, 'json');
  await skinService.initialize();
  assert.deepEqual(await skinService.health(), { status: 'ok', backend: 'json' });

  const skin = await skinService.createSkin({ name: 'Production JSON skin' });
  assert.equal((await skinService.getSkinByCode(skin.code)).name, 'Production JSON skin');
});
