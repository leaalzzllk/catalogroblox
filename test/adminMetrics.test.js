const test = require('node:test');
const assert = require('node:assert/strict');
const adminController = require('../src/controllers/adminController');
const metricsService = require('../src/services/metricsService');

function createResponse() {
  return {
    statusCode: 200,
    headers: {},
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    set(name, value) {
      this.headers[name] = value;
      return this;
    },
  };
}

test('desabilita o painel administrativo quando nao ha token configurado', () => {
  const previousToken = process.env.ADMIN_API_TOKEN;
  delete process.env.ADMIN_API_TOKEN;
  const response = createResponse();

  try {
    adminController.authenticateAdmin(
      { get: () => 'Bearer secret' },
      response,
      () => assert.fail('nao deve autorizar sem token configurado'),
    );
    assert.equal(response.statusCode, 503);
    assert.match(response.body.error, /ADMIN_API_TOKEN/);
  } finally {
    if (previousToken === undefined) {
      delete process.env.ADMIN_API_TOKEN;
    } else {
      process.env.ADMIN_API_TOKEN = previousToken;
    }
  }
});

test('desabilita o painel administrativo quando o token configurado e curto demais', () => {
  const previousToken = process.env.ADMIN_API_TOKEN;
  process.env.ADMIN_API_TOKEN = 'short-token';
  const response = createResponse();

  try {
    adminController.authenticateAdmin(
      { get: () => 'Bearer short-token' },
      response,
      () => assert.fail('nao deve autorizar com token curto'),
    );
    assert.equal(response.statusCode, 503);
    assert.match(response.body.error, /pelo menos 32 bytes/);
  } finally {
    if (previousToken === undefined) {
      delete process.env.ADMIN_API_TOKEN;
    } else {
      process.env.ADMIN_API_TOKEN = previousToken;
    }
  }
});

test('autoriza o token correto e rejeita token administrativo incorreto', () => {
  const previousToken = process.env.ADMIN_API_TOKEN;
  process.env.ADMIN_API_TOKEN = 'a-test-token-with-sufficient-length';
  const request = (authorization) => ({ get: () => authorization });

  try {
    let authorized = false;
    adminController.authenticateAdmin(
      request('Bearer a-test-token-with-sufficient-length'),
      createResponse(),
      () => {
        authorized = true;
      },
    );
    assert.equal(authorized, true);

    const response = createResponse();
    adminController.authenticateAdmin(request('Bearer wrong'), response, () => {
      assert.fail('nao deve aceitar token incorreto');
    });
    assert.equal(response.statusCode, 401);
  } finally {
    if (previousToken === undefined) {
      delete process.env.ADMIN_API_TOKEN;
    } else {
      process.env.ADMIN_API_TOKEN = previousToken;
    }
  }
});

test('agrega pesquisas e itens observados sem apresentar dados de vendas', () => {
  const before = metricsService.getSummary(3600, {
    catalog: { hits: 0, misses: 0 },
    thumbnails: { hits: 0, misses: 0 },
  }, {}).sampledRequests;
  const request = {
    path: '/v1/catalog/hats',
    method: 'GET',
    query: { keyword: 'sparkle hat' },
    body: {},
  };
  const response = {
    statusCode: 200,
    on(event, handler) {
      if (event === 'finish') this.finish = handler;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  metricsService.middleware(request, response, () => {});
  response.json({
    items: [{ id: 920001, itemType: 'Asset', name: 'Sparkle Hat', uiSection: 'hats' }],
  });
  response.finish();

  const summary = metricsService.getSummary(3600, {
    catalog: { hits: 1, misses: 1 },
    thumbnails: { hits: 0, misses: 0 },
  }, { activeRequests: 0 });

  assert.equal(summary.sampledRequests, before + 1);
  assert.equal(summary.popularSearches.some((entry) => entry.name === 'sparkle hat'), true);
  assert.equal(summary.popularItems[0].id, 920001);
  assert.equal(summary.popularItems[0].source, 'api_observed_requests');
  assert.equal(summary.cache.hitRate, 50);
});
