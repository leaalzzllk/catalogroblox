'use strict';

const robloxService = require('../services/robloxService');
const {
  CATEGORY,
  SUBCATEGORY,
  CATALOG_TYPE_SHORTCUTS,
  SORT_TYPE,
  SORT_AGGREGATION,
  ASSET_TYPE_NAMES,
  VALID_LIMITS,
} = require('../config/constants');

function getQueryParam(query, ...keys) {
  for (const key of keys) {
    if (query[key] !== undefined) return query[key];
  }
  return undefined;
}

/**
 * Converte um valor textual (ex.: "priceAsc") em seu codigo numerico oficial,
 * aceitando tambem numeros ja prontos vindos da query string.
 */
function resolveEnum(map, value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (!Number.isNaN(Number(value))) return Number(value);
  const key = String(value).toLowerCase();
  return map[key] !== undefined ? map[key] : fallback;
}

/**
 * Monta os parametros aceitos pela Marketplace API oficial
 * (GET https://catalog.roblox.com/v1/search/items/details)
 */
function buildSearchParams(query, overrides = {}) {
  const categoryValue = getQueryParam(query, 'category', 'Category', 'categoryName', 'categoryname');
  const subcategoryValue = getQueryParam(query, 'subcategory', 'Subcategory', 'subcategoryName', 'subcategoryname');
  const paid = getQueryParam(query, 'paid', 'Paid') === 'true' || getQueryParam(query, 'paid', 'Paid') === '1';
  const free = getQueryParam(query, 'free', 'Free') === 'true' || getQueryParam(query, 'free', 'Free') === '1';
  const explicitMinPrice = getQueryParam(query, 'minPrice', 'MinPrice') !== undefined ? Number(getQueryParam(query, 'minPrice', 'MinPrice')) : undefined;
  const explicitMaxPrice = getQueryParam(query, 'maxPrice', 'MaxPrice') !== undefined ? Number(getQueryParam(query, 'maxPrice', 'MaxPrice')) : undefined;

  const params = {
    Keyword: getQueryParam(query, 'keyword', 'Keyword', 'q', 'Q'),
    Category: categoryValue !== undefined ? resolveEnum(CATEGORY, categoryValue, undefined) : undefined,
    Subcategory: overrides.subcategory !== undefined ? overrides.subcategory : subcategoryValue !== undefined ? resolveEnum(SUBCATEGORY, subcategoryValue, undefined) : undefined,
    CreatorTargetId: getQueryParam(query, 'creatorTargetId', 'CreatorTargetId') ? Number(getQueryParam(query, 'creatorTargetId', 'CreatorTargetId')) : undefined,
    CreatorType: getQueryParam(query, 'creatorType', 'CreatorType') ? (Number.isNaN(Number(getQueryParam(query, 'creatorType', 'CreatorType'))) ? (getQueryParam(query, 'creatorType', 'CreatorType').toLowerCase() === 'group' ? 2 : 1) : Number(getQueryParam(query, 'creatorType', 'CreatorType'))) : undefined,
    CreatorName: getQueryParam(query, 'creatorName', 'CreatorName') || undefined,
    MinPrice: explicitMinPrice !== undefined ? explicitMinPrice : paid && !free ? 1 : undefined,
    MaxPrice: explicitMaxPrice !== undefined ? explicitMaxPrice : free && !paid ? 0 : undefined,
    SortType: overrides.SortType !== undefined ? overrides.SortType : resolveEnum(SORT_TYPE, getQueryParam(query, 'sortType', 'SortType'), SORT_TYPE.relevance),
    SortAggregation: overrides.SortAggregation !== undefined ? overrides.SortAggregation : resolveEnum(SORT_AGGREGATION, getQueryParam(query, 'sortAggregation', 'SortAggregation'), SORT_AGGREGATION.alltime),
    Limit: resolveLimit(getQueryParam(query, 'limit', 'Limit')),
    Cursor: getQueryParam(query, 'cursor', 'Cursor'),
  };

  if (overrides.category !== undefined && params.Category === undefined) {
    params.Category = overrides.category;
  }
  if (overrides.subcategory !== undefined && params.Subcategory === undefined) {
    params.Subcategory = overrides.subcategory;
  }

  // remove undefined para nao poluir a query string
  Object.keys(params).forEach((k) => params[k] === undefined && delete params[k]);
  return params;
}

/**
 * Anexa a URL da miniatura oficial a cada item retornado pela busca.
 * Assets e Bundles usam endpoints de thumbnail diferentes no Roblox,
 * entao separamos os ids por itemType antes de buscar.
 */
