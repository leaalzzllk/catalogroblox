'use strict';

const express = require('express');
const itemController = require('../controllers/itemController');

const router = express.Router();

// GET /item/:id?itemType=Asset|Bundle&thumbSize=420x420
router.get('/:id', itemController.getItem);

module.exports = router;
