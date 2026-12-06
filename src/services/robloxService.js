'use strict';

const axios = require('axios');
const { ROBLOX_HOSTS } = require('../config/constants');
const { getOrSet, getOrSetThumbnail } = require('./cacheService');

function getIntegerSetting(name, fallback, minimum = 0) {
  const parsed = Number.parseInt(process.env[name], 10);
  return Number.isInteger(parsed) && parsed >= minimum ? parsed : fallback;
}

const TIMEOUT = parseInt(process.env.ROBLOX_REQUEST_TIMEOUT_MS, 10) || 4000;
const MAX_RETRIES = getIntegerSetting('ROBLOX_MAX_RETRIES', 2);
const MAX_CONCURRENCY = getIntegerSetting('ROBLOX_MAX_CONCURRENCY', 4, 1);
const MAX_QUEUE = getIntegerSetting('ROBLOX_MAX_QUEUE', 100);
const MAX_QUEUE_WAIT_MS = getIntegerSetting('ROBLOX_QUEUE_WAIT_TIMEOUT_MS', 5000, 1);
const MAX_RETRY_WAIT_MS = getIntegerSetting('ROBLOX_MAX_RETRY_WAIT_MS', 3000, 250);
const CIRCUIT_FAILURE_THRESHOLD = getIntegerSetting('ROBLOX_CIRCUIT_FAILURE_THRESHOLD', 5, 1);
const CIRCUIT_RESET_MS = getIntegerSetting('ROBLOX_CIRCUIT_RESET_MS', 30000, 1000);
const MIN_429_RETRY_DELAY_MS = 250;
const upstreamQueue = [];
const circuits = new Map();
let activeRequests = 0;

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
    const robloxErrors = err.response.data && err.response.data.errors;
    const message =
      (robloxErrors && robloxErrors[0] && robloxErrors[0].message) ||
      err.response.statusText ||
      'Erro ao consultar a API do Roblox';
    const wrapped = new Error(`[${context}] ${message}`);
    wrapped.status = err.response.status;
    wrapped.robloxErrors = robloxErrors;
    wrapped.retryAfter = err.response.headers ? err.response.headers['retry-after'] : undefined;
    return wrapped;
  }
  if (Number.isInteger(err.status)) {
    return err;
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

function parseRetryAfter(value, now = Date.now()) {
  if (value === undefined || value === null || value === '') {
    return null;
  }

  const seconds = Number(value);
  if (Number.isFinite(seconds)) {
    return Math.max(0, seconds * 1000);
  }

  const retryAt = Date.parse(value);
  return Number.isNaN(retryAt) ? null : Math.max(0, retryAt - now);
}

function createUpstreamError(message, status, retryAfter) {
  const error = new Error(message);
  error.status = status;
  if (retryAfter !== undefined) {
    error.retryAfter = String(retryAfter);
  }
  return error;
}

async function acquireUpstreamSlot() {
  if (activeRequests < MAX_CONCURRENCY) {
    activeRequests += 1;
    return;
  }

  if (upstreamQueue.length >= MAX_QUEUE) {
    const error = createUpstreamError(
      'Fila de requisicoes ao Roblox cheia.',
      503,
      Math.ceil(MAX_QUEUE_WAIT_MS / 1000),
    );
    error.code = 'UPSTREAM_QUEUE_FULL';
    throw error;
  }

  await new Promise((resolve, reject) => {
    const waiter = {
      resolve: () => {
        clearTimeout(waiter.timer);
        resolve();
      },
      reject,
      timer: null,
    };
    waiter.timer = setTimeout(() => {
      const queueIndex = upstreamQueue.indexOf(waiter);
      if (queueIndex !== -1) {
        upstreamQueue.splice(queueIndex, 1);
        const error = createUpstreamError(
          'Tempo maximo de espera na fila do Roblox excedido.',
          503,
          Math.ceil(MAX_QUEUE_WAIT_MS / 1000),
        );
        error.code = 'UPSTREAM_QUEUE_FULL';
        waiter.reject(error);
      }
    }, MAX_QUEUE_WAIT_MS);
    upstreamQueue.push(waiter);
  });
}

function releaseUpstreamSlot() {
  const next = upstreamQueue.shift();
  if (next) {
    next.resolve();
  } else {
    activeRequests -= 1;
  }
}

async function withUpstreamSlot(requestFn) {
  await acquireUpstreamSlot();
  try {
    return await requestFn();
  } finally {
    releaseUpstreamSlot();
  }
}

function getCircuit(host) {
  if (!circuits.has(host)) {
    circuits.set(host, { failures: 0, openedAt: null, halfOpenProbe: false });
  }
  return circuits.get(host);
}

function assertCircuitClosed(host) {
  const circuit = getCircuit(host);
  if (circuit.openedAt === null) {
    return;
  }

  const remainingMs = CIRCUIT_RESET_MS - (Date.now() - circuit.openedAt);
  if (remainingMs > 0 || circuit.halfOpenProbe) {
    const retryAfter = Math.max(1, Math.ceil(Math.max(remainingMs, 1000) / 1000));
    throw createUpstreamError('Servico do Roblox temporariamente indisponivel.', 503, retryAfter);
  }

  circuit.halfOpenProbe = true;
}

function recordCircuitSuccess(host) {
  circuits.delete(host);
}

function recordCircuitFailure(host, error) {
  const isTransientFailure = !error.status || error.status === 429 || error.status >= 500;
  const circuit = getCircuit(host);

  if (!isTransientFailure && !circuit.halfOpenProbe) {
    return;
  }

  circuit.failures += 1;
  circuit.halfOpenProbe = false;
  if (circuit.failures >= CIRCUIT_FAILURE_THRESHOLD) {
    circuit.openedAt = Date.now();
  }
}

function getProtectionStats() {
  const now = Date.now();
  return {
    activeRequests,
    queuedRequests: upstreamQueue.length,
    maxConcurrency: MAX_CONCURRENCY,
    circuits: Array.from(circuits.entries()).map(([host, circuit]) => ({
      host,
      state: circuit.openedAt === null ? 'closed' : 'open',
      failures: circuit.failures,
      retryInMs: circuit.openedAt === null ? 0 : Math.max(0, CIRCUIT_RESET_MS - (now - circuit.openedAt)),
    })),
  };
}

async function requestWithRetry(requestFn, context, maxRetries = MAX_RETRIES, host = ROBLOX_HOSTS.catalog) {
  let attempt = 0;

  while (true) {
    assertCircuitClosed(host);
    attempt += 1;
    try {
      const result = await withUpstreamSlot(requestFn);
      recordCircuitSuccess(host);
      return result;
    } catch (err) {
      const normalized = normalizeError(err, context);
      const status = normalized.status;

      if (status >= 400 && status < 500 && status !== 429) {
        recordCircuitSuccess(host);
        throw normalized;
      }

      if (normalized.code === 'UPSTREAM_QUEUE_FULL') {
        throw normalized;
      }

      if (getCircuit(host).halfOpenProbe) {
        recordCircuitFailure(host, normalized);
        throw normalized;
      }

      const shouldRetry = status === 429 || status === 503 || status === 504;

      if (!shouldRetry || attempt > maxRetries) {
        recordCircuitFailure(host, normalized);
        throw normalized;
      }

      const exponentialDelay = Math.min(250 * (2 ** (attempt - 1)), MAX_RETRY_WAIT_MS);
      const jitteredDelay = exponentialDelay + Math.random() * Math.min(250, exponentialDelay * 0.25);
      const retryAfterMs = parseRetryAfter(normalized.retryAfter);
      const delay = retryAfterMs !== null
        ? Math.max(MIN_429_RETRY_DELAY_MS, retryAfterMs)
        : jitteredDelay;

      if (delay > MAX_RETRY_WAIT_MS) {
        recordCircuitFailure(host, normalized);
        throw normalized;
      }

      console.warn(`[WARN] ${context} recebeu ${status}, retry ${attempt}/${maxRetries} em ${Math.ceil(delay)}ms`);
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
        }, 'searchCatalog', MAX_RETRIES, ROBLOX_HOSTS.catalog);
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
    return await requestWithRetry(async () => {
      const res = await http.post(`${ROBLOX_HOSTS.catalog}/v1/catalog/items/details`, { items });
      return res.data;
    }, 'getItemsDetails', MAX_RETRIES, ROBLOX_HOSTS.catalog);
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
    return await requestWithRetry(async () => {
      const res = await http.get(`${ROBLOX_HOSTS.thumbnails}/v1/assets`, { params });
      return res.data;
    }, 'getAssetThumbnails', MAX_RETRIES, ROBLOX_HOSTS.thumbnails);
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
    return await requestWithRetry(async () => {
      const res = await http.get(`${ROBLOX_HOSTS.thumbnails}/v1/bundles/icons`, { params });
      return res.data;
    }, 'getBundleThumbnails', MAX_RETRIES, ROBLOX_HOSTS.thumbnails);
  });

  return { data, fromCache };
}

module.exports = {
  getRobloxSearchFallbacks,
  parseRetryAfter,
  requestWithRetry,
  getProtectionStats,
  searchCatalog,
  getItemsDetails,
  getAssetThumbnails,
  getBundleThumbnails,
};
