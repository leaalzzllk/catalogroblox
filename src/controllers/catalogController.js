'use strict';

const robloxService = require('../services/robloxService');
const {
  CATEGORY,
  SUBCATEGORY,
  CATALOG_TYPE_SHORTCUTS,
  CATALOG_UI_SECTIONS,
  SORT_TYPE,
  SORT_AGGREGATION,
  ASSET_TYPE_NAMES,
  VALID_LIMITS,
} = require('../config/constants');

const MAX_CATALOG_PAGES = Math.max(1, Number.parseInt(process.env.MAX_CATALOG_PAGES, 10) || 10);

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

function resolveLimit(value) {
  if (value === undefined || value === null || value === '') return undefined;
  const numeric = Number(value);
  if (Number.isNaN(numeric)) return undefined;
  const limit = Math.round(numeric);
  return VALID_LIMITS.includes(limit) ? limit : undefined;
}

function resolveRigType(value) {
  if (value === undefined || value === null || value === '') return undefined;

  const numeric = Number(value);
  if (!Number.isNaN(numeric)) {
    return numeric === 1 || numeric === 15 ? 1 : numeric === 0 || numeric === 6 ? 0 : undefined;
  }

  const label = String(value).trim().toLowerCase();
  if (label === 'r15' || label === '15') return 1;
  if (label === 'r6' || label === '6') return 0;

  return undefined;
}

function parseNumericIds(query, keys) {
  const idsParam = getQueryParam(query, ...keys);
  if (idsParam === undefined || idsParam === null || idsParam === '') return null;

  const ids = Array.from(
    new Set(
      String(idsParam)
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value > 0)
    )
  );

  return ids.length > 0 ? ids : null;
}

function parseCatalogIds(query) {
  return parseNumericIds(query, [
    'ids',
    'Ids',
    'id',
    'Id',
    'assetId',
    'assetIds',
    'AssetId',
    'AssetIds',
    'bundleId',
    'bundleIds',
    'BundleId',
    'BundleIds',
    'itemId',
    'itemIds',
    'ItemId',
    'ItemIds',
    'animationPackId',
    'animationPackIds',
    'animationPackId',
    'animationBundleId',
    'animationBundleIds',
    'AnimationPackId',
    'AnimationPackIds',
    'AnimationBundleId',
    'AnimationBundleIds',
  ]);
}

function parseAnimationIds(query) {
  return parseNumericIds(query, ['animationIds', 'animationids', 'animationId', 'animationid', 'AnimationIds', 'AnimationId', 'publicAnimationIds', 'publicAnimationId', 'PublicAnimationIds', 'PublicAnimationId']);
}

function getSearchText(query) {
  return getQueryParam(query, 'keyword', 'Keyword', 'q', 'Q', 'search', 'Search', 'query', 'Query') || null;
}

function getBooleanQuery(query, ...keys) {
  const value = getQueryParam(query, ...keys);
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  const normalized = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  return undefined;
}

function shouldSkipThumbnails(query) {
  const explicitSkip = getBooleanQuery(query, 'skipThumbnails', 'skipthumbs', 'skipThumbs');
  if (explicitSkip !== undefined) {
    return explicitSkip;
  }

  const explicitInclude = getBooleanQuery(query, 'includeThumbnails', 'withThumbnails', 'thumbnails');
  if (explicitInclude !== undefined) {
    return !explicitInclude;
  }

  if (query.thumbSize !== undefined || query.thumbsize !== undefined || query.thumbnail !== undefined || query.thumbnails !== undefined) {
    return false;
  }

  return true;
}

function shouldUseLightPayload(query) {
  return getQueryParam(query, 'light', 'Light') === 'true' || getQueryParam(query, 'light', 'Light') === '1';
}

function shouldUseLazyThumbnails(query) {
  return getQueryParam(query, 'lazy', 'Lazy', 'lazyLoad', 'lazyLoadImages', 'thumbnailLoading') === 'true'
    || getQueryParam(query, 'lazy', 'Lazy', 'lazyLoad', 'lazyLoadImages', 'thumbnailLoading') === '1';
}

function shouldUseBackgroundPaging(query) {
  return getQueryParam(query, 'background', 'Background', 'prefetch', 'prefetchNextPage') === 'true'
    || getQueryParam(query, 'background', 'Background', 'prefetch', 'prefetchNextPage') === '1';
}

function getPageNumber(query, fallback = 1) {
  const raw = getQueryParam(query, 'page', 'Page');
  if (raw === undefined || raw === null || raw === '') {
    return fallback;
  }

  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    return fallback;
  }

  return value;
}

