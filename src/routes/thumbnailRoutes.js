'use strict';

const express = require('express');
const thumbnailController = require('../controllers/thumbnailController');

const router = express.Router();

// GET /thumbnail/batch?ids=1,2,3&type=asset  (precisa vir antes de /:id)
router.get('/batch', thumbnailController.getThumbnailsBatch);

// GET /thumbnail/:id?type=asset|bundle&size=420x420&format=Png&redirect=true
router.get('/:id', thumbnailController.getThumbnail);

module.exports = router;
