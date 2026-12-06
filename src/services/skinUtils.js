'use strict';

function normalizeIdList(value) {
  if (Array.isArray(value)) {
    return Array.from(new Set(value.map((id) => Number(id)).filter(Number.isInteger)));
  }
  if (typeof value === 'string') {
    return Array.from(new Set(value.split(/[,\s]+/).filter(Boolean).map((id) => Number(id)).filter(Number.isInteger)));
  }
  return [];
}

function createSkinRecord(data, code) {
  const animationIds = normalizeIdList(data.animations || data.animationIds || data.animationId || data.emotes || data.emoteIds);
  const emoteIds = normalizeIdList(data.emotes || data.emoteIds || data.emoteId);
  const animationPackIds = normalizeIdList(data.animationPacks || data.animationPackIds || data.animationPackId || data.animationBundles || data.animationBundleIds);
  return {
    code,
    name: data.name || 'Skin sem nome',
    description: data.description || null,
    creator: data.creator || data.owner || null,
    price: Number.isFinite(Number(data.price)) ? Number(data.price) : 0,
    currency: data.currency || 'coins',
    rarity: data.rarity || 'common',
    type: data.type || 'avatar',
    category: data.category || 'avatar',
    bodyPart: data.bodyPart || data.bodypart || data.slot || data.part || 'avatar',
    tags: Array.isArray(data.tags) ? data.tags.map((tag) => String(tag)) : (Array.isArray(data.categories) ? data.categories.map((tag) => String(tag)) : []),
    isFree: data.isFree === true || data.isFree === 'true' || Number(data.price) === 0,
    equipped: data.equipped === true || data.equipped === 'true',
    avatarPreview: data.avatarPreview || null,
    equippedBy: [],
    assets: normalizeIdList(data.assets || data.assetIds || data.assetId),
    bundles: normalizeIdList(data.bundles || data.bundleIds || data.bundleId),
    animations: animationIds,
    emotes: emoteIds,
    animationPacks: animationPackIds,
    metadata: data.metadata || {},
    createdAt: new Date().toISOString(),
  };
}

function filterSkins(skins, filters = {}) {
  return skins.filter((skin) => {
    if (filters.creator && String(skin.creator || '').toLowerCase() !== String(filters.creator).toLowerCase()) {
      return false;
    }
    if (filters.rarity && String(skin.rarity || '').toLowerCase() !== String(filters.rarity).toLowerCase()) {
      return false;
    }
    if (filters.tag) {
      const tag = String(filters.tag).toLowerCase();
      if (!Array.isArray(skin.tags) || !skin.tags.some((value) => String(value).toLowerCase() === tag)) {
        return false;
      }
    }
    if (filters.type && String(skin.type || 'avatar').toLowerCase() !== String(filters.type).toLowerCase()) {
      return false;
    }
    if (filters.category && String(skin.category || 'avatar').toLowerCase() !== String(filters.category).toLowerCase()) {
      return false;
    }
    if (filters.search) {
      const search = String(filters.search).toLowerCase();
      const haystack = [skin.name, skin.description, skin.creator, ...(skin.tags || [])]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    if (filters.isFree !== undefined && Boolean(skin.isFree) !== Boolean(filters.isFree)) {
      return false;
    }
    if (filters.minPrice !== undefined && Number(skin.price) < filters.minPrice) {
      return false;
    }
    if (filters.maxPrice !== undefined && Number(skin.price) > filters.maxPrice) {
      return false;
    }
    return true;
  });
}

function normalizeOutfitItems(items) {
  return Array.isArray(items) ? items.map((item) => ({
    code: String(item.code || '').toUpperCase(),
    bodyPart: String(item.bodyPart || item.bodypart || item.slot || 'avatar'),
    purchased: false,
  })) : [];
}

module.exports = {
  normalizeIdList,
  createSkinRecord,
  filterSkins,
  normalizeOutfitItems,
};
