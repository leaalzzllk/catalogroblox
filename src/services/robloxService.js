'use strict';

const axios = require('axios');
const { ROBLOX_HOSTS } = require('../config/constants');
const { getOrSet, getOrSetThumbnail } = require('./cacheService');

const TIMEOUT = parseInt(process.env.ROBLOX_REQUEST_TIMEOUT_MS, 10) || 4000;

const http = axios.create({
  timeout: TIMEOUT,
  headers: {
    Accept: 'application/json',
  },
});

/**
 * Constroi uma chave de cache estavel a partir de um prefixo e um objeto de params.
 */
function buildCacheKey(prefix, params) {
  const sorted = Object.keys(params || {})
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return `${prefix}::${sorted}`;
}

/**
 * Normaliza erros do axios para um formato consistente, preservando o status
 * HTTP retornado pelo Roblox sempre que disponivel.
 */
function normalizeError(err, context) {
  if (err.response) {
    const roblesErrors = err.response.data && err.response.data.errors;
    const message =
      (roblesErrors && roblesErrors[0] && roblesErrors[0].message) ||
      err.response.statusText ||
      'Erro ao consultar a API do Roblox';
    const wrapped = new Error(`[${context}] ${message}`);
    wrapped.status = err.response.status;
    wrapped.robloxErrors = roblesErrors;
    wrapped.retryAfter = err.response.headers ? err.response.headers['retry-after'] : undefined;
    return wrapped;
  }
  if (err.code === 'ECONNABORTED') {
    const wrapped = new Error(`[${context}] Timeout ao consultar a API do Roblox`);
    wrapped.status = 504;
    return wrapped;
  }
  const wrapped = new Error(`[${context}] ${err.message}`);
  wrapped.status = 502;
  return wrapped;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestWithRetry(requestFn, context, maxRetries = 3) {
  let attempt = 0;

  while (true) {
    try {
      return await requestFn();
    } catch (err) {
      const normalized = normalizeError(err, context);
      const status = normalized.status;
      attempt += 1;
      const shouldRetry = status === 429 || status === 503 || status === 504;

      if (!shouldRetry || attempt > maxRetries) {
        throw normalized;
      }

      const baseDelay = 500;
      const retryAfter = normalized.retryAfter ? Number(normalized.retryAfter) * 1000 : null;
      const delay = retryAfter || baseDelay * attempt;
      console.warn(`[WARN] ${context} recebeu ${status}, retry ${attempt}/${maxRetries} em ${delay}ms`);
      await sleep(delay);
    }
  }
}

/**
 * GET https://catalog.roblox.com/v1/search/items/details
 * Endpoint oficial documentado em:
 * https://create.roblox.com/docs/projects/assets/api
 *
 * Suporta paginacao por cursor nativamente (nextPageCursor / previousPageCursor).
 */
function getRobloxSearchFallbacks(params) {
  const base = { ...(params || {}) };
  const attempts = [];
  const seen = new Set();

  const addAttempt = (attempt) => {
    const normalized = {};
    Object.entries(attempt || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        normalized[key] = value;
      }
    });

    const signature = JSON.stringify(
      Object.keys(normalized)
        .sort()
        .map((key) => [key, normalized[key]]),
    );

    if (!seen.has(signature)) {
      seen.add(signature);
      attempts.push(normalized);
    }
  };

  const toLowercaseVariants = (attempt) => {
    const lowered = {};
    Object.entries(attempt || {}).forEach(([key, value]) => {
      if (key === 'Category') lowered.category = value;
      else if (key === 'Subcategory') lowered.subcategory = value;
      else if (key === 'SortType') lowered.sortType = value;
      else if (key === 'SortAggregation') lowered.sortAggregation = value;
      else if (key === 'Limit') lowered.limit = value;
      else if (key === 'Keyword') lowered.keyword = value;
      else if (key === 'CreatorName') lowered.creatorName = value;
      else if (key === 'CreatorTargetId') lowered.creatorTargetId = value;
      else if (key === 'MinPrice') lowered.minPrice = value;
      else if (key === 'MaxPrice') lowered.maxPrice = value;
      else if (key === 'IncludeNotForSale') lowered.includeNotForSale = value;
      else lowered[key] = value;
    });
    return lowered;
  };

  addAttempt(base);
  addAttempt(toLowercaseVariants(base));

  if (base.Category !== undefined || base.Subcategory !== undefined || base.category !== undefined || base.subcategory !== undefined) {
    if (base.Subcategory !== undefined || base.subcategory !== undefined) {
      const withoutSubcategory = { ...base };
      delete withoutSubcategory.Subcategory;
      delete withoutSubcategory.subcategory;
      addAttempt(withoutSubcategory);
      addAttempt(toLowercaseVariants(withoutSubcategory));
    }

    if (base.Category !== undefined || base.category !== undefined) {
      const withoutCategory = { ...base };
      delete withoutCategory.Category;
      delete withoutCategory.category;
      addAttempt(withoutCategory);
      addAttempt(toLowercaseVariants(withoutCategory));
    }

    const withoutBoth = { ...base };
    delete withoutBoth.Category;
    delete withoutBoth.Subcategory;
    delete withoutBoth.category;
    delete withoutBoth.subcategory;
    addAttempt(withoutBoth);
    addAttempt(toLowercaseVariants(withoutBoth));
  }

  return attempts.length > 0 ? attempts : [base];
}