async function attachThumbnails(items, thumbSize) {
  const assetIds = items.filter((i) => i.itemType === 'Asset').map((i) => i.id);
  const bundleIds = items.filter((i) => i.itemType === 'Bundle').map((i) => i.id);

  const thumbByAsset = new Map();
  const thumbByBundle = new Map();

  if (assetIds.length > 0) {
    try {
      const { data } = await robloxService.getAssetThumbnails({ assetIds, size: thumbSize });
      (data.data || []).forEach((t) => thumbByAsset.set(t.targetId, t));
    } catch (err) {
      console.warn('[WARN] getAssetThumbnails failed, continuing without asset thumbnails:', err.message);
    }
  }

  if (bundleIds.length > 0) {
    try {
      const { data } = await robloxService.getBundleThumbnails({ bundleIds, size: thumbSize });
      (data.data || []).forEach((t) => thumbByBundle.set(t.targetId, t));
    } catch (err) {
      const isNotFound = err.status === 404 || String(err.message).toLowerCase().includes('not found');
      if (isNotFound) {
        console.warn('[WARN] getBundleThumbnails returned 404; continuing without bundle thumbnails.');
      } else {
        console.warn('[WARN] getBundleThumbnails failed, continuing without bundle thumbnails:', err.message);
      }

      try {
        const { data } = await robloxService.getAssetThumbnails({ assetIds: bundleIds, size: thumbSize });
        (data.data || []).forEach((t) => thumbByBundle.set(t.targetId, t));
        console.warn('[WARN] Fallback: used asset thumbnails for bundle IDs.');
      } catch (fallbackErr) {
        // do nothing; leave bundle thumbnails empty
      }
    }
  }

  return items.map((item) => {
    const thumb = item.itemType === 'Bundle' ? thumbByBundle.get(item.id) : thumbByAsset.get(item.id);
    return {
      ...item,
      thumbnail: thumb
        ? { url: thumb.imageUrl, state: thumb.state }
        : null,
    };
  });
}

/**
 * Normaliza um item cru da API de busca para o formato de resposta da nossa API.
 */
function normalizeSearchItem(raw) {
  return {
    id: raw.id,
    name: raw.name,
    description: raw.description || null,
    itemType: raw.itemType,
    assetType: raw.assetType !== undefined ? { id: raw.assetType, name: ASSET_TYPE_NAMES[raw.assetType] || 'Unknown' } : null,
    bundleType: raw.bundleType || null,
    price: raw.price !== undefined ? raw.price : null,
    priceStatus: raw.priceStatus || null,
    lowestPrice: raw.lowestPrice !== undefined ? raw.lowestPrice : null,
    favoriteCount: raw.favoriteCount !== undefined ? raw.favoriteCount : null,
    purchaseCount: raw.purchaseCount !== undefined ? raw.purchaseCount : null,
    creator: {
      id: raw.creatorTargetId !== undefined ? raw.creatorTargetId : null,
      name: raw.creatorName || null,
      type: raw.creatorType || null,
    },
    genres: raw.genres || [],
    itemStatus: raw.itemStatus || [],
    itemRestrictions: raw.itemRestrictions || [],
  };
}

async function respondWithSearch(res, params, thumbSize) {
  const { data: searchResult } = await robloxService.searchCatalog(params);
  const items = (searchResult.data || []).map(normalizeSearchItem);
  const itemsWithThumbs = await attachThumbnails(items, thumbSize);

  res.json({
    keyword: searchResult.keyword || params.Keyword || null,
    count: itemsWithThumbs.length,
    nextPageCursor: searchResult.nextPageCursor || null,
    previousPageCursor: searchResult.previousPageCursor || null,
    items: itemsWithThumbs,
  });
}

