const test = require('node:test');
const assert = require('node:assert/strict');
const cacheService = require('../src/services/cacheService');

test('compartilha a mesma busca enquanto ela esta em andamento', async () => {
  const key = `single-flight-${Date.now()}-${Math.random()}`;
  let fetchCount = 0;
  let resolveFetch;
  const fetchPromise = new Promise((resolve) => {
    resolveFetch = resolve;
  });
  const fetchFn = () => {
    fetchCount += 1;
    return fetchPromise;
  };

  const first = cacheService.getOrSet(key, fetchFn);
  const second = cacheService.getOrSet(key, fetchFn);
  resolveFetch({ items: [1, 2, 3] });

  const [firstResult, secondResult] = await Promise.all([first, second]);
  assert.equal(fetchCount, 1);
  assert.deepEqual(firstResult.data, { items: [1, 2, 3] });
  assert.deepEqual(secondResult.data, { items: [1, 2, 3] });
  assert.equal([firstResult, secondResult].filter((result) => result.fromCache).length, 1);
});
