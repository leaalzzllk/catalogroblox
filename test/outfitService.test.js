const test = require('node:test');
const assert = require('node:assert/strict');
require('../test-support/isolatedSkinStore');
const skinService = require('../src/services/skinService');

test('cria, compartilha e compra um outfit com itens nao possuidos', () => {
  const outfit = skinService.createOutfit({
    userId: 'user-77',
    name: 'Outfit Teste',
    items: [
      { code: 'ITEM-001', bodyPart: 'hat' },
      { code: 'ITEM-002', bodyPart: 'face' },
    ],
  });

  assert.ok(outfit.shareCode);
  assert.equal(outfit.items.length, 2);

  const loaded = skinService.getOutfitByCode(outfit.shareCode);
  assert.equal(loaded.name, 'Outfit Teste');

  const preview = skinService.testOutfit(outfit.shareCode, 'user-88');
  assert.equal(preview.outfit.shareCode, outfit.shareCode);
  assert.equal(preview.preview.equipped.hat.code, 'ITEM-001');

  const purchase = skinService.purchaseOutfit(outfit.shareCode, 'user-88');
  assert.equal(purchase.success, true);
  assert.equal(purchase.purchasedItems.length, 2);
});
