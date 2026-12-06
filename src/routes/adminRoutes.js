'use strict';

const express = require('express');
const adminController = require('../controllers/adminController');

const router = express.Router();

router.use(adminController.authenticateAdmin);
router.get('/', adminController.getDashboard);
router.get('/metrics', adminController.getMetrics);

module.exports = router;
