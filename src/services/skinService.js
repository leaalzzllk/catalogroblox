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
    const initial = { skins: [], claims: [], purchases: [] };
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
    };
  } catch (err) {
    return { skins: [], claims: [], purchases: [] };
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

function createSkin(data) {
  const store = readStore();
  const existingCodes = new Set(store.skins.map((skin) => skin.code));
  const code = generateSkinCode(existingCodes);
  const skin = {
    code,
    name: data.name || 'Skin sem nome',
    description: data.description || null,
    creator: data.creator || null,
    price: Number.isFinite(Number(data.price)) ? Number(data.price) : 0,
    currency: data.currency || 'coins',
    rarity: data.rarity || 'common',
    tags: Array.isArray(data.tags) ? data.tags.map((tag) => String(tag)) : [],
    isFree: data.isFree === true || data.isFree === 'true',
    assets: Array.isArray(data.assets) ? Array.from(new Set(data.assets.map((id) => Number(id)).filter(Number.isInteger))) : [],
    bundles: Array.isArray(data.bundles) ? Array.from(new Set(data.bundles.map((id) => Number(id)).filter(Number.isInteger))) : [],
    animations: Array.isArray(data.animations) ? Array.from(new Set(data.animations.map((id) => Number(id)).filter(Number.isInteger))) : [],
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
  return purchase;
}

function listUserPurchases(userId) {
  if (!userId) return [];
  const store = readStore();
  return store.purchases.filter((purchase) => purchase.userId === String(userId));
}

function listUserClaims(userId) {
  if (!userId) return [];
  const store = readStore();
  return store.claims.filter((claim) => claim.userId === String(userId));
}

module.exports = {
  getSkinByCode,
  listSkins,
  createSkin,
  claimSkin,
  purchaseSkin,
  listUserClaims,
  listUserPurchases,
};
