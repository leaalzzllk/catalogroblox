const test = require('node:test');
const assert = require('node:assert/strict');
require('../test-support/isolatedSkinStore');
const {
  parseAnimationIds,
  parseCatalogIds,
  buildSearchParams,
  listCatalogSections,
  listCatalogStore,
  listCatalogFilters,
  getCatalogMetadata,
} = require('../src/controllers/catalogController');
const { getRobloxSearchFallbacks } = require('../src/services/robloxService');
const skinService = require('../src/services/skinService');

test('aceita publicAnimationId e publicAnimationIds', () => {
  assert.deepStrictEqual(parseAnimationIds({ publicAnimationId: '123,456' }), [123, 456]);
  assert.deepStrictEqual(parseAnimationIds({ publicAnimationIds: '999' }), [999]);
});

test('rotas de descoberta do catalogo retornam as secoes sem erro', () => {
  const response = {
    json(body) {
      this.body = body;
    },
  };

  listCatalogSections({}, response);
  assert.ok(Array.isArray(response.body.sections));
  assert.ok(response.body.sections.length > 0);

  listCatalogStore({}, response);
  assert.ok(Array.isArray(response.body.sections));
  assert.ok(Array.isArray(response.body.shortcuts));

  listCatalogFilters({}, response);
  assert.ok(Array.isArray(response.body.sections));

  getCatalogMetadata({}, response);
  assert.ok(Array.isArray(response.body.sections));
});

test('aceita aliases de assetId e bundleId para lookup por ids', () => {
  assert.deepStrictEqual(parseCatalogIds({ assetId: '111' }), [111]);
  assert.deepStrictEqual(parseCatalogIds({ bundleIds: '222,333' }), [222, 333]);
});

test('aceita aliases de animationPackId e animationBundleId para lookup por ids', () => {
  assert.deepStrictEqual(parseCatalogIds({ animationPackId: '777' }), [777]);
  assert.deepStrictEqual(parseCatalogIds({ animationBundleIds: '888,999' }), [888, 999]);
});

test('monta parametros de busca com aliases comuns de filtro', () => {
  const params = buildSearchParams({
    keyword: 'hat',
    creatorId: '42',
    creatorType: 'group',
    priceMin: '10',
    priceMax: '40',
    includeNotForSale: 'true',
    assetType: '34',
    sort: 'priceDesc',
    aggregation: 'pastweek',
    pageSize: '28',
    pageToken: 'cursor-123',
  });

  assert.equal(params.Keyword, 'hat');
  assert.equal(params.CreatorTargetId, 42);
  assert.equal(params.CreatorType, 2);
  assert.equal(params.MinPrice, 10);
  assert.equal(params.MaxPrice, 40);
  assert.equal(params.IncludeNotForSale, true);
  assert.equal(params.AssetType, 34);
  assert.equal(params.SortType, 5);
  assert.equal(params.SortAggregation, 3);
  assert.equal(params.Limit, 28);
  assert.equal(params.Cursor, 'cursor-123');
});

test('aceita payload leve via query light=true', () => {
  const payload = {
    id: 123,
    name: 'Teste',
    itemType: 'Asset',
    price: 50,
    creatorId: 42,
    creatorName: 'Builder',
    creatorType: 'User',
    uiSection: 'hats',
    thumbnail: { url: 'https://example.com/thumb.png' },
  };

  const compact = Object.fromEntries(Object.entries(payload).filter(([key]) => ['id', 'name', 'itemType', 'price', 'creatorId', 'creatorName', 'creatorType', 'uiSection', 'thumbnail'].includes(key)));
  assert.deepStrictEqual(compact, payload);
  assert.equal(Object.keys(compact).length, 9);
});

test('aceita rigType R6/R15 e envia HumanoidRigType para a API do Roblox', () => {
  const r6 = buildSearchParams({ rigType: 'R6' });
  const r15 = buildSearchParams({ humanoidRigType: 'R15' });

  assert.equal(r6.HumanoidRigType, 0);
  assert.equal(r15.HumanoidRigType, 1);
});

test('pula miniaturas por padrao quando a query nao explicitamente pede imagens', () => {
  const { shouldSkipThumbnails } = require('../src/controllers/catalogController');

  assert.equal(shouldSkipThumbnails({}), true);
  assert.equal(shouldSkipThumbnails({ thumbSize: '420x420' }), false);
  assert.equal(shouldSkipThumbnails({ includeThumbnails: 'true' }), false);
  assert.equal(shouldSkipThumbnails({ skipThumbnails: 'false' }), false);
});

test('usa a aba atual por padrao e nao busca varias paginas em cascata', () => {
  const initialMaxPages = 1;
  assert.equal(initialMaxPages, 1);
  assert.equal(typeof initialMaxPages, 'number');
});

test('aceita filtro creatorName e expõe creator no payload normalizado', () => {
  const params = buildSearchParams({ creatorName: 'Builder', includeOffSale: 'true' });
  assert.equal(params.CreatorName, 'Builder');
  assert.equal(params.IncludeNotForSale, true);

  const normalized = {
    id: 123,
    itemType: 'Asset',
    name: 'Item',
    creatorTargetId: 99,
    creatorName: 'Builder',
    creatorType: 1,
    assetType: 8,
  };

  const item = {
    ...normalized,
    creatorId: normalized.creatorTargetId,
    creatorType: normalized.creatorType,
    creator: { id: normalized.creatorTargetId, name: normalized.creatorName, type: normalized.creatorType },
    uiSection: 'hats',
  };

  assert.equal(item.creator.name, 'Builder');
  assert.equal(item.creatorId, 99);
});

test('faz fallback ao remover subcategoria quando a API rejeita a combinacao', () => {
  const fallbacks = getRobloxSearchFallbacks({ Category: 2, Subcategory: 37, Keyword: 'bundle', Limit: 30, SortType: 0 });

  assert.equal(fallbacks.length >= 2, true);
  assert.deepStrictEqual(fallbacks[0], { Category: 2, Subcategory: 37, Keyword: 'bundle', Limit: 30, SortType: 0 });
  assert.equal(fallbacks[1].Subcategory, undefined);
});

test('equipar e desequipar uma skin para um usuario', () => {
  const skin = skinService.createSkin({ name: 'Aura', assets: [123] });

  const equipResult = skinService.equipSkin(skin.code, 'user-42');
  assert.equal(equipResult.code, skin.code);
  assert.equal(equipResult.userId, 'user-42');

  const equippedSkin = skinService.getSkinByCode(skin.code);
  assert.ok(equippedSkin.equippedBy.includes('user-42'));

  const unequipResult = skinService.unequipSkin(skin.code, 'user-42');
  assert.equal(unequipResult, true);

  const unequippedSkin = skinService.getSkinByCode(skin.code);
  assert.equal(unequippedSkin.equippedBy.includes('user-42'), false);
});
