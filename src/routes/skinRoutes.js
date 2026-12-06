'use strict';

const express = require('express');
const skinController = require('../controllers/skinController');
const { authenticateAdmin } = require('../controllers/adminController');
const { authenticateAfterliv } = require('../middleware/afterlivAuth');

const router = express.Router();

router.get('/', skinController.listSkins);
router.get('/user', authenticateAfterliv, skinController.getUserSkins);
router.get('/user/purchases', authenticateAfterliv, skinController.getUserPurchases);
router.get('/avatar/inventory', authenticateAfterliv, skinController.getAvatarInventory);
router.get('/avatar/preview', authenticateAfterliv, skinController.getAvatarPreview);
router.get('/avatar/builder-state', authenticateAfterliv, skinController.getAvatarBuilderState);
router.post('/avatar/equip', authenticateAfterliv, skinController.equipAvatarItem);
router.post('/avatar/unequip', authenticateAfterliv, skinController.unequipAvatarItem);
router.post('/outfits', authenticateAfterliv, skinController.createOutfit);
router.get('/outfits/user', authenticateAfterliv, skinController.listUserOutfits);
router.get('/outfits/:shareCode', skinController.getOutfit);
router.post('/outfits/:shareCode/test', skinController.testOutfit);
router.post('/outfits/:shareCode/purchase', authenticateAfterliv, skinController.purchaseOutfit);
router.post('/outfits/:shareCode/favorite', authenticateAfterliv, skinController.favoriteOutfit);
router.patch('/outfits/:shareCode', authenticateAfterliv, skinController.updateOutfit);
router.delete('/outfits/:shareCode', authenticateAfterliv, skinController.deleteOutfit);
router.get('/:code/items', skinController.getSkinItems);
router.get('/:code', skinController.getSkin);
router.post('/', authenticateAdmin, skinController.createSkin);
router.post('/:code/claim', authenticateAfterliv, skinController.claimSkin);
router.post('/:code/purchase', authenticateAfterliv, skinController.purchaseSkin);
router.post('/:code/equip', authenticateAfterliv, skinController.equipSkin);
router.post('/:code/unequip', authenticateAfterliv, skinController.unequipSkin);

module.exports = router;
