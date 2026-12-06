const test = require('node:test');
const assert = require('node:assert/strict');
require('../test-support/isolatedSkinStore');
const skinService = require('../src/services/skinService');

test('favorita, edita e lista outfits do usuario', () => {
  const outfit = skinService.createOutfit({ userId: 'user-1', name: 'Original', items: [{ code: 'A1', bodyPart: 'hat' }] });
  const favorite = skinService.favoriteOutfit(outfit.shareCode, 'user-2');
  assert.equal(favorite.success, true);

  const updated = skinService.updateOutfit(outfit.shareCode, { name: 'Atualizado', items: [{ code: 'A2', bodyPart: 'hat' }, { code: 'B2', bodyPart: 'face' }] });
  assert.equal(updated.name, 'Atualizado');
  assert.equal(updated.items.length, 2);

  const list = skinService.listUserOutfits('user-1');
  assert.equal(list.some((entry) => entry.shareCode === outfit.shareCode), true);
});
