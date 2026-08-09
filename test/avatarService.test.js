const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const skinService = require('../src/services/skinService');

function resetDataStore() {
  const dataFile = path.resolve(__dirname, '..', 'data', 'skins.json');
  if (fs.existsSync(dataFile)) {
    fs.writeFileSync(dataFile, JSON.stringify({ skins: [], claims: [], purchases: [], avatarStates: [], outfits: [] }, null, 2), 'utf8');
  }
}

test.beforeEach(() => {
  resetDataStore();
});

test('monta inventario e preview do avatar por usuario', () => {
  const skin = skinService.createSkin({
    name: 'Hat de Ouro',
    category: 'hat',
    bodyPart: 'hat',
    assets: [1001],
  });

  const state = skinService.getOrCreateAvatarState('user-100');
  assert.ok(state);

  const equipped = skinService.equipAvatarItem('user-100', { code: skin.code, bodyPart: 'hat' });
  assert.equal(equipped.bodyPart, 'hat');
  assert.equal(equipped.code, skin.code);

  const inventory = skinService.listAvatarInventory('user-100');
  assert.equal(inventory.some((item) => item.code === skin.code), true);

  const preview = skinService.getAvatarPreview('user-100');
  assert.equal(preview.equipped.hat.code, skin.code);

  const unequipped = skinService.unequipAvatarItem('user-100', 'hat');
  assert.equal(unequipped, true);
  const previewAfter = skinService.getAvatarPreview('user-100');
  assert.equal(previewAfter.equipped.hat, undefined);
});

test('monta um estado compacto para o avatar builder', () => {
  const userId = 'user-builder-isolated';
  const skin = skinService.createSkin({
    name: 'Cabelo Azul',
    category: 'hair',
    bodyPart: 'hair',
    assets: [2001],
  });

  skinService.equipAvatarItem(userId, { code: skin.code, bodyPart: 'hair' });

  const builderState = skinService.getAvatarBuilderState(userId);

  assert.equal(builderState.userId, userId);
  assert.equal(builderState.equipped.hair.code, skin.code);
  assert.equal(builderState.inventory.some((item) => item.code === skin.code), true);
  assert.equal(builderState.summary.totalEquipped, 1);
  assert.equal(builderState.summary.totalInventory, 1);
});
