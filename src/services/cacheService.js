'use strict';

const NodeCache = require('node-cache');

const DEFAULT_TTL = parseInt(process.env.CACHE_TTL_SECONDS, 10) || 900; // 15 min
const THUMBNAIL_TTL = parseInt(process.env.THUMBNAIL_CACHE_TTL_SECONDS, 10) || 3600; // 1 h

// checkperiod menor que o ttl para varrer chaves expiradas com frequencia razoavel
const cache = new NodeCache({ stdTTL: DEFAULT_TTL, checkperiod: 60, useClones: false });
const thumbnailCache = new NodeCache({ stdTTL: THUMBNAIL_TTL, checkperiod: 120, useClones: false });
const inFlight = new Map();

/**
 * Busca um valor em cache; se nao existir (ou estiver expirado), executa fetchFn,
 * guarda o resultado e o retorna. Evita repetir chamadas identicas para o Roblox.
 */
async function getOrSet(store, key, fetchFn, ttl) {
  const cached = store.get(key);
  if (cached !== undefined) {
    return { data: cached, fromCache: true };
  }

  const storeName = store === thumbnailCache ? 'thumbnail' : 'catalog';
  const flightKey = `${storeName}:${key}`;
  const existingRequest = inFlight.get(flightKey);
  if (existingRequest) {
    return { data: await existingRequest, fromCache: true };
  }

  const request = Promise.resolve()
    .then(fetchFn)
    .then((data) => {
      store.set(key, data, ttl);
      return data;
    });
  inFlight.set(flightKey, request);

  try {
    return { data: await request, fromCache: false };
  } finally {
    if (inFlight.get(flightKey) === request) {
      inFlight.delete(flightKey);
    }
  }
}

module.exports = {
  cache,
  thumbnailCache,
  getOrSet: (key, fetchFn, ttl) => getOrSet(cache, key, fetchFn, ttl),
  getOrSetThumbnail: (key, fetchFn, ttl) => getOrSet(thumbnailCache, key, fetchFn, ttl),
  stats: () => ({
    catalog: cache.getStats(),
    thumbnails: thumbnailCache.getStats(),
  }),
  flushAll: () => {
    cache.flushAll();
    thumbnailCache.flushAll();
  },
};
