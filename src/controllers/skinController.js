'use strict';

const skinService = require('../services/skinService');

function formatSkin(skin) {
  return {
    code: skin.code,
    name: skin.name,
    description: skin.description,
    creator: skin.creator,
    price: skin.price,
    currency: skin.currency,
    rarity: skin.rarity,
    tags: skin.tags,
    isFree: skin.isFree,
    assets: skin.assets,
    bundles: skin.bundles,
    animations: skin.animations,
    metadata: skin.metadata,
    createdAt: skin.createdAt,
  };
}

async function createSkin(req, res, next) {
  try {
    const {
      name,
      description,
      creator,
      assets,
      bundles,
      animations,
      metadata,
      price,
      currency,
      rarity,
      tags,
      isFree,
    } = req.body;
    if (!name) {
      return res.status(400).json({ error: 'Informe o nome da skin.' });
    }

    const skin = skinService.createSkin({
      name,
      description,
      creator,
      assets,
      bundles,
      animations,
      metadata,
      price,
      currency,
      rarity,
      tags,
      isFree,
    });

    res.status(201).json(formatSkin(skin));
  } catch (err) {
    next(err);
  }
}

async function getSkin(req, res, next) {
  try {
    const skin = skinService.getSkinByCode(req.params.code);
    if (!skin) {
      return res.status(404).json({ error: 'Skin nao encontrada.' });
    }

    res.json(formatSkin(skin));
  } catch (err) {
    next(err);
  }
}

async function listSkins(req, res, next) {
  try {
    const filters = {
      creator: req.query.creator,
      rarity: req.query.rarity,
      tag: req.query.tag,
      isFree: req.query.isFree === 'true' || req.query.isFree === '1' ? true : req.query.isFree === 'false' || req.query.isFree === '0' ? false : undefined,
      minPrice: req.query.minPrice !== undefined ? Number(req.query.minPrice) : undefined,
      maxPrice: req.query.maxPrice !== undefined ? Number(req.query.maxPrice) : undefined,
    };

    const skins = skinService.listSkins(filters);
    res.json({ count: skins.length, skins: skins.map(formatSkin) });
  } catch (err) {
    next(err);
  }
}

async function claimSkin(req, res, next) {
  try {
    const { userId } = req.body;
    if (!userId) {
      return res.status(400).json({ error: 'Informe userId para resgatar a skin.' });
    }

    const claim = skinService.claimSkin(req.params.code, userId);
    if (!claim) {
      return res.status(404).json({ error: 'Skin nao encontrada ou userId invalido.' });
    }

    res.json(claim);
  } catch (err) {
    next(err);
  }
}

async function purchaseSkin(req, res, next) {
  try {
    const { userId } = req.body;
    if (!userId) {
      return res.status(400).json({ error: 'Informe userId para comprar a skin.' });
    }

    const purchase = skinService.purchaseSkin(req.params.code, userId);
    if (!purchase) {
      return res.status(404).json({ error: 'Skin nao encontrada ou userId invalido.' });
    }

    const skin = skinService.getSkinByCode(req.params.code);
    res.json({
      purchase,
      skin: formatSkin(skin),
      items: {
        assets: skin.assets,
        bundles: skin.bundles,
        animations: skin.animations,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function getUserSkins(req, res, next) {
  try {
    const userId = req.query.userId;
    if (!userId) {
      return res.status(400).json({ error: 'Informe userId na query string.' });
    }

    const claims = skinService.listUserClaims(userId);
    const skins = claims
      .map((claim) => skinService.getSkinByCode(claim.code))
      .filter(Boolean)
      .map(formatSkin);

    res.json({ userId, count: skins.length, skins });
  } catch (err) {
    next(err);
  }
}

async function getSkinItems(req, res, next) {
  try {
    const skin = skinService.getSkinByCode(req.params.code);
    if (!skin) {
      return res.status(404).json({ error: 'Skin nao encontrada.' });
    }

    const details = req.query.details === 'true' || req.query.details === '1';
    const response = {
      code: skin.code,
      assets: skin.assets,
      bundles: skin.bundles,
      animations: skin.animations,
    };

    if (details) {
      const robloxService = require('../services/robloxService');
      const items = [
        ...skin.assets.map((id) => ({ itemType: 'Asset', id })),
        ...skin.bundles.map((id) => ({ itemType: 'Bundle', id })),
        ...skin.animations.map((id) => ({ itemType: 'Asset', id })),
      ];

      if (items.length > 0) {
        const { data } = await robloxService.getItemsDetails(items);
        response.items = (data.data || []).map((raw) => ({
          id: raw.id,
          name: raw.name,
          description: raw.description || null,
          itemType: raw.itemType,
          assetType: raw.assetType || null,
          bundleType: raw.bundleType || null,
          price: raw.price !== undefined ? raw.price : null,
          creator: {
            id: raw.creatorTargetId || null,
            name: raw.creatorName || null,
            type: raw.creatorType || null,
          },
          itemStatus: raw.itemStatus || [],
          genres: raw.genres || [],
          itemRestrictions: raw.itemRestrictions || [],
        }));
      }
    }

    res.json(response);
  } catch (err) {
    next(err);
  }
}

async function getUserPurchases(req, res, next) {
  try {
    const userId = req.query.userId;
    if (!userId) {
      return res.status(400).json({ error: 'Informe userId na query string.' });
    }

    const purchases = skinService.listUserPurchases(userId);
    const skins = purchases
      .map((purchase) => skinService.getSkinByCode(purchase.code))
      .filter(Boolean)
      .map(formatSkin);

    res.json({ userId, count: skins.length, skins });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createSkin,
  getSkin,
  listSkins,
  claimSkin,
  purchaseSkin,
  getSkinItems,
  getUserSkins,
  getUserPurchases,
};
