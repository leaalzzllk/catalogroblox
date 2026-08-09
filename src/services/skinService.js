'use strict';

const fs = require('fs');
const path = require('path');

const DATA_FILE = path.resolve(__dirname, '..', '..', 'data', 'skins.json');

function ensureDataFolder() {
  const dir = path.dirname(DATA_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function readStore() {
  ensureDataFolder();
  if (!fs.existsSync(DATA_FILE)) {
    const initial = { skins: [], claims: [], purchases: [], avatarStates: [], outfits: [] };
    fs.writeFileSync(DATA_FILE, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }

  const raw = fs.readFileSync(DATA_FILE, 'utf8');
  try {
    const parsed = JSON.parse(raw);
    return {
      skins: Array.isArray(parsed.skins) ? parsed.skins : [],
      claims: Array.isArray(parsed.claims) ? parsed.claims : [],
      purchases: Array.isArray(parsed.purchases) ? parsed.purchases : [],
      avatarStates: Array.isArray(parsed.avatarStates) ? parsed.avatarStates : [],
      outfits: Array.isArray(parsed.outfits) ? parsed.outfits : [],
    };
  } catch (err) {
    return { skins: [], claims: [], purchases: [], avatarStates: [], outfits: [] };
  }
}

function writeStore(store) {
  ensureDataFolder();
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), 'utf8');
}

function generateSkinCode(existingCodes = new Set()) {
  let code;
  do {
    code = Math.random().toString(36).slice(2, 10).toUpperCase();
  } while (existingCodes.has(code));
  return code;
}

function getSkinByCode(code) {
  const store = readStore();
  return store.skins.find((skin) => skin.code === String(code).toUpperCase()) || null;
}

function listSkins(filters = {}) {
  const store = readStore();
  return store.skins.filter((skin) => {
    if (filters.creator && String(skin.creator || '').toLowerCase() !== String(filters.creator).toLowerCase()) {
      return false;
    }
    if (filters.rarity && String(skin.rarity || '').toLowerCase() !== String(filters.rarity).toLowerCase()) {
      return false;
    }
    if (filters.tag) {
      const tag = String(filters.tag).toLowerCase();
      if (!Array.isArray(skin.tags) || !skin.tags.some((t) => String(t).toLowerCase() === tag)) {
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
      const haystack = [skin.name, skin.description, skin.creator, ...(skin.tags || [])].filter(Boolean).join(' ').toLowerCase();
      if (!haystack.includes(search)) {
        return false;
      }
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

function normalizeIdList(value) {
  if (Array.isArray(value)) {
    return Array.from(new Set(value.map((id) => Number(id)).filter(Number.isInteger)));
  }
  if (typeof value === 'string') {
    return Array.from(new Set(value.split(/[,\s]+/).filter(Boolean).map((id) => Number(id)).filter(Number.isInteger)));
  }
  return [];
}

function createSkin(data) {
  const store = readStore();
  const existingCodes = new Set(store.skins.map((skin) => skin.code));
  const code = generateSkinCode(existingCodes);
  const animationIds = normalizeIdList(data.animations || data.animationIds || data.animationId || data.emotes || data.emoteIds);
  const emoteIds = normalizeIdList(data.emotes || data.emoteIds || data.emoteId);
  const animationPackIds = normalizeIdList(data.animationPacks || data.animationPackIds || data.animationPackId || data.animationBundles || data.animationBundleIds);
  const skin = {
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

  store.skins.push(skin);
  writeStore(store);
  return skin;
}

function claimSkin(code, userId) {
  const store = readStore();
  const skin = store.skins.find((item) => item.code === String(code).toUpperCase());
  if (!skin) return null;

  const normalizedUserId = String(userId || '').trim();
  if (!normalizedUserId) return null;

  const existing = store.claims.find(
    (claim) => claim.code === skin.code && claim.userId === normalizedUserId,
  );
  if (existing) return existing;

  const claim = {
    code: skin.code,
    userId: normalizedUserId,
    claimedAt: new Date().toISOString(),
  };

  store.claims.push(claim);
  writeStore(store);
  return claim;
}

function purchaseSkin(code, userId) {
  const store = readStore();
  const skin = store.skins.find((item) => item.code === String(code).toUpperCase());
  if (!skin) return null;

  const normalizedUserId = String(userId || '').trim();
  if (!normalizedUserId) return null;

  const existing = store.purchases.find(
    (purchase) => purchase.code === skin.code && purchase.userId === normalizedUserId,
  );
  if (existing) return existing;

  const purchase = {
    code: skin.code,
    userId: normalizedUserId,
    purchasedAt: new Date().toISOString(),
  };

  store.purchases.push(purchase);
  writeStore(store);

  const state = getOrCreateAvatarState(normalizedUserId, store);
  if (state && !state.inventory.some((entry) => entry.code === skin.code)) {
    state.inventory.push({
      code: skin.code,
      bodyPart: skin.bodyPart || 'avatar',
      acquiredAt: new Date().toISOString(),
      itemType: skin.emotes?.length ? 'emote' : skin.animationPacks?.length ? 'animationpack' : 'avatar',
    });
    writeStore(store);
  }

  return purchase;
}

function equipSkin(code, userId) {
  const store = readStore();
  const skin = store.skins.find((item) => item.code === String(code).toUpperCase());
  if (!skin) return null;

  const normalizedUserId = String(userId || '').trim();
  if (!normalizedUserId) return null;

  const equippedBy = Array.isArray(skin.equippedBy) ? skin.equippedBy : [];
  if (!equippedBy.includes(normalizedUserId)) {
    equippedBy.push(normalizedUserId);
    skin.equippedBy = equippedBy;
    skin.equipped = true;
    writeStore(store);
  }

  return { code: skin.code, userId: normalizedUserId, equippedAt: new Date().toISOString() };
}

function unequipSkin(code, userId) {
  const store = readStore();
  const skin = store.skins.find((item) => item.code === String(code).toUpperCase());
  if (!skin) return false;

  const normalizedUserId = String(userId || '').trim();
  if (!normalizedUserId) return false;

  const equippedBy = Array.isArray(skin.equippedBy) ? skin.equippedBy : [];
  skin.equippedBy = equippedBy.filter((entry) => entry !== normalizedUserId);
  skin.equipped = skin.equippedBy.length > 0;
  writeStore(store);
  return true;
}

function listUserPurchases(userId) {
  if (!userId) return [];
  const store = readStore();
  return store.purchases.filter((purchase) => purchase.userId === String(userId));
}

function getOrCreateAvatarState(userId, store = null) {
  const activeStore = store || readStore();
  const normalizedUserId = String(userId || '').trim();
  if (!normalizedUserId) return null;

  if (!Array.isArray(activeStore.avatarStates)) {
    activeStore.avatarStates = [];
  }

  let state = activeStore.avatarStates.find((entry) => entry.userId === normalizedUserId);
  if (!state) {
    state = { userId: normalizedUserId, inventory: [], equipped: {} };
    activeStore.avatarStates.push(state);
    if (!store) {
      writeStore(activeStore);
    }
  }

  return state;
}

function listAvatarInventory(userId) {
  const state = getOrCreateAvatarState(userId);
  if (!state) return [];

  const store = readStore();
  return state.inventory.map((entry) => {
    const skin = store.skins.find((item) => item.code === entry.code);
    return skin ? { ...entry, skin } : entry;
  });
}

function equipAvatarItem(userId, item) {
  const store = readStore();
  const state = getOrCreateAvatarState(userId, store);
  if (!state) return null;

  const normalizedCode = String(item.code || '').toUpperCase();
  const bodyPart = String(item.bodyPart || item.bodypart || item.slot || 'avatar');
  const itemType = String(item.itemType || item.type || 'avatar').toLowerCase();
  const slot = itemType === 'emote' ? 'emote' : itemType === 'animationpack' || itemType === 'animation' ? 'animation' : bodyPart;

  if (!state.inventory.some((entry) => entry.code === normalizedCode)) {
    state.inventory.push({ code: normalizedCode, bodyPart: slot, acquiredAt: new Date().toISOString(), itemType });
  }

  state.equipped[slot] = { code: normalizedCode, bodyPart: slot, itemType };
  writeStore(store);
  return state.equipped[slot];
}

function unequipAvatarItem(userId, bodyPart) {
  const store = readStore();
  const state = getOrCreateAvatarState(userId, store);
  if (!state) return false;

  const normalizedBodyPart = String(bodyPart || 'avatar');
  if (state.equipped[normalizedBodyPart]) {
    delete state.equipped[normalizedBodyPart];
    writeStore(store);
    return true;
  }
  return false;
}

function getAvatarPreview(userId) {
  const state = getOrCreateAvatarState(userId);
  if (!state) return { userId, equipped: {} };

  const store = readStore();
  const equipped = Object.fromEntries(
    Object.entries(state.equipped).map(([bodyPart, item]) => {
      const skin = store.skins.find((entry) => entry.code === String(item.code || '').toUpperCase());
      return [bodyPart, skin ? { ...item, skin } : item];
    }),
  );

  return {
    userId,
    equipped,
    inventory: listAvatarInventory(userId),
    summary: {
      totalEquipped: Object.keys(equipped).length,
      totalInventory: (listAvatarInventory(userId) || []).length,
      slots: Object.keys(equipped),
    },
  };
}

function getAvatarBuilderState(userId) {
  const preview = getAvatarPreview(userId);
  const equippedEntries = Object.entries(preview.equipped || {});

  return {
    userId: preview.userId,
    equipped: Object.fromEntries(
      equippedEntries.map(([bodyPart, item]) => [bodyPart, {
        code: item.code,
        bodyPart,
        name: item.skin ? item.skin.name : null,
        category: item.skin ? item.skin.category : null,
        thumbnail: item.skin ? item.skin.avatarPreview || null : null,
      }]),
    ),
    inventory: (preview.inventory || []).map((item) => ({
      code: item.code,
      bodyPart: item.bodyPart || item.skin?.bodyPart || null,
      name: item.skin ? item.skin.name : null,
      category: item.skin ? item.skin.category : null,
      thumbnail: item.skin ? item.skin.avatarPreview || null : null,
    })),
    summary: {
      totalEquipped: equippedEntries.length,
      totalInventory: (preview.inventory || []).length,
      slots: equippedEntries.map(([bodyPart]) => bodyPart),
    },
  };
}

function listUserClaims(userId) {
  if (!userId) return [];
  const store = readStore();
  return store.claims.filter((claim) => claim.userId === String(userId));
}

function createOutfit(data) {
  const store = readStore();
  const shareCode = `${Math.random().toString(36).slice(2, 8).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const outfit = {
    id: `${Date.now()}`,
    name: data.name || 'Outfit sem nome',
    userId: String(data.userId || '').trim() || null,
    shareCode,
    items: Array.isArray(data.items) ? data.items.map((item) => ({
      code: String(item.code || '').toUpperCase(),
      bodyPart: String(item.bodyPart || item.bodypart || item.slot || 'avatar'),
      purchased: false,
    })) : [],
    favorites: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  if (!Array.isArray(store.outfits)) {
    store.outfits = [];
  }

  store.outfits.push(outfit);
  writeStore(store);
  return outfit;
}

function getOutfitByCode(shareCode) {
  const store = readStore();
  if (!Array.isArray(store.outfits)) return null;
  const normalizedShareCode = String(shareCode || '').trim().toUpperCase();
  return store.outfits.find((outfit) => String(outfit.shareCode || '').trim().toUpperCase() === normalizedShareCode) || null;
}

function testOutfit(shareCode, userId) {
  const outfit = getOutfitByCode(shareCode);
  if (!outfit) return null;

  const preview = {
    userId: String(userId || '').trim(),
    equipped: Object.fromEntries(outfit.items.map((item) => [item.bodyPart, { code: item.code, bodyPart: item.bodyPart }])),
  };

  return { outfit, preview };
}

function purchaseOutfit(shareCode, userId) {
  const outfit = getOutfitByCode(shareCode);
  if (!outfit) return { success: false, reason: 'outfit_not_found' };

  const normalizedUserId = String(userId || '').trim();
  if (!normalizedUserId) return { success: false, reason: 'invalid_user' };

  const purchasedItems = outfit.items.map((item) => ({
    ...item,
    userId: normalizedUserId,
    purchasedAt: new Date().toISOString(),
  }));

  return { success: true, outfitCode: outfit.shareCode, purchasedItems, userId: normalizedUserId };
}

function favoriteOutfit(shareCode, userId) {
  const outfit = getOutfitByCode(shareCode);
  if (!outfit) return { success: false, reason: 'outfit_not_found' };

  const normalizedUserId = String(userId || '').trim();
  if (!normalizedUserId) return { success: false, reason: 'invalid_user' };

  if (!Array.isArray(outfit.favorites)) {
    outfit.favorites = [];
  }

  if (!outfit.favorites.includes(normalizedUserId)) {
    outfit.favorites.push(normalizedUserId);
  }

  const store = readStore();
  const storedOutfit = store.outfits.find((entry) => String(entry.shareCode || '').trim().toUpperCase() === String(shareCode || '').trim().toUpperCase());
  if (storedOutfit) {
    storedOutfit.favorites = outfit.favorites;
    writeStore(store);
  }

  return { success: true, outfitCode: outfit.shareCode, favorites: outfit.favorites };
}

function updateOutfit(shareCode, payload) {
  const store = readStore();
  const outfit = store.outfits.find((entry) => String(entry.shareCode || '').trim().toUpperCase() === String(shareCode || '').trim().toUpperCase());
  if (!outfit) return null;

  if (payload.name !== undefined) outfit.name = payload.name;
  if (payload.items !== undefined) {
    outfit.items = Array.isArray(payload.items) ? payload.items.map((item) => ({
      code: String(item.code || '').toUpperCase(),
      bodyPart: String(item.bodyPart || item.bodypart || item.slot || 'avatar'),
      purchased: false,
    })) : [];
  }
  outfit.updatedAt = new Date().toISOString();
  writeStore(store);
  return outfit;
}

function listUserOutfits(userId) {
  const store = readStore();
  const normalizedUserId = String(userId || '').trim();
  if (!normalizedUserId) return [];
  return (store.outfits || []).filter((outfit) => outfit.userId === normalizedUserId);
}

module.exports = {
  getSkinByCode,
  listSkins,
  createSkin,
  claimSkin,
  purchaseSkin,
  equipSkin,
  unequipSkin,
  getOrCreateAvatarState,
  listAvatarInventory,
  equipAvatarItem,
  unequipAvatarItem,
  getAvatarPreview,
  getAvatarBuilderState,
  listUserClaims,
  listUserPurchases,
  createOutfit,
  getOutfitByCode,
  testOutfit,
  purchaseOutfit,
  favoriteOutfit,
  updateOutfit,
  listUserOutfits,
};
