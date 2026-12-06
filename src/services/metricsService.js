'use strict';

const configuredSampleLimit = Number.parseInt(process.env.METRICS_MAX_SAMPLES, 10);
const MAX_SAMPLES = Number.isInteger(configuredSampleLimit)
  ? Math.min(50000, Math.max(100, configuredSampleLimit))
  : 5000;
const MAX_ITEM_METRICS = 5000;
const GENERIC_CATALOG_ROUTES = new Set(['search', 'pages', 'all', 'details', 'items', 'filters', 'types', 'sections', 'store', 'metadata', 'meta']);
const requestSamples = [];
const itemMetrics = new Map();
let sampleWriteIndex = 0;
let totalRequests = 0;

function getRequestCategory(req) {
  const query = { ...(req.query || {}), ...(req.body || {}) };
  const category = query.category || query.categoryName || query.subcategory || query.subcategoryName;
  if (typeof category === 'string' && category.trim()) {
    return category.trim().toLowerCase().slice(0, 80);
  }

  const parts = String(req.path || '').split('/').filter(Boolean);
  const catalogIndex = parts.indexOf('catalog');
  if (catalogIndex === -1 || !parts[catalogIndex + 1]) {
    return 'all';
  }

  const routeType = parts[catalogIndex + 1].toLowerCase();
  return GENERIC_CATALOG_ROUTES.has(routeType) ? 'all' : routeType.slice(0, 80);
}

function getSearchTerm(req) {
  const query = { ...(req.query || {}), ...(req.body || {}) };
  const value = query.keyword || query.Keyword || query.q || query.search || query.query;
  return typeof value === 'string' ? value.trim().toLowerCase().slice(0, 100) : '';
}

function recordItems(items, category, timestamp, observedItemKeys) {
  for (const item of items) {
    if (!item || item.id === undefined || item.id === null) {
      continue;
    }

    const itemType = String(item.itemType || 'Item');
    const key = `${itemType}:${item.id}`;
    observedItemKeys.add(key);
    const current = itemMetrics.get(key) || {
      id: item.id,
      itemType,
      name: typeof item.name === 'string' ? item.name.slice(0, 120) : null,
      count: 0,
      category,
      lastSeen: timestamp,
      source: 'api_observed_requests',
    };
    current.count += 1;
    current.category = item.uiSection || category;
    current.lastSeen = timestamp;
    if (typeof item.name === 'string') {
      current.name = item.name.slice(0, 120);
    }
    itemMetrics.set(key, current);
  }

  while (itemMetrics.size > MAX_ITEM_METRICS) {
    const oldestKey = itemMetrics.keys().next().value;
    itemMetrics.delete(oldestKey);
  }
}

function captureResponseItems(req, body, observedItemKeys) {
  const path = String(req.path || '');
  const isCatalog = path.split('/').includes('catalog');
  const pathParts = path.split('/').filter(Boolean);
  const itemIndex = pathParts.indexOf('item');
  const isItemDetails = itemIndex !== -1 && Boolean(pathParts[itemIndex + 1]);
  if (!isCatalog && !isItemDetails) {
    return;
  }

  const items = [];
  if (Array.isArray(body && body.items)) {
    items.push(...body.items);
  }
  if (Array.isArray(body && body.results)) {
    body.results.forEach((page) => {
      if (page && Array.isArray(page.items)) {
        items.push(...page.items);
      }
    });
  }
  if (isItemDetails && body && body.id !== undefined) {
    items.push(body);
  }

  if (items.length > 0) {
    recordItems(items, getRequestCategory(req), Date.now(), observedItemKeys);
  }
}

