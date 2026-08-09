'use strict';

const robloxService = require('../services/robloxService');
const { ASSET_TYPE_NAMES } = require('../config/constants');

function normalizeItemDetail(raw) {
  const animationTypes = new Set([48, 49, 50, 51, 52, 53, 54, 55, 56]);
  const isEmote = raw.assetType === 61 || String(raw.assetTypeName || '').toLowerCase().includes('emote') || String(raw.name || '').toLowerCase().includes('emote');
  const isAnimation = raw.assetType !== undefined && animationTypes.has(raw.assetType);
  const isAnimationBundle = raw.bundleType !== undefined && String(raw.bundleType).toLowerCase().includes('animation');
  const animationKind = isAnimationBundle ? 'animationpack' : isEmote ? 'emote' : isAnimation ? 'animation' : null;
  const publicAnimationId = animationKind ? (raw.animationId || raw.assetId || raw.id) : null;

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
    priceStatus: raw.priceStatus !== null ? raw.priceStatus : null,
    favoriteCount: raw.favoriteCount !== undefined ? raw.favoriteCount : null,
    creator: {
      id: raw.creatorTargetId !== undefined ? raw.creatorTargetId : null,
      name: raw.creatorName || null,
      type: raw.creatorType || null,
      hasVerifiedBadge: raw.creatorHasVerifiedBadge !== undefined ? raw.creatorHasVerifiedBadge : null,
    },
    genres: raw.genres || [],
    itemStatus: raw.itemStatus || [],
    itemRestrictions: raw.itemRestrictions || [],
    bundledItems: raw.bundledItems || null,
    roblox: raw,
  };
}

/**
 * Tenta buscar o item primeiro como Asset e, se nao encontrado, como Bundle.
 * A API oficial catalog/items/details exige que o itemType seja informado,
 * entao essa e a forma de suportar "um id generico" sem o cliente precisar
 * saber de antemao se e um asset ou um bundle.
 */
async function fetchItemTryingBothTypes(id) {
  const { data: assetResult } = await robloxService.getItemsDetails([{ itemType: 'Asset', id }]);
  if (assetResult.data && assetResult.data.length > 0) {
    return { raw: assetResult.data[0], itemType: 'Asset' };
  }

  const { data: bundleResult } = await robloxService.getItemsDetails([{ itemType: 'Bundle', id }]);
  if (bundleResult.data && bundleResult.data.length > 0) {
    return { raw: bundleResult.data[0], itemType: 'Bundle' };
  }

  return null;
}

/**
 * GET /item/:id
 * Retorna nome, descricao, preco, criador, tipo e miniatura oficial de um item.
 * Query params opcionais: itemType=Asset|Bundle (pula a tentativa dupla), thumbSize
 */
async function getItem(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'id invalido. Informe um AssetId ou BundleId numerico.' });
    }

    let found;
    const forcedType = req.query.itemType && ['Asset', 'Bundle'].find((t) => t.toLowerCase() === String(req.query.itemType).toLowerCase());

    if (forcedType) {
      const { data } = await robloxService.getItemsDetails([{ itemType: forcedType, id }]);
      found = data.data && data.data.length > 0 ? { raw: data.data[0], itemType: forcedType } : null;
    } else {
      found = await fetchItemTryingBothTypes(id);
    }

    if (!found) {
      return res.status(404).json({ error: `Item ${id} nao encontrado (nao existe como Asset nem como Bundle).` });
    }

    const item = normalizeItemDetail(found.raw);
    const thumbSize = req.query.thumbSize;

    const thumbResponse = item.itemType === 'Bundle'
      ? await robloxService.getBundleThumbnails({ bundleIds: [id], size: thumbSize })
      : await robloxService.getAssetThumbnails({ assetIds: [id], size: thumbSize });

    const thumb = (thumbResponse.data.data || [])[0];
    item.thumbnail = thumb ? { url: thumb.imageUrl, state: thumb.state } : null;

    res.json(item);
  } catch (err) {
    next(err);
  }
}

module.exports = { getItem };
