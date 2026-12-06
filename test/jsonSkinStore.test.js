'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { filePath } = require('../test-support/isolatedSkinStore');
const skinService = require('../src/services/skinService');

test('invalid local JSON is reported without replacing existing data', () => {
  const invalidJson = '{"skins": [';
  fs.writeFileSync(filePath, invalidJson, 'utf8');

  assert.throws(
    () => skinService.createSkin({ name: 'Must not overwrite data' }),
    /data\/skins\.json invalido/,
  );
  assert.equal(fs.readFileSync(filePath, 'utf8'), invalidJson);
});