function middleware(req, res, next) {
  if (String(req.path || '').startsWith('/admin')) {
    next();
    return;
  }

  const startedAt = process.hrtime.bigint();
  const category = getRequestCategory(req);
  const search = getSearchTerm(req);
  const originalJson = res.json;
  const observedItemKeys = new Set();

  res.json = function jsonWithItemMetrics(body) {
    captureResponseItems(req, body, observedItemKeys);
    return originalJson.call(this, body);
  };

  res.on('finish', () => {
    const timestamp = Date.now();
    totalRequests += 1;
    const sample = {
      timestamp,
      method: req.method,
      path: String(req.path || '').split('?')[0].slice(0, 120),
      status: res.statusCode,
      durationMs: Number(process.hrtime.bigint() - startedAt) / 1e6,
      category,
      search,
      itemKeys: Array.from(observedItemKeys),
    };
    if (requestSamples.length < MAX_SAMPLES) {
      requestSamples.push(sample);
    } else {
      requestSamples[sampleWriteIndex] = sample;
      sampleWriteIndex = (sampleWriteIndex + 1) % MAX_SAMPLES;
    }
  });

  next();
}

function percentile(values, percentileValue) {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(0, Math.ceil(percentileValue * sorted.length) - 1);
  return Number(sorted[index].toFixed(2));
}

function countBy(samples, selector, limit = 10) {
  const counts = new Map();
  samples.forEach((sample) => {
    const key = selector(sample);
    if (key) {
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  });
  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

function getSummary(windowSeconds, cacheStats, upstreamStats) {
  const now = Date.now();
  const cutoff = now - windowSeconds * 1000;
  const samples = requestSamples
    .filter((sample) => sample.timestamp >= cutoff)
    .sort((a, b) => a.timestamp - b.timestamp);
  const durations = samples.map((sample) => sample.durationMs);
  const oldestTimestamp = samples.length > 0
    ? Math.max(cutoff, samples[0].timestamp)
    : now;
  const elapsedMinutes = Math.max(1, (now - oldestTimestamp) / 60000);
  const cacheHits = cacheStats.catalog.hits + cacheStats.thumbnails.hits;
  const cacheMisses = cacheStats.catalog.misses + cacheStats.thumbnails.misses;
  const popularItemCounts = new Map();
  samples.forEach((sample) => {
    sample.itemKeys.forEach((key) => {
      popularItemCounts.set(key, (popularItemCounts.get(key) || 0) + 1);
    });
  });
  const recentItems = Array.from(itemMetrics.values())
    .filter((item) => item.lastSeen >= cutoff)
    .sort((a, b) => b.lastSeen - a.lastSeen)
    .slice(0, 10);

  return {
    periodSeconds: windowSeconds,
    totalRequestsSinceStart: totalRequests,
    sampledRequests: samples.length,
    requestsPerMinute: Number((samples.length / elapsedMinutes).toFixed(2)),
    averageResponseMs: durations.length > 0
      ? Number((durations.reduce((total, duration) => total + duration, 0) / durations.length).toFixed(2))
      : 0,
    latencyMs: {
      p50: percentile(durations, 0.5),
      p95: percentile(durations, 0.95),
      p99: percentile(durations, 0.99),
    },
    errors: {
      http429: samples.filter((sample) => sample.status === 429).length,
      http5xx: samples.filter((sample) => sample.status >= 500).length,
    },
    cache: {
      hits: cacheHits,
      misses: cacheMisses,
      hitRate: cacheHits + cacheMisses > 0
        ? Number(((cacheHits / (cacheHits + cacheMisses)) * 100).toFixed(2))
        : 0,
    },
    popularCategories: countBy(samples, (sample) => sample.category),
    popularSearches: countBy(samples.filter((sample) => sample.search), (sample) => sample.search),
    popularItems: Array.from(popularItemCounts.entries())
      .map(([key, count]) => {
        const item = itemMetrics.get(key);
        return item ? { ...item, count } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.count - a.count || b.lastSeen - a.lastSeen)
      .slice(0, 10),
    recentItems,
    recentFailures: samples
      .filter((sample) => sample.status >= 400)
      .slice(-20)
      .reverse()
      .map(({ timestamp, method, path, status, durationMs }) => ({
        timestamp: new Date(timestamp).toISOString(),
        method,
        path,
        status,
        durationMs: Number(durationMs.toFixed(2)),
      })),
    resources: {
      ...process.memoryUsage(),
      cpuUsageMicros: process.cpuUsage(),
    },
    upstream: upstreamStats,
  };
}

module.exports = { middleware, getSummary };
