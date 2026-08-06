'use strict';

const express = require('express');
const catalogController = require('../controllers/catalogController');

const router = express.Router();

// GET /catalog/types  (deve vir antes de /catalog/:type)
router.get('/types', catalogController.listCatalogTypes);
router.get('/sections', catalogController.listCatalogSections);
router.get('/store', catalogController.listCatalogStore);

// GET /catalog?keyword=&category=&subcategory=&cursor=&limit=&sortType=&sortAggregation=...
router.get('/', catalogController.searchCatalog);
router.get('/search', catalogController.searchCatalog);
router.get('/pages', catalogController.searchCatalogPages);
router.get('/all', catalogController.searchCatalogAll);
router.get('/filters', catalogController.listCatalogFilters);

// GET /catalog/hats | /catalog/hair | /catalog/faces | /catalog/shirts | /catalog/pants
// /catalog/bundles | /catalog/animations | /catalog/emotes | /catalog/accessories | ...
router.get('/:type', catalogController.searchCatalogByType);

module.exports = router;
