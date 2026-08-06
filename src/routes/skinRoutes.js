'use strict';

const express = require('express');
const skinController = require('../controllers/skinController');

const router = express.Router();

router.get('/', skinController.listSkins);
router.get('/user', skinController.getUserSkins);
router.get('/user/purchases', skinController.getUserPurchases);
router.get('/:code/items', skinController.getSkinItems);
router.get('/:code', skinController.getSkin);
router.post('/', skinController.createSkin);
router.post('/:code/claim', skinController.claimSkin);
router.post('/:code/purchase', skinController.purchaseSkin);

module.exports = router;
