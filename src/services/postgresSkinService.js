'use strict';

const crypto = require('crypto');
const {
  createSkinRecord,
  filterSkins,
  normalizeOutfitItems,
} = require('./skinUtils');

const DEFAULT_PLAYER_STATE = { claims: [], purchases: [], avatarState: null };
const PLAYER_ID_PATTERN = /^[1-9]\d{0,19}$/;
let lastGeneratedOutfitId = 0;

function normalizePlayerId(value) {
  const userId = String(value === undefined || value === null ? '' : value).trim();
  if (!PLAYER_ID_PATTERN.test(userId)) {
    const error = new Error('Informe um identificador Roblox numerico valido.');
    error.status = 400;
    error.code = 'INVALID_PLAYER_ID';
    throw error;
  }
  return userId;
}

function toIsoString(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapOutfit(row) {
  return {
    ...row.extra_data,
    id: row.id,
    name: row.name,
    userId: row.owner_id,
    shareCode: row.share_code,
    items: row.items,
    favorites: row.favorites,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function makeShareCode() {
  const source = crypto.randomBytes(8).readBigUInt64BE().toString(36).toUpperCase().padStart(13, '0');
  return `${source.slice(0, 6)}-${source.slice(6, 10)}`;
}

function makeSkinCode() {
  return crypto.randomBytes(8).readBigUInt64BE().toString(36).toUpperCase().padStart(13, '0').slice(0, 8);
}

function makeOutfitId() {
  lastGeneratedOutfitId = Math.max(Date.now(), lastGeneratedOutfitId + 1);
  return String(lastGeneratedOutfitId);
}

function createPostgresSkinService(databaseProvider) {
  const getDatabase = typeof databaseProvider === 'function'
    ? databaseProvider
    : () => databaseProvider;

  async function ensurePlayer(client, userId) {
    await client.query(
      'INSERT INTO players (roblox_user_id) VALUES ($1) ON CONFLICT (roblox_user_id) DO NOTHING',
      [userId],
    );
  }

  async function loadPlayerState(client, userId) {
    await ensurePlayer(client, userId);
    const result = await client.query(
      'SELECT state FROM players WHERE roblox_user_id = $1 FOR UPDATE',
      [userId],
    );
    return result.rows[0].state || { ...DEFAULT_PLAYER_STATE };
  }

  async function savePlayerState(client, userId, state) {
    await client.query(
      'UPDATE players SET state = $2::jsonb, updated_at = NOW() WHERE roblox_user_id = $1',
      [userId, JSON.stringify(state)],
    );
  }

  async function findSkin(client, code, lock = false) {
    const result = await client.query(
      `SELECT data FROM skins WHERE code = $1${lock ? ' FOR UPDATE' : ''}`,
      [String(code || '').trim().toUpperCase()],
    );
    return result.rowCount ? result.rows[0].data : null;
  }

  async function initialize() {
    const database = getDatabase();
    await database.ping();
    const { assertMigrationsCurrent } = require('../db/migrate');
    await assertMigrationsCurrent(database);
  }

  async function health() {
    await getDatabase().ping();
    return { status: 'ok', backend: 'postgresql' };
  }

  return {
    initialize,
    health,

    async getSkinByCode(code) {
      const result = await getDatabase().query(
        'SELECT data FROM skins WHERE code = $1',
        [String(code || '').trim().toUpperCase()],
      );
      return result.rowCount ? result.rows[0].data : null;
    },

    async listSkins(filters = {}) {
      const result = await getDatabase().query('SELECT data FROM skins ORDER BY created_at ASC');
      return filterSkins(result.rows.map((row) => row.data), filters);
    },

    async createSkin(data) {
      const database = getDatabase();
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const code = makeSkinCode();
        const skin = createSkinRecord(data || {}, code);
        const result = await database.query(
          'INSERT INTO skins (code, name, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (code) DO NOTHING RETURNING data',
          [code, skin.name, JSON.stringify(skin)],
        );
        if (result.rowCount) return result.rows[0].data;
      }
      throw new Error('Could not generate a unique skin code.');
    },

    async claimSkin(code, playerId) {
      const userId = normalizePlayerId(playerId);
      return getDatabase().transaction(async (client) => {
        const skin = await findSkin(client, code);
        if (!skin) return null;
        const state = await loadPlayerState(client, userId);
        state.claims = Array.isArray(state.claims) ? state.claims : [];
        const existing = state.claims.find((claim) => claim.code === skin.code && claim.userId === userId);
        if (existing) return existing;
        const claim = { code: skin.code, userId, claimedAt: new Date().toISOString() };
        state.claims.push(claim);
        await savePlayerState(client, userId, state);
        return claim;
      });
    },

    async purchaseSkin(code, playerId) {
      const userId = normalizePlayerId(playerId);
      return getDatabase().transaction(async (client) => {
        const skin = await findSkin(client, code, true);
        if (!skin) return null;
        const state = await loadPlayerState(client, userId);
        state.purchases = Array.isArray(state.purchases) ? state.purchases : [];
        const existing = state.purchases.find((purchase) => purchase.code === skin.code && purchase.userId === userId);
        if (existing) return existing;

        const purchase = { code: skin.code, userId, purchasedAt: new Date().toISOString() };
        state.purchases.push(purchase);
        state.avatarState = state.avatarState || { userId, inventory: [], equipped: {} };
        state.avatarState.inventory = Array.isArray(state.avatarState.inventory) ? state.avatarState.inventory : [];
        if (!state.avatarState.inventory.some((entry) => entry.code === skin.code)) {
          state.avatarState.inventory.push({
            code: skin.code,
            bodyPart: skin.bodyPart || 'avatar',
            acquiredAt: new Date().toISOString(),
            itemType: skin.emotes && skin.emotes.length
              ? 'emote'
              : skin.animationPacks && skin.animationPacks.length ? 'animationpack' : 'avatar',
          });
        }
        await savePlayerState(client, userId, state);
        return purchase;
      });
    },

    async equipSkin(code, playerId) {
      const userId = normalizePlayerId(playerId);
      return getDatabase().transaction(async (client) => {
        const skin = await findSkin(client, code, true);
        if (!skin) return null;
        skin.equippedBy = Array.isArray(skin.equippedBy) ? skin.equippedBy : [];
        if (!skin.equippedBy.includes(userId)) skin.equippedBy.push(userId);
        skin.equipped = true;
        await client.query(
          'UPDATE skins SET data = $2::jsonb WHERE code = $1',
          [skin.code, JSON.stringify(skin)],
        );
        return { code: skin.code, userId, equippedAt: new Date().toISOString() };
      });
    },

    async unequipSkin(code, playerId) {
      const userId = normalizePlayerId(playerId);
      return getDatabase().transaction(async (client) => {
        const skin = await findSkin(client, code, true);
        if (!skin) return false;
        skin.equippedBy = Array.isArray(skin.equippedBy) ? skin.equippedBy : [];
        skin.equippedBy = skin.equippedBy.filter((entry) => entry !== userId);
        skin.equipped = skin.equippedBy.length > 0;
        await client.query(
          'UPDATE skins SET data = $2::jsonb WHERE code = $1',
          [skin.code, JSON.stringify(skin)],
        );
        return true;
      });
    },

    async listUserPurchases(playerId) {
      const userId = normalizePlayerId(playerId);
      const result = await getDatabase().query(
        'SELECT state FROM players WHERE roblox_user_id = $1',
        [userId],
      );
      if (!result.rowCount) return [];
      const purchases = result.rows[0].state.purchases;
      return Array.isArray(purchases) ? purchases : [];
    },

    async getOrCreateAvatarState(playerId) {
      const userId = normalizePlayerId(playerId);
      return getDatabase().transaction(async (client) => {
        const state = await loadPlayerState(client, userId);
        if (!state.avatarState) state.avatarState = { userId, inventory: [], equipped: {} };
        state.avatarState.userId = userId;
        state.avatarState.inventory = Array.isArray(state.avatarState.inventory) ? state.avatarState.inventory : [];
        state.avatarState.equipped = state.avatarState.equipped || {};
        await savePlayerState(client, userId, state);
        return state.avatarState;
      });
    },

    async listAvatarInventory(playerId) {
      const state = await this.getOrCreateAvatarState(playerId);
      const skins = await this.listSkins();
      return state.inventory.map((entry) => {
        const skin = skins.find((item) => item.code === entry.code);
        return skin ? { ...entry, skin } : entry;
      });
    },

    async equipAvatarItem(playerId, item) {
      const userId = normalizePlayerId(playerId);
      return getDatabase().transaction(async (client) => {
        const state = await loadPlayerState(client, userId);
        state.avatarState = state.avatarState || { userId, inventory: [], equipped: {} };
        state.avatarState.inventory = Array.isArray(state.avatarState.inventory) ? state.avatarState.inventory : [];
        state.avatarState.equipped = state.avatarState.equipped || {};

        const normalizedCode = String(item.code || '').toUpperCase();
        const bodyPart = String(item.bodyPart || item.bodypart || item.slot || 'avatar');
        const itemType = String(item.itemType || item.type || 'avatar').toLowerCase();
        const slot = itemType === 'emote'
          ? 'emote'
          : itemType === 'animationpack' || itemType === 'animation' ? 'animation' : bodyPart;

        if (!state.avatarState.inventory.some((entry) => entry.code === normalizedCode)) {
          state.avatarState.inventory.push({
            code: normalizedCode,
            bodyPart: slot,
            acquiredAt: new Date().toISOString(),
            itemType,
          });
        }
        state.avatarState.equipped[slot] = { code: normalizedCode, bodyPart: slot, itemType };
        await savePlayerState(client, userId, state);
        return state.avatarState.equipped[slot];
      });
    },

    async unequipAvatarItem(playerId, bodyPart) {
      const userId = normalizePlayerId(playerId);
      return getDatabase().transaction(async (client) => {
        const state = await loadPlayerState(client, userId);
        state.avatarState = state.avatarState || { userId, inventory: [], equipped: {} };
        state.avatarState.equipped = state.avatarState.equipped || {};
        const normalizedBodyPart = String(bodyPart || 'avatar');
        if (!state.avatarState.equipped[normalizedBodyPart]) return false;
        delete state.avatarState.equipped[normalizedBodyPart];
        await savePlayerState(client, userId, state);
        return true;
      });
    },

    async getAvatarPreview(playerId) {
      const userId = normalizePlayerId(playerId);
      const state = await this.getOrCreateAvatarState(userId);
      const skins = await this.listSkins();
      const equipped = Object.fromEntries(
        Object.entries(state.equipped || {}).map(([bodyPart, item]) => {
          const skin = skins.find((entry) => entry.code === String(item.code || '').toUpperCase());
          return [bodyPart, skin ? { ...item, skin } : item];
        }),
      );
      const inventory = state.inventory.map((entry) => {
        const skin = skins.find((item) => item.code === entry.code);
        return skin ? { ...entry, skin } : entry;
      });

      return {
        userId,
        equipped,
        inventory,
        summary: {
          totalEquipped: Object.keys(equipped).length,
          totalInventory: inventory.length,
          slots: Object.keys(equipped),
        },
      };
    },

    async getAvatarBuilderState(playerId) {
      const preview = await this.getAvatarPreview(playerId);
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
          bodyPart: item.bodyPart || item.skin && item.skin.bodyPart || null,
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
    },

    async listUserClaims(playerId) {
      const userId = normalizePlayerId(playerId);
      const result = await getDatabase().query(
        'SELECT state FROM players WHERE roblox_user_id = $1',
        [userId],
      );
      if (!result.rowCount) return [];
      const claims = result.rows[0].state.claims;
      return Array.isArray(claims) ? claims : [];
    },

    async createOutfit(data) {
      const userId = normalizePlayerId(data.userId);
      const name = String(data.name || 'Outfit sem nome');
      const items = normalizeOutfitItems(data.items);
      return getDatabase().transaction(async (client) => {
        await ensurePlayer(client, userId);
        for (let attempt = 0; attempt < 16; attempt += 1) {
          const id = makeOutfitId();
          const shareCode = makeShareCode();
          const result = await client.query(
            `INSERT INTO outfits (id, owner_id, name, share_code, items)
             VALUES ($1, $2, $3, $4, $5::jsonb)
             ON CONFLICT DO NOTHING
             RETURNING *`,
            [id, userId, name, shareCode, JSON.stringify(items)],
          );
          if (result.rowCount) return mapOutfit(result.rows[0]);
        }
        throw new Error('Could not generate a unique outfit identifier.');
      });
    },

    async getOutfitByCode(shareCode) {
      const normalizedCode = String(shareCode || '').trim().toUpperCase();
      const result = await getDatabase().query(
        'SELECT * FROM outfits WHERE share_code = $1',
        [normalizedCode],
      );
      return result.rowCount ? mapOutfit(result.rows[0]) : null;
    },

    async testOutfit(shareCode, userId) {
      const outfit = await this.getOutfitByCode(shareCode);
      if (!outfit) return null;
      return {
        outfit,
        preview: {
          userId: String(userId || '').trim(),
          equipped: Object.fromEntries(outfit.items.map((item) => [
            item.bodyPart,
            { code: item.code, bodyPart: item.bodyPart },
          ])),
        },
      };
    },

    async purchaseOutfit(shareCode, playerId) {
      const outfit = await this.getOutfitByCode(shareCode);
      if (!outfit) return { success: false, reason: 'outfit_not_found' };
      let userId;
      try {
        userId = normalizePlayerId(playerId);
      } catch (error) {
        return { success: false, reason: 'invalid_user' };
      }
      const purchasedItems = outfit.items.map((item) => ({
        ...item,
        userId,
        purchasedAt: new Date().toISOString(),
      }));
      return { success: true, outfitCode: outfit.shareCode, purchasedItems, userId };
    },

    async favoriteOutfit(shareCode, playerId) {
      const userId = normalizePlayerId(playerId);
      return getDatabase().transaction(async (client) => {
        const result = await client.query(
          'SELECT * FROM outfits WHERE share_code = $1 FOR UPDATE',
          [String(shareCode || '').trim().toUpperCase()],
        );
        if (!result.rowCount) return { success: false, reason: 'outfit_not_found' };
        const outfit = mapOutfit(result.rows[0]);
        if (!outfit.favorites.includes(userId)) outfit.favorites.push(userId);
        const updated = await client.query(
          'UPDATE outfits SET favorites = $2::jsonb, updated_at = NOW() WHERE id = $1 RETURNING *',
          [outfit.id, JSON.stringify(outfit.favorites)],
        );
        return {
          success: true,
          outfitCode: outfit.shareCode,
          favorites: mapOutfit(updated.rows[0]).favorites,
        };
      });
    },

    async updateOutfit(shareCode, payload, ownerId) {
      const userId = normalizePlayerId(ownerId);
      const normalizedCode = String(shareCode || '').trim().toUpperCase();
      return getDatabase().transaction(async (client) => {
        const current = await client.query(
          'SELECT * FROM outfits WHERE share_code = $1 AND owner_id = $2 FOR UPDATE',
          [normalizedCode, userId],
        );
        if (!current.rowCount) return null;
        const outfit = mapOutfit(current.rows[0]);
        if (payload.name !== undefined) outfit.name = payload.name;
        if (payload.items !== undefined) outfit.items = normalizeOutfitItems(payload.items);
        const updated = await client.query(
          `UPDATE outfits SET name = $3, items = $4::jsonb, updated_at = NOW()
           WHERE id = $1 AND owner_id = $2 RETURNING *`,
          [outfit.id, userId, outfit.name, JSON.stringify(outfit.items)],
        );
        return mapOutfit(updated.rows[0]);
      });
    },

    async deleteOutfit(shareCode, ownerId) {
      const userId = normalizePlayerId(ownerId);
      const result = await getDatabase().query(
        'DELETE FROM outfits WHERE share_code = $1 AND owner_id = $2 RETURNING id',
        [String(shareCode || '').trim().toUpperCase(), userId],
      );
      return result.rowCount > 0;
    },

    async listUserOutfits(playerId) {
      const userId = normalizePlayerId(playerId);
      const result = await getDatabase().query(
        'SELECT * FROM outfits WHERE owner_id = $1 ORDER BY created_at ASC',
        [userId],
      );
      return result.rows.map(mapOutfit);
    },
  };
}

module.exports = { createPostgresSkinService, normalizePlayerId };
