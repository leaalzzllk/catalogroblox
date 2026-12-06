const test = require('node:test');
const assert = require('node:assert/strict');
const robloxService = require('../src/services/robloxService');
const catalogController = require('../src/controllers/catalogController');

function upstreamError(status, headers = {}) {
  const error = new Error(`upstream ${status}`);
  error.response = {
    status,
    statusText: `Status ${status}`,
    headers,
    data: { errors: [{ message: `upstream ${status}` }] },
  };
  return error;
}

test('interpreta Retry-After em segundos e em data HTTP', () => {
  assert.equal(robloxService.parseRetryAfter('2', 1000), 2000);
  assert.equal(robloxService.parseRetryAfter(new Date(3000).toUTCString(), 1000), 2000);
  assert.equal(robloxService.parseRetryAfter('invalid', 1000), null);
});

test('aguarda antes de repetir um 429 mesmo com Retry-After zero', async () => {
  let attempts = 0;
  const startedAt = Date.now();
  const result = await robloxService.requestWithRetry(async () => {
    attempts += 1;
    if (attempts === 1) {
      throw upstreamError(429, { 'retry-after': '0' });
    }
    return 'ok';
  }, 'test429', 1, `test-429-${Date.now()}`);

  assert.equal(result, 'ok');
  assert.equal(attempts, 2);
  assert.ok(Date.now() - startedAt >= 200);
});

test('interrompe a paginação quando a origem repete um cursor sem alterar o token', async () => {
  const originalSearchCatalog = robloxService.searchCatalog;
  const calls = [];
  robloxService.searchCatalog = async (params) => {
    calls.push(params.Cursor);
    if (!params.Cursor) {
      return {
        data: {
          keyword: 'hat',
          data: [
            { id: 7, itemType: 'Asset', name: 'Asset 7' },
            { id: 7, itemType: 'Bundle', name: 'Bundle 7' },
          ],
          nextPageCursor: 'opaque_cursor_token',
        },
      };
    }

    return {
      data: {
        keyword: 'hat',
        data: [
          { id: 7, itemType: 'Asset', name: 'Asset 7 duplicate' },
          { id: 8, itemType: 'Bundle', name: 'Bundle 8' },
        ],
        nextPageCursor: 'opaque_cursor_token',
      },
    };
  };

  try {
    const response = {
      json(payload) {
        this.payload = payload;
      },
    };
    await catalogController.searchCatalogPages(
      { query: { maxPages: '8', skipThumbnails: 'true' } },
      response,
      (error) => {
        throw error;
      },
    );

    assert.deepEqual(calls, [undefined, 'opaque_cursor_token']);
    assert.equal(response.payload.pages, 2);
    assert.equal(response.payload.nextPageCursor, null);
    assert.equal(response.payload.results[1].nextPageCursor, null);
    assert.equal(response.payload.results[0].count + response.payload.results[1].count, 3);
    assert.deepEqual(
      response.payload.results.flatMap((page) => page.items.map((item) => `${item.itemType}:${item.id}`)),
      ['Asset:7', 'Bundle:7', 'Bundle:8'],
    );
  } finally {
    robloxService.searchCatalog = originalSearchCatalog;
  }
});

test('limita a busca agregada ao maximo de paginas configurado', async () => {
  const originalSearchCatalog = robloxService.searchCatalog;
  const calls = [];
  robloxService.searchCatalog = async (params) => {
    calls.push(params.Cursor);
    return {
      data: {
        data: [],
        nextPageCursor: `opaque_${calls.length}`,
      },
    };
  };

  try {
    const response = {
      json(payload) {
        this.payload = payload;
      },
    };
    await catalogController.searchCatalogAll(
      { query: { maxPages: '99', skipThumbnails: 'true' } },
      response,
      (error) => {
        throw error;
      },
    );

    assert.equal(calls.length, catalogController.MAX_CATALOG_PAGES);
    assert.equal(response.payload.pages, catalogController.MAX_CATALOG_PAGES);
    assert.equal(response.payload.maxPages, catalogController.MAX_CATALOG_PAGES);
  } finally {
    robloxService.searchCatalog = originalSearchCatalog;
  }
});

test('limita o processamento simultaneo de chamadas ao upstream', async () => {
  let active = 0;
  let peak = 0;
  const host = `test-concurrency-${Date.now()}`;

  await Promise.all(Array.from({ length: 10 }, () => robloxService.requestWithRetry(async () => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    active -= 1;
    return true;
  }, 'testConcurrency', 0, host)));

  assert.ok(peak <= robloxService.getProtectionStats().maxConcurrency);
  assert.equal(peak, Math.min(10, robloxService.getProtectionStats().maxConcurrency));
});

test('abre circuit breaker apos falhas transitorias consecutivas', async () => {
  const host = `test-circuit-${Date.now()}`;
  let attempts = 0;
  let opened = false;

  for (let index = 0; index < 20 && !opened; index += 1) {
    try {
      await robloxService.requestWithRetry(async () => {
        attempts += 1;
        throw upstreamError(503);
      }, 'testCircuit', 0, host);
    } catch (error) {
      opened = error.message.includes('temporariamente indisponivel');
    }
  }

  assert.equal(opened, true);
  const attemptsAtOpen = attempts;
  await assert.rejects(
    robloxService.requestWithRetry(async () => {
      attempts += 1;
    }, 'testCircuit', 0, host),
    (error) => error.status === 503,
  );
  assert.equal(attempts, attemptsAtOpen);
});