function orderItemsBySearchText(items, searchText) {
  if (!searchText) {
    return items;
  }

  const normalizedText = String(searchText).trim().toLowerCase();
  if (!normalizedText) {
    return items;
  }

  return [...items].sort((a, b) => {
    const score = (item) => {
      const name = String(item.name || '').toLowerCase();
      const id = String(item.id || '').toLowerCase();
      if (id === normalizedText) return 0;
      if (name === normalizedText) return 1;
      if (name.startsWith(normalizedText)) return 2;
      if (name.includes(normalizedText)) return 3;
      return 4;
    };

    return score(a) - score(b);
  });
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
  const explicitMinPrice = getQueryParam(query, 'minPrice', 'MinPrice', 'priceMin') !== undefined ? Number(getQueryParam(query, 'minPrice', 'MinPrice', 'priceMin')) : undefined;
  const explicitMaxPrice = getQueryParam(query, 'maxPrice', 'MaxPrice', 'priceMax') !== undefined ? Number(getQueryParam(query, 'maxPrice', 'MaxPrice', 'priceMax')) : undefined;
  const includeNotForSale = getQueryParam(query, 'includeNotForSale', 'includeNotForSale', 'includeNotForSale') === 'true' || getQueryParam(query, 'includeNotForSale', 'includeNotForSale', 'includeNotForSale') === '1';
  const assetTypeValue = getQueryParam(query, 'assetType', 'AssetType') !== undefined ? Number(getQueryParam(query, 'assetType', 'AssetType')) : undefined;
  const creatorIdValue = getQueryParam(query, 'creatorId', 'CreatorId', 'creatorTargetId', 'CreatorTargetId');
  const creatorNameValue = getQueryParam(query, 'creatorName', 'CreatorName');
  const bundleTypeValue = getQueryParam(query, 'bundleType', 'BundleType', 'bundleTypes', 'BundleTypes');
  const sortValue = getQueryParam(query, 'sort', 'sortType', 'Sort', 'SortType');
  const aggregationValue = getQueryParam(query, 'aggregation', 'sortAggregation', 'Aggregation', 'SortAggregation');
  const limitValue = getQueryParam(query, 'pageSize', 'pageSize', 'limit', 'Limit');
  const cursorValue = getQueryParam(query, 'pageToken', 'pageToken', 'cursor', 'Cursor');
  const includeOffSaleValue = getQueryParam(query, 'includeOffSale', 'IncludeOffSale', 'includeOffsale', 'IncludeOffsale');
  const rigTypeValue = getQueryParam(query, 'rigType', 'RigType', 'humanoidRigType', 'HumanoidRigType', 'avatarRigType', 'AvatarRigType');

  const normalizedBundleType = bundleTypeValue === undefined || bundleTypeValue === null || bundleTypeValue === '' ? undefined : Number(String(bundleTypeValue).split(',')[0]);
  const normalizedRigType = resolveRigType(rigTypeValue);

  const params = {
    Keyword: getQueryParam(query, 'keyword', 'Keyword', 'q', 'Q'),
    Category: categoryValue !== undefined ? resolveEnum(CATEGORY, categoryValue, undefined) : undefined,
    Subcategory: overrides.subcategory !== undefined ? overrides.subcategory : subcategoryValue !== undefined ? resolveEnum(SUBCATEGORY, subcategoryValue, undefined) : undefined,
    CreatorTargetId: creatorIdValue !== undefined ? Number(creatorIdValue) : (getQueryParam(query, 'creatorTargetId', 'CreatorTargetId') ? Number(getQueryParam(query, 'creatorTargetId', 'CreatorTargetId')) : undefined),
    CreatorType: getQueryParam(query, 'creatorType', 'CreatorType') ? (() => {
      const creatorTypeValue = String(getQueryParam(query, 'creatorType', 'CreatorType'));
      const numericValue = Number(creatorTypeValue);
      if (Number.isNaN(numericValue)) {
        return creatorTypeValue.toLowerCase() === 'group' ? 2 : 1;
      }
      return numericValue;
    })() : undefined,
    CreatorName: creatorNameValue || undefined,
    MinPrice: explicitMinPrice !== undefined ? explicitMinPrice : paid && !free ? 1 : undefined,
    MaxPrice: explicitMaxPrice !== undefined ? explicitMaxPrice : free && !paid ? 0 : undefined,
    IncludeNotForSale: includeNotForSale || (includeOffSaleValue !== undefined ? String(includeOffSaleValue).toLowerCase() === 'true' || String(includeOffSaleValue).toLowerCase() === '1' : undefined),
    AssetType: assetTypeValue !== undefined && Number.isInteger(assetTypeValue) ? assetTypeValue : undefined,
    BundleType: Number.isInteger(normalizedBundleType) ? normalizedBundleType : undefined,
    HumanoidRigType: normalizedRigType !== undefined ? normalizedRigType : undefined,
    SortType: overrides.SortType !== undefined ? overrides.SortType : resolveEnum(SORT_TYPE, sortValue, SORT_TYPE.relevance),
    SortAggregation: overrides.SortAggregation !== undefined ? overrides.SortAggregation : resolveEnum(SORT_AGGREGATION, aggregationValue, SORT_AGGREGATION.alltime),
    Limit: resolveLimit(limitValue),
    Cursor: cursorValue,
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
async function attachThumbnails(items, thumbSize, skipThumbnails = false, preferLight = false, lazyMode = false) {
  if (skipThumbnails || preferLight) {
    return items.map((item) => ({
      ...item,
      thumbnail: lazyMode ? { url: null, state: 'loading' } : null,
    }));
  }

  const assetIds = items.filter((i) => i.itemType === 'Asset').map((i) => i.id);
  const bundleIds = items.filter((i) => i.itemType === 'Bundle').map((i) => i.id);

  const thumbByAsset = new Map();
  const thumbByBundle = new Map();

  const assetTask = (async () => {
    if (assetIds.length === 0) {
      return { data: { data: [] } };
    }

    try {
      return await robloxService.getAssetThumbnails({ assetIds, size: thumbSize });
    } catch (err) {
      console.warn('[WARN] getAssetThumbnails failed, continuing without asset thumbnails:', err.message);
      return { data: { data: [] } };
    }
  })();

  const bundleTask = (async () => {
    if (bundleIds.length === 0) {
      return { data: { data: [] } };
    }

    try {
      return await robloxService.getBundleThumbnails({ bundleIds, size: thumbSize });
    } catch (err) {
      const isNotFound = err.status === 404 || String(err.message).toLowerCase().includes('not found');
      if (isNotFound) {
        console.warn('[WARN] getBundleThumbnails returned 404; continuing without bundle thumbnails.');
      } else {
        console.warn('[WARN] getBundleThumbnails failed, continuing without bundle thumbnails:', err.message);
      }

      try {
        return await robloxService.getAssetThumbnails({ assetIds: bundleIds, size: thumbSize });
      } catch (fallbackErr) {
        return { data: { data: [] } };
      }
    }
  })();

  const [assetResponse, bundleResponse] = await Promise.all([assetTask, bundleTask]);

  (assetResponse.data.data || []).forEach((t) => thumbByAsset.set(t.targetId, t));
  (bundleResponse.data.data || []).forEach((t) => thumbByBundle.set(t.targetId, t));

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
const ITEM_UI_SECTION_BY_ASSET_TYPE = {
  2: 'tshirts',
  8: 'hats',
  11: 'shirts',
  12: 'pants',
  17: 'heads',
  18: 'faces',
  19: 'gear',
  25: 'corpo',
  26: 'corpo',
  27: 'torso',
  28: 'bracoDireito',
  29: 'bracoEsquerdo',
  30: 'pernaEsquerda',
  31: 'pernaDireita',
  41: 'cabelo',
  42: 'maquiagem',
  43: 'neckaccessories',
  44: 'shoulderaccessories',
  45: 'frontaccessories',
  46: 'backaccessories',
  47: 'waistaccessories',
  48: 'animationpacks',
  49: 'animationpacks',
  50: 'animationpacks',
  51: 'animationpacks',
  52: 'animationpacks',
  53: 'animationpacks',
  54: 'animationpacks',
  55: 'animationpacks',
  56: 'animationpacks',
  61: 'emotes',
};

const SUBCATEGORY_UI_SECTION_MAP = {
  [SUBCATEGORY.hats]: 'hats',
  [SUBCATEGORY.hairaccessories]: 'cabelo',
  [SUBCATEGORY.faces]: 'faces',
  [SUBCATEGORY.shirts]: 'shirts',
  [SUBCATEGORY.tshirts]: 'tshirts',
  [SUBCATEGORY.pants]: 'pants',
  [SUBCATEGORY.accessories]: 'acessorios',
  [SUBCATEGORY.avataranimations]: 'animacoes',
  [SUBCATEGORY.animationbundles]: 'animationpacks',
  [SUBCATEGORY.emoteanimations]: 'emotes',
  [SUBCATEGORY.headaccessories]: 'headaccessories',
  [SUBCATEGORY.faceaccessories]: 'maquiagem',
  [SUBCATEGORY.neckaccessories]: 'neckaccessories',
  [SUBCATEGORY.shoulderaccessories]: 'shoulderaccessories',
  [SUBCATEGORY.frontaccessories]: 'frontaccessories',
  [SUBCATEGORY.backaccessories]: 'backaccessories',
  [SUBCATEGORY.waistaccessories]: 'waistaccessories',
  [SUBCATEGORY.gear]: 'gear',
  [SUBCATEGORY.bundles]: 'bundles',
  [SUBCATEGORY.clothing]: 'roupa',
  [SUBCATEGORY.shoesbundles]: 'footwear',
  [SUBCATEGORY.shortsaccessories]: 'shorts',
  [SUBCATEGORY.dressskirtaccessories]: 'skirts',
  [SUBCATEGORY.sweateraccessories]: 'sweaters',
  [SUBCATEGORY.jacketaccessories]: 'layered',
  [SUBCATEGORY.tshirtaccessories]: 'layered',
  [SUBCATEGORY.shirtaccessories]: 'layered',
  [SUBCATEGORY.pantsaccessories]: 'layered',
  [SUBCATEGORY.classictshirts]: 'shirts',
  [SUBCATEGORY.classicshirts]: 'shirts',
  [SUBCATEGORY.classicpants]: 'pants',
  [SUBCATEGORY.dynamicheads]: 'heads',
};

const SECTION_GROUP_BY_UI_SECTION = {
  featured: 'Destaques',
  heads: 'Corpo',
  faces: 'Corpo',
  corpo: 'Corpo',
  torso: 'Corpo',
  bracoDireito: 'Corpo',
  bracoEsquerdo: 'Corpo',
  pernaDireita: 'Corpo',
  pernaEsquerda: 'Corpo',
  hats: 'Acessórios',
  cabelo: 'Acessórios',
  acessorios: 'Acessórios',
  headaccessories: 'Acessórios',
  neckaccessories: 'Acessórios',
  shoulderaccessories: 'Acessórios',
  frontaccessories: 'Acessórios',
  backaccessories: 'Acessórios',
  waistaccessories: 'Acessórios',
  shirts: 'Roupas',
  tshirts: 'Roupas',
  pants: 'Roupas',
  shorts: 'Roupas',
  skirts: 'Roupas',
  dresses: 'Roupas',
  sweaters: 'Roupas',
  layered: 'Roupas',
  footwear: 'Roupas',
  roupa: 'Roupas',
  maquillaje: 'Maquiagem',
  maquiagem: 'Maquiagem',
  emotes: 'Animações',
  animationpacks: 'Animações',
  animacoes: 'Animações',
  bundles: 'Outros',
  gear: 'Outros',
  favorites: 'Destaques',
  unknown: 'Outros',
};

function getUiSection(raw) {
  if (raw.itemType === 'Bundle') {
    const bundleType = raw.bundleType !== undefined ? String(raw.bundleType).toLowerCase() : '';
    if (bundleType.includes('animation')) {
      return 'animationpacks';
    }

    return 'bundles';
  }

  if (raw.subcategory !== undefined && SUBCATEGORY_UI_SECTION_MAP[raw.subcategory]) {
    return SUBCATEGORY_UI_SECTION_MAP[raw.subcategory];
  }

  if (raw.assetType !== undefined && ITEM_UI_SECTION_BY_ASSET_TYPE[raw.assetType]) {
    return ITEM_UI_SECTION_BY_ASSET_TYPE[raw.assetType];
  }

  return 'unknown';
}

function getUiGroup(section) {
  return SECTION_GROUP_BY_UI_SECTION[section] || 'Outros';
}

function normalizeSearchItem(raw) {
  const section = getUiSection(raw);
  const animationAssetTypes = new Set([48, 49, 50, 51, 52, 53, 54, 55, 56]);
  const isEmote = raw.assetType === 61 || String(raw.assetTypeName || '').toLowerCase().includes('emote') || String(raw.name || '').toLowerCase().includes('emote');
  const isAnimation = raw.assetType !== undefined && animationAssetTypes.has(raw.assetType);
  const isAnimationBundle = raw.bundleType !== undefined && String(raw.bundleType).toLowerCase().includes('animation');
  const animationKind = isAnimationBundle ? 'animationpack' : isEmote ? 'emote' : isAnimation ? 'animation' : null;
  const publicAnimationId = animationKind ? (raw.animationId || raw.assetId || raw.id) : null;

  const creatorId = raw.creatorTargetId !== undefined ? raw.creatorTargetId : raw.creatorId || null;
  const creatorName = raw.creatorName || raw.creator || null;
  const creatorType = raw.creatorType || null;

  return {
    id: raw.id,
    name: raw.name,
    description: raw.description || null,
    itemType: raw.itemType,
    assetType: raw.assetType !== undefined ? { id: raw.assetType, name: ASSET_TYPE_NAMES[raw.assetType] || 'Unknown' } : null,
    bundleType: raw.bundleType || null,
    animationId: publicAnimationId,
    publicAnimationId,
    animationKind,
    price: raw.price !== undefined ? raw.price : null,
    priceStatus: raw.priceStatus || null,
    lowestPrice: raw.lowestPrice !== undefined ? raw.lowestPrice : null,
    favoriteCount: raw.favoriteCount !== undefined ? raw.favoriteCount : null,
    purchaseCount: raw.purchaseCount !== undefined ? raw.purchaseCount : null,
    creatorId,
    creatorName,
    creatorType,
    creator: {
      id: creatorId,
      name: creatorName,
      type: creatorType,
      hasVerifiedBadge: raw.creatorHasVerifiedBadge !== undefined ? raw.creatorHasVerifiedBadge : null,
    },
    genres: raw.genres || [],
    itemStatus: raw.itemStatus || [],
    itemRestrictions: raw.itemRestrictions || [],
    uiSection: section,
    uiGroup: getUiGroup(section),
    roblox: raw,
  };
}

function getExpectedSectionsFromCategory(category, subcategory) {
  const possibleSections = new Set();

  if (subcategory !== undefined) {
    const subcategoryToSections = {
      [SUBCATEGORY.hats]: ['hats'],
      [SUBCATEGORY.hairaccessories]: ['cabelo'],
      [SUBCATEGORY.faces]: ['faces'],
      [SUBCATEGORY.shirts]: ['shirts'],
      [SUBCATEGORY.tshirts]: ['tshirts'],
      [SUBCATEGORY.pants]: ['pants'],
      [SUBCATEGORY.accessories]: ['acessorios'],
      [SUBCATEGORY.avataranimations]: ['animationpacks', 'emotes'],
      [SUBCATEGORY.animationbundles]: ['animationpacks'],
      [SUBCATEGORY.emoteanimations]: ['emotes'],
      [SUBCATEGORY.headaccessories]: ['headaccessories'],
      [SUBCATEGORY.neckaccessories]: ['neckaccessories'],
      [SUBCATEGORY.shoulderaccessories]: ['shoulderaccessories'],
      [SUBCATEGORY.frontaccessories]: ['frontaccessories'],
      [SUBCATEGORY.backaccessories]: ['backaccessories'],
      [SUBCATEGORY.waistaccessories]: ['waistaccessories'],
      [SUBCATEGORY.gear]: ['gear'],
      [SUBCATEGORY.bundles]: ['bundles'],
      [SUBCATEGORY.clothing]: ['roupa'],
    };

    const sections = subcategoryToSections[subcategory];
    if (sections) {
      sections.forEach((section) => possibleSections.add(section));
    }
  }

  if (possibleSections.size === 0 && category !== undefined) {
    switch (category) {
      case CATEGORY.clothing:
        ['roupa', 'shirts', 'tshirts', 'pants', 'faces'].forEach((s) => possibleSections.add(s));
        break;
      case CATEGORY.accessories:
        ['acessorios', 'cabelo', 'headaccessories', 'faceaccessories', 'neckaccessories', 'shoulderaccessories', 'frontaccessories', 'backaccessories', 'waistaccessories'].forEach((s) => possibleSections.add(s));
        break;
      case CATEGORY.avataranimations:
        ['animationpacks', 'emotes'].forEach((s) => possibleSections.add(s));
        break;
      case CATEGORY.gear:
        possibleSections.add('gear');
        break;
      case CATEGORY.collectibles:
        possibleSections.add('bundles');
        break;
      default:
        break;
    }
  }

  return possibleSections.size > 0 ? Array.from(possibleSections) : null;
}

function getExpectedSectionsForShortcut(type, shortcut) {
  if (!shortcut) {
    return null;
  }

  const typeKey = String(type || '').toLowerCase();
  if (typeKey === 'favorites' || typeKey === 'favoritos' || shortcut.category === CATEGORY.all || shortcut.category === CATEGORY.featured) {
    return null;
  }

  return getExpectedSectionsFromCategory(shortcut.category, shortcut.subcategory);
}

function getExpectedSectionsFromQuery(query, overrides = {}) {
  const categoryValue = getQueryParam(query, 'category', 'Category', 'categoryName', 'categoryname');
  const subcategoryValue = getQueryParam(query, 'subcategory', 'Subcategory', 'subcategoryName', 'subcategoryname');

  const category = categoryValue !== undefined ? resolveEnum(CATEGORY, categoryValue, undefined) : undefined;
  const subcategory = overrides.subcategory !== undefined
    ? overrides.subcategory
    : subcategoryValue !== undefined
      ? resolveEnum(SUBCATEGORY, subcategoryValue, undefined)
      : undefined;

  return getExpectedSectionsFromCategory(category, subcategory);
}

function filterItemsByExpectedSections(items, expectedSections) {
  if (!Array.isArray(expectedSections) || expectedSections.length === 0) {
    return items;
  }

  const expected = new Set(expectedSections);
  return items.filter((item) => expected.has(item.uiSection));
}

function normalizeRequestedId(value) {
  const numeric = Number(value);
  return Number.isInteger(numeric) && numeric > 0 ? numeric : null;
}

function buildAvatarPayload(equippedItems = {}) {
  const slots = {
    hat: 'hat',
    hair: 'hair',
    face: 'face',
    torso: 'torso',
    animation: 'animation',
    emote: 'emote',
    shirt: 'shirt',
    pants: 'pants',
  };

  const equipped = Object.fromEntries(
    Object.entries(slots)
      .filter(([slot]) => equippedItems[slot] !== undefined)
      .map(([slot, label]) => [label, { id: equippedItems[slot], slot: label, type: label }]),
  );

  return {
    equipped,
    summary: {
      totalEquipped: Object.keys(equipped).length,
      slots: Object.keys(equipped),
    },
  };
}

function matchesRequestedAnimationId(item, requestedAnimationIds) {
  if (!requestedAnimationIds || requestedAnimationIds.length === 0) {
    return false;
  }

  const candidates = [
    item.publicAnimationId,
    item.animationId,
    item.roblox && item.roblox.animationId,
    item.roblox && item.roblox.assetId,
    item.id,
  ].filter((value) => value !== undefined && value !== null && value !== '');

  return candidates.some((candidate) => requestedAnimationIds.includes(normalizeRequestedId(candidate)));
}

async function resolveItemsByIds(ids, publicAnimationIds = []) {
  const normalizedIds = Array.from(new Set((ids || []).map(normalizeRequestedId).filter(Boolean)));
  const normalizedPublicAnimationIds = Array.from(new Set((publicAnimationIds || []).map(normalizeRequestedId).filter(Boolean)));

  const resolvedItems = [];
  const seenItemKeys = new Set();

  const addResolvedItem = (raw) => {
    if (!raw) {
      return;
    }

    const item = normalizeSearchItem(raw);
    const itemKey = `${item.itemType}:${item.id}`;
    if (!seenItemKeys.has(itemKey)) {
      seenItemKeys.add(itemKey);
      resolvedItems.push(item);
    }
  };

  if (normalizedIds.length > 0) {
    const requestedItems = normalizedIds.flatMap((id) => [
      { itemType: 'Asset', id },
      { itemType: 'Bundle', id },
    ]);

    const { data } = await robloxService.getItemsDetails(requestedItems);
    const rawItems = Array.isArray(data.data) ? data.data : [];
    const itemByIdType = new Map();

    rawItems.forEach((raw) => {
      const key = `${raw.itemType}:${raw.id}`;
      if (!itemByIdType.has(key)) {
        itemByIdType.set(key, raw);
      }
    });

    normalizedIds.forEach((id) => {
      const assetKey = `Asset:${id}`;
      const bundleKey = `Bundle:${id}`;
      const selected = itemByIdType.get(assetKey) || itemByIdType.get(bundleKey);
      if (selected) {
        addResolvedItem(selected);
      }
    });
  }

  if (normalizedPublicAnimationIds.length === 0) {
    return resolvedItems;
  }

  const unresolvedAnimationIds = normalizedPublicAnimationIds.filter((requestedId) => !resolvedItems.some((item) => {
    const candidates = [
      item.publicAnimationId,
      item.animationId,
      item.roblox && item.roblox.animationId,
      item.roblox && item.roblox.assetId,
      item.id,
    ].filter((value) => value !== undefined && value !== null && value !== '');

    return candidates.some((candidate) => Number(candidate) === requestedId);
  }));

  if (unresolvedAnimationIds.length === 0) {
    return resolvedItems;
  }

  const animationLookupItems = unresolvedAnimationIds.map((id) => ({ itemType: 'Asset', id }));
  const { data: resolvedAnimationData } = await robloxService.getItemsDetails(animationLookupItems);
  const animationItems = Array.isArray(resolvedAnimationData.data) ? resolvedAnimationData.data : [];

  animationItems.forEach(addResolvedItem);

  if (animationItems.length === unresolvedAnimationIds.length) {
    return resolvedItems;
  }

  const { data: searchResult } = await robloxService.searchCatalog({
    Category: CATEGORY.avataranimations,
    Subcategory: SUBCATEGORY.avataranimations,
    Limit: 100,
    SortType: SORT_TYPE.relevance,
    SortAggregation: SORT_AGGREGATION.alltime,
  });

  const fallbackItems = (searchResult.data || []).map(normalizeSearchItem).filter((item) => matchesRequestedAnimationId(item, unresolvedAnimationIds));

  fallbackItems.forEach(addResolvedItem);

  return resolvedItems;
}

async function respondWithItemsByIds(res, ids, thumbSize, expectedSections = null, searchText = null, skipThumbnails = false, publicAnimationIds = [], lightPayload = false, lazyMode = false) {
  const orderedItems = await resolveItemsByIds(ids, publicAnimationIds);
  const filteredItems = filterItemsByExpectedSections(orderedItems, expectedSections);
  const rankedItems = orderItemsBySearchText(filteredItems, searchText);
  const itemsWithThumbs = await attachThumbnails(rankedItems, thumbSize, skipThumbnails, lightPayload, lazyMode);

  const payloadItems = lightPayload
    ? itemsWithThumbs.map((item) => ({
        id: item.id,
        name: item.name,
        itemType: item.itemType,
        price: item.price,
        creatorId: item.creatorId,
        creatorName: item.creatorName,
        creatorType: item.creatorType,
        uiSection: item.uiSection,
        thumbnail: item.thumbnail,
      }))
    : itemsWithThumbs;

  res.json({
    keyword: null,
    count: payloadItems.length,
    items: payloadItems,
  });
}

async function getItemsByIds(req, res, next) {
  try {
    const requestData = { ...(req.body || {}), ...(req.query || {}) };
    const searchText = getSearchText(requestData);
    const catalogIds = parseCatalogIds(requestData);
    const animationIds = parseAnimationIds(requestData);
    const ids = Array.from(new Set([...(catalogIds || [])]));
    const publicAnimationIds = animationIds || [];
    const expectedSections = getExpectedSectionsFromQuery(requestData);
    const skipThumbnails = shouldSkipThumbnails(requestData);
    const lightPayload = shouldUseLightPayload(requestData);
    const lazyMode = shouldUseLazyThumbnails(requestData);

    const orderedItems = await resolveItemsByIds(ids, publicAnimationIds);
    const filteredItems = filterItemsByExpectedSections(orderedItems, expectedSections);
    const rankedItems = orderItemsBySearchText(filteredItems, searchText);
    const itemsWithThumbs = await attachThumbnails(rankedItems, requestData.thumbSize, skipThumbnails, lightPayload, lazyMode);

    const payloadItems = lightPayload
      ? itemsWithThumbs.map((item) => ({
          id: item.id,
          name: item.name,
          itemType: item.itemType,
          price: item.price,
          creatorId: item.creatorId,
          creatorName: item.creatorName,
          creatorType: item.creatorType,
          uiSection: item.uiSection,
          thumbnail: item.thumbnail,
        }))
      : itemsWithThumbs;

    res.json({
      keyword: null,
      count: payloadItems.length,
      items: payloadItems,
    });
  } catch (err) {
    next(err);
  }
}

function getCatalogMetadata(req, res) {
  const sections = CATALOG_UI_SECTIONS;
  res.json({
    categories: Object.entries(CATEGORY).map(([name, id]) => ({ name, id })),
    subcategories: Object.entries(SUBCATEGORY).map(([name, id]) => ({ name, id })),
    sortTypes: Object.entries(SORT_TYPE).map(([name, id]) => ({ name, id })),
    sortAggregations: Object.entries(SORT_AGGREGATION).map(([name, id]) => ({ name, id })),
    assetTypes: Object.entries(ASSET_TYPE_NAMES).map(([id, name]) => ({ id: Number(id), name })),
    sections,
    shortcuts: Object.entries(CATALOG_TYPE_SHORTCUTS).map(([type, value]) => ({
      type,
      category: value.category,
      subcategory: value.subcategory,
      route: value.route,
      query: value.query,
    })),
  });
}

async function respondWithSearch(res, params, thumbSize, expectedSections = null, searchText = null, skipThumbnails = false, lightPayload = false, lazyMode = false, backgroundPaging = false, page = 1) {
  const { data: searchResult } = await robloxService.searchCatalog(params);
  const items = (searchResult.data || []).map(normalizeSearchItem);
  const filteredItems = filterItemsByExpectedSections(items, expectedSections);
  const orderedItems = orderItemsBySearchText(filteredItems, searchText);
  const itemsWithThumbs = await attachThumbnails(orderedItems, thumbSize, skipThumbnails, lightPayload, lazyMode);

  const payloadItems = lightPayload
    ? itemsWithThumbs.map((item) => ({
        id: item.id,
        name: item.name,
        itemType: item.itemType,
        price: item.price,
        creatorId: item.creatorId,
        creatorName: item.creatorName,
        creatorType: item.creatorType,
        uiSection: item.uiSection,
        thumbnail: item.thumbnail,
      }))
    : itemsWithThumbs;

  res.json({
    keyword: searchResult.keyword || params.Keyword || null,
    count: payloadItems.length,
    nextPageCursor: searchResult.nextPageCursor || null,
    previousPageCursor: searchResult.previousPageCursor || null,
    page,
    background: backgroundPaging,
    hasMore: Boolean(searchResult.nextPageCursor),
    items: payloadItems,
  });
}

async function respondWithSearchPages(res, params, thumbSize, maxPages = 5, flat = false, desiredItemCount = null, expectedSections = null, searchText = null, skipThumbnails = false, lightPayload = false, lazyMode = false, backgroundPaging = false) {
  const pagesData = [];
  const allItems = [];
  const seenIds = new Set();
  const seenCursors = new Set();
  let cursor = params.Cursor || null;
  let totalCount = 0;
  let lastNextPageCursor = null;
  let lastPreviousPageCursor = null;

  for (let page = 0; page < maxPages; page += 1) {
    const pageParams = { ...params };
    if (cursor !== null) {
      if (seenCursors.has(cursor)) {
        break;
      }
      seenCursors.add(cursor);
      pageParams.Cursor = cursor;
    } else {
      delete pageParams.Cursor;
    }

    const { data: searchResult } = await robloxService.searchCatalog(pageParams);
    const items = (searchResult.data || []).map(normalizeSearchItem);
    const filteredItems = filterItemsByExpectedSections(items, expectedSections);
    const orderedItems = orderItemsBySearchText(filteredItems, searchText);
    const uniqueItems = orderedItems.filter((item) => {
      const itemKey = `${item.itemType || 'unknown'}:${item.id}`;
      if (seenIds.has(itemKey)) {
        return false;
      }
      seenIds.add(itemKey);
      return true;
    });
    const sourceNextPageCursor = searchResult.nextPageCursor || null;
    const nextPageCursor = sourceNextPageCursor && !seenCursors.has(sourceNextPageCursor)
      ? sourceNextPageCursor
      : null;
    const itemsWithThumbs = await attachThumbnails(uniqueItems, thumbSize, skipThumbnails, lightPayload, lazyMode);

    const payloadItems = lightPayload
      ? itemsWithThumbs.map((item) => ({
          id: item.id,
          name: item.name,
          itemType: item.itemType,
          price: item.price,
          creatorId: item.creatorId,
          creatorName: item.creatorName,
          creatorType: item.creatorType,
          uiSection: item.uiSection,
          thumbnail: item.thumbnail,
        }))
      : itemsWithThumbs;

    pagesData.push({
      page: page + 1,
      count: payloadItems.length,
      nextPageCursor,
      previousPageCursor: searchResult.previousPageCursor || null,
      items: payloadItems,
    });

    totalCount += itemsWithThumbs.length;

    if (flat) {
      allItems.push(...payloadItems);
    }

    lastPreviousPageCursor = searchResult.previousPageCursor || null;

    if (!nextPageCursor) {
      lastNextPageCursor = null;
      break;
    }
    lastNextPageCursor = nextPageCursor;
    cursor = nextPageCursor;
  }

  const response = {
    keyword: params.Keyword || params.keyword || params.q || null,
    totalCount: flat && desiredItemCount !== null ? Math.min(totalCount, desiredItemCount) : totalCount,
    pages: pagesData.length,
    maxPages: Math.min(maxPages, MAX_CATALOG_PAGES),
    page: getPageNumber(params, 1),
    background: backgroundPaging,
    nextPageCursor: lastNextPageCursor,
    previousPageCursor: lastPreviousPageCursor,
    hasMore: Boolean(lastNextPageCursor),
  };

  if (flat) {
    response.items = desiredItemCount !== null ? allItems.slice(0, desiredItemCount) : allItems;
  } else {
    response.results = pagesData;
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
    const searchText = getSearchText(req.query);
    const catalogIds = parseCatalogIds(req.query);
    const animationIds = parseAnimationIds(req.query);
    const skipThumbnails = shouldSkipThumbnails(req.query);
    const lightPayload = shouldUseLightPayload(req.query);
    const lazyMode = shouldUseLazyThumbnails(req.query);
    const backgroundPaging = shouldUseBackgroundPaging(req.query);
    const ids = Array.from(new Set([...(catalogIds || [])]));

    if (ids.length > 0 || (animationIds && animationIds.length > 0)) {
      const expectedSections = getExpectedSectionsFromQuery(req.query);
      await respondWithItemsByIds(res, ids, req.query.thumbSize, expectedSections, searchText, skipThumbnails, animationIds || [], lightPayload, lazyMode);
      return;
    }

    const params = buildSearchParams(req.query);
    const maxPages = req.query.maxPages !== undefined
      ? Math.min(MAX_CATALOG_PAGES, Math.max(0, Math.floor(Number(req.query.maxPages) || 0)))
      : 1;
    const flat = req.query.flat === 'true' || req.query.flat === '1' || req.query.maxPages === undefined;
    const desiredItemCount = req.query.maxPages === undefined ? 20 : null;
    const page = getPageNumber(req.query, 1);

    if (maxPages > 1) {
      await respondWithSearchPages(res, params, req.query.thumbSize, maxPages, flat, desiredItemCount, null, searchText, skipThumbnails, lightPayload, lazyMode, backgroundPaging);
      return;
    }

    await respondWithSearch(res, params, req.query.thumbSize, null, searchText, skipThumbnails, lightPayload, lazyMode, backgroundPaging, page);
  } catch (err) {
    next(err);
  }
}

async function searchCatalogPages(req, res, next) {
  try {
    const searchText = getSearchText(req.query);
    const catalogIds = parseCatalogIds(req.query);
    const animationIds = parseAnimationIds(req.query);
    const lightPayload = shouldUseLightPayload(req.query);
    const ids = Array.from(new Set([...(catalogIds || [])]));
    const skipThumbnails = shouldSkipThumbnails(req.query);

    if (ids.length > 0 || (animationIds && animationIds.length > 0)) {
      const expectedSections = getExpectedSectionsFromQuery(req.query);
      await respondWithItemsByIds(res, ids, req.query.thumbSize, expectedSections, searchText, skipThumbnails, animationIds || []);
      return;
    }

    const params = buildSearchParams(req.query);
    const maxPages = Math.min(MAX_CATALOG_PAGES, Math.max(1, Math.floor(Number(req.query.maxPages) || 5)));
    const flat = req.query.flat === 'true' || req.query.flat === '1';
    await respondWithSearchPages(res, params, req.query.thumbSize, maxPages, flat, null, null, searchText, skipThumbnails, lightPayload);
  } catch (err) {
    next(err);
  }
}

async function searchCatalogAll(req, res, next) {
  try {
    const searchText = getSearchText(req.query);
    const catalogIds = parseCatalogIds(req.query);
    const animationIds = parseAnimationIds(req.query);
    const skipThumbnails = shouldSkipThumbnails(req.query);
    const lightPayload = shouldUseLightPayload(req.query);
    const ids = Array.from(new Set([...(catalogIds || [])]));

    if (ids.length > 0 || (animationIds && animationIds.length > 0)) {
      const expectedSections = getExpectedSectionsFromQuery(req.query);
      await respondWithItemsByIds(res, ids, req.query.thumbSize, expectedSections, searchText, skipThumbnails, animationIds || [], lightPayload);
      return;
    }

    const params = buildSearchParams(req.query);
    const maxPages = Math.min(MAX_CATALOG_PAGES, Math.max(1, Math.floor(Number(req.query.maxPages) || 10)));
    await respondWithSearchPages(res, params, req.query.thumbSize, maxPages, true, null, null, searchText, skipThumbnails, lightPayload);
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

    const searchText = getSearchText(req.query);
    const catalogIds = parseCatalogIds(req.query);
    const animationIds = parseAnimationIds(req.query);
    const skipThumbnails = shouldSkipThumbnails(req.query);
    const lightPayload = shouldUseLightPayload(req.query);
    const lazyMode = shouldUseLazyThumbnails(req.query);
    const backgroundPaging = shouldUseBackgroundPaging(req.query);
    const expectedSections = getExpectedSectionsForShortcut(type, shortcut);
    const ids = Array.from(new Set([...(catalogIds || [])]));
    if (ids.length > 0 || (animationIds && animationIds.length > 0)) {
      await respondWithItemsByIds(res, ids, req.query.thumbSize, expectedSections, searchText, skipThumbnails, animationIds || [], lightPayload, lazyMode);
      return;
    }

    const params = buildSearchParams(req.query, shortcut);
    const page = getPageNumber(req.query, 1);
    await respondWithSearch(res, params, req.query.thumbSize, expectedSections, searchText, skipThumbnails, lightPayload, lazyMode, backgroundPaging, page);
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
      route: value.route,
      query: value.query,
    })),
  });
}

function listCatalogSections(req, res) {
  res.json({
    sections: CATALOG_UI_SECTIONS,
  });
}

function listCatalogStore(req, res) {
  res.json({
    sections: CATALOG_UI_SECTIONS,
    shortcuts: Object.entries(CATALOG_TYPE_SHORTCUTS).map(([type, value]) => ({
      type,
      route: value.route,
      query: value.query,
      category: value.category,
      subcategory: value.subcategory,
      SortType: value.SortType,
    })),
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
      route: value.route,
      query: value.query,
    })),
    sections: CATALOG_UI_SECTIONS,
  });
}

module.exports = {
  searchCatalog,
  searchCatalogByType,
  searchCatalogPages,
  searchCatalogAll,
  getItemsByIds,
  listCatalogTypes,
  listCatalogSections,
  listCatalogStore,
  listCatalogFilters,
  getCatalogMetadata,
  parseCatalogIds,
  parseAnimationIds,
  buildSearchParams,
  buildAvatarPayload,
  shouldSkipThumbnails,
  MAX_CATALOG_PAGES,
};
