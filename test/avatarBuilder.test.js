const test = require('node:test');
const assert = require('node:assert/strict');
const catalogController = require('../src/controllers/catalogController');

test('monta payload de avatar pronto para frontend', () => {
  const payload = catalogController.buildAvatarPayload({
    hat: 1001,
    hair: 1002,
    face: 1003,
    torso: 1004,
    animation: 2001,
  });

  assert.equal(payload.equipped.hat.id, 1001);
  assert.equal(payload.equipped.hair.id, 1002);
  assert.equal(payload.equipped.face.id, 1003);
  assert.equal(payload.equipped.torso.id, 1004);
  assert.equal(payload.equipped.animation.id, 2001);
  assert.equal(payload.summary.totalEquipped, 5);
});