async function searchCatalog(params) {
  const fallbacks = getRobloxSearchFallbacks(params);
  let lastError = null;

  for (const attempt of fallbacks) {
    const cacheKey = buildCacheKey('search', attempt);

    try {
      const { data, fromCache } = await getOrSet(cacheKey, async () => {
        return await requestWithRetry(async () => {
          const res = await http.get(`${ROBLOX_HOSTS.catalog}/v1/search/items/details`, { params: attempt });
          return res.data;
        }, 'searchCatalog');
      });

      return { data, fromCache };
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      lastError = err;
      const isUnsupportedSelection = message.includes('Category subcategory selection not supported');
      if (!isUnsupportedSelection) {
        throw err;
      }
    }
  }

  if (lastError) {
    throw lastError;
  }

  return { data: null, fromCache: false };
}

/**
 * POST https://catalog.roblox.com/v1/catalog/items/details
 *
 * Endpoint usado pelo proprio site do Roblox para carregar a pagina de um item
 * (retorna nome, descricao, preco, criador, bundledItems, etc). Nao aparece na
 * pagina de docs "Creator Store queries", mas e servido publicamente pelo mesmo
 * dominio oficial catalog.roblox.com e documentado via swagger em
 * https://catalog.roblox.com/docs. Nao ha, ate o momento, um endpoint REST
 * "GET /v1/assets/{id}" documentado oficialmente para item unico -- por isso
 * usamos este, que e o mecanismo real usado pelo Roblox para essa finalidade.
 *
 * items: array de { itemType: 'Asset' | 'Bundle', id: number }
 */
async function getItemsDetails(items) {
  const cacheKey = buildCacheKey('itemsDetails', { items: JSON.stringify(items) });

  const { data, fromCache } = await getOrSet(cacheKey, async () => {
    try {
      const res = await http.post(`${ROBLOX_HOSTS.catalog}/v1/catalog/items/details`, { items });
      return res.data;
    } catch (err) {
      throw normalizeError(err, 'getItemsDetails');
    }
  });

  return { data, fromCache };
}

/**
 * GET https://thumbnails.roblox.com/v1/assets
 * Retorna miniaturas oficiais de assets (hats, shirts, pants, faces, animacoes, etc).
 */
async function getAssetThumbnails({ assetIds, size = '420x420', format = 'Png', isCircular = false }) {
  const params = { assetIds: assetIds.join(','), size, format, isCircular };
  const cacheKey = buildCacheKey('assetThumbs', params);

  const { data, fromCache } = await getOrSetThumbnail(cacheKey, async () => {
    try {
      const res = await http.get(`${ROBLOX_HOSTS.thumbnails}/v1/assets`, { params });
      return res.data;
    } catch (err) {
      throw normalizeError(err, 'getAssetThumbnails');
    }
  });

  return { data, fromCache };
}

/**
 * GET https://thumbnails.roblox.com/v1/bundles/icons
 * Retorna miniaturas oficiais de bundles (conjuntos de avatar).
 */
async function getBundleThumbnails({ bundleIds, size = '420x420', format = 'Png' }) {
  const params = { bundleIds: bundleIds.join(','), size, format };
  const cacheKey = buildCacheKey('bundleThumbs', params);

  const { data, fromCache } = await getOrSetThumbnail(cacheKey, async () => {
    try {
      const res = await http.get(`${ROBLOX_HOSTS.thumbnails}/v1/bundles/icons`, { params });
      return res.data;
    } catch (err) {
      throw normalizeError(err, 'getBundleThumbnails');
    }
  });

  return { data, fromCache };
}

module.exports = {
  getRobloxSearchFallbacks,
  searchCatalog,
  getItemsDetails,
  getAssetThumbnails,
  getBundleThumbnails,
};