async function respondWithSearchPages(res, params, thumbSize, maxPages = 5, flat = false, desiredItemCount = null) {
  const pages = [];
  const allItems = [];
  let cursor = params.Cursor || null;
  let totalCount = 0;
  let lastNextPageCursor = null;
  let lastPreviousPageCursor = null;

  for (let page = 0; page < maxPages; page += 1) {
    const pageParams = { ...params };
    if (cursor !== null) {
      pageParams.Cursor = cursor;
    } else {
      delete pageParams.Cursor;
    }

    const { data: searchResult } = await robloxService.searchCatalog(pageParams);
    const items = (searchResult.data || []).map(normalizeSearchItem);
    const itemsWithThumbs = await attachThumbnails(items, thumbSize);

    pages.push({
      page: page + 1,
      count: itemsWithThumbs.length,
      nextPageCursor: searchResult.nextPageCursor || null,
      previousPageCursor: searchResult.previousPageCursor || null,
      items: itemsWithThumbs,
    });

    totalCount += itemsWithThumbs.length;
    if (flat) {
      allItems.push(...itemsWithThumbs);
    }

    lastNextPageCursor = searchResult.nextPageCursor || null;
    lastPreviousPageCursor = searchResult.previousPageCursor || null;

    if (!searchResult.nextPageCursor) {
      break;
    }
    cursor = searchResult.nextPageCursor;
  }

  const response = {
    keyword: params.Keyword || params.keyword || params.q || null,
    totalCount: flat && desiredItemCount !== null ? Math.min(totalCount, desiredItemCount) : totalCount,
    pages: pages.length,
    maxPages,
    nextPageCursor: lastNextPageCursor,
    previousPageCursor: lastPreviousPageCursor,
  };

  if (flat) {
    response.items = desiredItemCount !== null ? allItems.slice(0, desiredItemCount) : allItems;
  } else {
    response.results = pages;
  }

  res.json(response);
}

/**
 * GET /catalog
 * Busca livre no catalogo (equivalente a v1/search/items/details).
 * Query params: keyword, category, subcategory, creatorTargetId, creatorType,
 * creatorName, minPrice, maxPrice, sortType, sortAggregation, limit, cursor, thumbSize
 */
async function searchCatalog(req, res, next) {
  try {
    const params = buildSearchParams(req.query);
    const maxPages = req.query.maxPages !== undefined ? Number(req.query.maxPages) : 2;
    const flat = req.query.flat === 'true' || req.query.flat === '1' || req.query.maxPages === undefined;
    const desiredItemCount = req.query.maxPages === undefined ? 50 : null;

    if (maxPages > 1) {
      await respondWithSearchPages(res, params, req.query.thumbSize, maxPages, flat, desiredItemCount);
      return;
    }

    await respondWithSearch(res, params, req.query.thumbSize);
  } catch (err) {
    next(err);
  }
}

async function searchCatalogPages(req, res, next) {
  try {
    const params = buildSearchParams(req.query);
    const maxPages = Number(req.query.maxPages) || 5;
    const flat = req.query.flat === 'true' || req.query.flat === '1';
    await respondWithSearchPages(res, params, req.query.thumbSize, maxPages, flat);
  } catch (err) {
    next(err);
  }
}

async function searchCatalogAll(req, res, next) {
  try {
    const params = buildSearchParams(req.query);
    const maxPages = Number(req.query.maxPages) || 10;
    await respondWithSearchPages(res, params, req.query.thumbSize, maxPages, true);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /catalog/:type
 * Atalho para categorias comuns: hats, hair, faces, accessories, shirts,
 * pants, bundles, animations, emotes, etc. Ver CATALOG_TYPE_SHORTCUTS.
 * Aceita os mesmos filtros de /catalog (keyword, cursor, limit, sortType...).
 */
async function searchCatalogByType(req, res, next) {
  try {
    const type = String(req.params.type || '').toLowerCase();
    const shortcut = CATALOG_TYPE_SHORTCUTS[type];

    if (!shortcut) {
      return res.status(404).json({
        error: `Tipo de catalogo "${req.params.type}" desconhecido.`,
        availableTypes: Object.keys(CATALOG_TYPE_SHORTCUTS),
      });
    }

    const params = buildSearchParams(req.query, shortcut);
    await respondWithSearch(res, params, req.query.thumbSize);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /catalog/types
 * Lista os atalhos de categoria disponiveis (ajuda de descoberta da API).
 */
function listCatalogTypes(req, res) {
  res.json({
    types: Object.entries(CATALOG_TYPE_SHORTCUTS).map(([key, value]) => ({
      type: key,
      category: value.category,
      subcategory: value.subcategory,
    })),
  });
}

function listCatalogSections(req, res) {
  res.json({
    sections: CATALOG_UI_SECTIONS,
  });
}

function listCatalogFilters(req, res) {
  res.json({
    categories: Object.entries(CATEGORY).map(([name, id]) => ({ name, id })),
    subcategories: Object.entries(SUBCATEGORY).map(([name, id]) => ({ name, id })),
    shortcuts: Object.entries(CATALOG_TYPE_SHORTCUTS).map(([type, value]) => ({
      type,
      category: value.category,
      subcategory: value.subcategory,
    })),
    sections: CATALOG_UI_SECTIONS,
  });
}

module.exports = {
  searchCatalog,
  searchCatalogByType,
  searchCatalogPages,
  searchCatalogAll,
  listCatalogTypes,
  listCatalogSections,
  listCatalogFilters,
};
