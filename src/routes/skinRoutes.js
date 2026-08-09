'use strict';

const express = require('express');
const skinController = require('../controllers/skinController');

const router = express.Router();

router.get('/', skinController.listSkins);
router.get('/user', skinController.getUserSkins);
router.get('/user/purchases', skinController.getUserPurchases);
router.get('/avatar/inventory', skinController.getAvatarInventory);
router.get('/avatar/preview', skinController.getAvatarPreview);
router.get('/avatar/builder-state', skinController.getAvatarBuilderState);
router.post('/avatar/equip', skinController.equipAvatarItem);
router.post('/avatar/unequip', skinController.unequipAvatarItem);
router.post('/outfits', skinController.createOutfit);
router.get('/outfits/user', skinController.listUserOutfits);
router.get('/outfits/:shareCode', skinController.getOutfit);
router.post('/outfits/:shareCode/test', skinController.testOutfit);
router.post('/outfits/:shareCode/purchase', skinController.purchaseOutfit);
router.post('/outfits/:shareCode/favorite', skinController.favoriteOutfit);
router.patch('/outfits/:shareCode', skinController.updateOutfit);
router.get('/:code/items', skinController.getSkinItems);
router.get('/:code', skinController.getSkin);
router.post('/', skinController.createSkin);
router.post('/:code/claim', skinController.claimSkin);
router.post('/:code/purchase', skinController.purchaseSkin);
router.post('/:code/equip', skinController.equipSkin);
router.post('/:code/unequip', skinController.unequipSkin);

module.exports = router;
