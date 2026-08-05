'use strict';

const robloxService = require('../services/robloxService');
const {
  CATALOG_TYPE_SHORTCUTS,
  SORT_TYPE,
  SORT_AGGREGATION,
  ASSET_TYPE_NAMES,
  VALID_LIMITS,
} = require('../config/constants');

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

function resolveLimit(value) {
  const n = Number(value);
  if (VALID_LIMITS.includes(n)) return n;
  return 30;
}

/**
 * Monta os parametros aceitos pela Marketplace API oficial
 * (GET https://catalog.roblox.com/v1/search/items/details)
 */
function buildSearchParams(query, overrides = {}) {
  const params = {
    Keyword: query.keyword || query.q || undefined,
    Category: query.category !== undefined ? Number(query.category) : undefined,
    Subcategory: overrides.subcategory !== undefined ? overrides.subcategory : query.subcategory !== undefined ? Number(query.subcategory) : undefined,
    CreatorTargetId: query.creatorTargetId ? Number(query.creatorTargetId) : undefined,
    CreatorType: query.creatorType ? (Number.isNaN(Number(query.creatorType)) ? (query.creatorType.toLowerCase() === 'group' ? 2 : 1) : Number(query.creatorType)) : undefined,
    CreatorName: query.creatorName || undefined,
    MinPrice: query.minPrice !== undefined ? Number(query.minPrice) : undefined,
    MaxPrice: query.maxPrice !== undefined ? Number(query.maxPrice) : undefined,
    SortType: resolveEnum(SORT_TYPE, query.sortType, SORT_TYPE.relevance),
    SortAggregation: resolveEnum(SORT_AGGREGATION, query.sortAggregation, SORT_AGGREGATION.alltime),
    Limit: resolveLimit(query.limit),
    Cursor: query.cursor || undefined,
  };

  if (overrides.category !== undefined && params.Category === undefined) {
    params.Category = overrides.category;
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
      console.warn('[WARN] getBundleThumbnails failed, continuing without bundle thumbnails:', err.message);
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

/**
 * GET /catalog
 * Busca livre no catalogo (equivalente a v1/search/items/details).
 * Query params: keyword, category, subcategory, creatorTargetId, creatorType,
 * creatorName, minPrice, maxPrice, sortType, sortAggregation, limit, cursor, thumbSize
 */
async function searchCatalog(req, res, next) {
  try {
    const params = buildSearchParams(req.query);
    await respondWithSearch(res, params, req.query.thumbSize);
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

module.exports = {
  searchCatalog,
  searchCatalogByType,
  listCatalogTypes,
};
