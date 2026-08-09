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
    type: skin.type || 'avatar',
    category: skin.category || 'avatar',
    bodyPart: skin.bodyPart || null,
    assets: skin.assets,
    bundles: skin.bundles,
    animations: skin.animations,
    emotes: skin.emotes || [],
    animationPacks: skin.animationPacks || [],
    equipped: Boolean(skin.equipped),
    avatarPreview: skin.avatarPreview || null,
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
      type,
      category,
      bodyPart,
      equipped,
      avatarPreview,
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
      type,
      category,
      bodyPart,
      equipped,
      avatarPreview,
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
      type: req.query.type,
      category: req.query.category,
      isFree: req.query.isFree === 'true' || req.query.isFree === '1' ? true : req.query.isFree === 'false' || req.query.isFree === '0' ? false : undefined,
      minPrice: req.query.minPrice !== undefined ? Number(req.query.minPrice) : undefined,
      maxPrice: req.query.maxPrice !== undefined ? Number(req.query.maxPrice) : undefined,
      search: req.query.search || req.query.q || undefined,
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
        emotes: skin.emotes || [],
        animationPacks: skin.animationPacks || [],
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
      emotes: skin.emotes || [],
      animationPacks: skin.animationPacks || [],
    };

    if (details) {
      const robloxService = require('../services/robloxService');
      const ids = [
        ...skin.assets,
        ...skin.bundles,
        ...skin.animations,
        ...(skin.emotes || []),
        ...(skin.animationPacks || []),
      ];
      const items = ids.map((id) => ({ itemType: 'Asset', id }));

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
          animationId: raw.animationId || raw.assetId || raw.id || null,
          publicAnimationId: raw.animationId || raw.assetId || raw.id || null,
          animationKind: raw.bundleType && String(raw.bundleType).toLowerCase().includes('animation') ? 'animationpack' : raw.assetType === 61 ? 'emote' : null,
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

async function equipSkin(req, res, next) {
  try {
    const { userId } = req.body;
    if (!userId) {
      return res.status(400).json({ error: 'Informe userId para equipar a skin.' });
    }

    const result = skinService.equipSkin(req.params.code, userId);
    if (!result) {
      return res.status(404).json({ error: 'Skin nao encontrada ou userId invalido.' });
    }

    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}

async function unequipSkin(req, res, next) {
  try {
    const { userId } = req.body;
    if (!userId) {
      return res.status(400).json({ error: 'Informe userId para desequipar a skin.' });
    }

    const result = skinService.unequipSkin(req.params.code, userId);
    res.json({ success: result });
  } catch (err) {
    next(err);
  }
}

async function getAvatarInventory(req, res, next) {
  try {
    const userId = req.query.userId || req.params.userId;
    if (!userId) {
      return res.status(400).json({ error: 'Informe userId.' });
    }

    const inventory = skinService.listAvatarInventory(userId);
    res.json({ userId, count: inventory.length, inventory });
  } catch (err) {
    next(err);
  }
}

async function getAvatarPreview(req, res, next) {
  try {
    const userId = req.query.userId || req.params.userId;
    if (!userId) {
      return res.status(400).json({ error: 'Informe userId.' });
    }

    const preview = skinService.getAvatarPreview(userId);
    res.json(preview);
  } catch (err) {
    next(err);
  }
}

async function getAvatarBuilderState(req, res, next) {
  try {
    const userId = req.query.userId || req.params.userId;
    if (!userId) {
      return res.status(400).json({ error: 'Informe userId.' });
    }

    const state = skinService.getAvatarBuilderState(userId);
    res.json(state);
  } catch (err) {
    next(err);
  }
}

async function equipAvatarItem(req, res, next) {
  try {
    const userId = req.body.userId || req.query.userId;
    const code = req.body.code || req.params.code;
    const bodyPart = req.body.bodyPart || req.body.bodypart || req.body.slot || req.query.bodyPart;

    if (!userId || !code) {
      return res.status(400).json({ error: 'Informe userId e code.' });
    }

    const result = skinService.equipAvatarItem(userId, { code, bodyPart, itemType: req.body.itemType || req.query.itemType || null });
    res.json({ success: true, item: result, preview: skinService.getAvatarPreview(userId) });
  } catch (err) {
    next(err);
  }
}

async function unequipAvatarItem(req, res, next) {
  try {
    const userId = req.body.userId || req.query.userId;
    const bodyPart = req.body.bodyPart || req.body.bodypart || req.body.slot || req.query.bodyPart;

    if (!userId || !bodyPart) {
      return res.status(400).json({ error: 'Informe userId e bodyPart.' });
    }

    const result = skinService.unequipAvatarItem(userId, bodyPart);
    res.json({ success: result, preview: skinService.getAvatarPreview(userId) });
  } catch (err) {
    next(err);
  }
}

async function createOutfit(req, res, next) {
  try {
    const { userId, name, items } = req.body;
    if (!userId) {
      return res.status(400).json({ error: 'Informe userId.' });
    }

    const outfit = skinService.createOutfit({ userId, name, items });
    res.status(201).json(outfit);
  } catch (err) {
    next(err);
  }
}

async function getOutfit(req, res, next) {
  try {
    const outfit = skinService.getOutfitByCode(req.params.shareCode || req.query.shareCode);
    if (!outfit) {
      return res.status(404).json({ error: 'Outfit nao encontrado.' });
    }

    res.json(outfit);
  } catch (err) {
    next(err);
  }
}

async function testOutfit(req, res, next) {
  try {
    const { userId } = req.body;
    const result = skinService.testOutfit(req.params.shareCode || req.query.shareCode, userId);
    if (!result) {
      return res.status(404).json({ error: 'Outfit nao encontrado.' });
    }

    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function purchaseOutfit(req, res, next) {
  try {
    const { userId } = req.body;
    const result = skinService.purchaseOutfit(req.params.shareCode || req.query.shareCode, userId);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function favoriteOutfit(req, res, next) {
  try {
    const { userId } = req.body;
    const result = skinService.favoriteOutfit(req.params.shareCode || req.query.shareCode, userId);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function updateOutfit(req, res, next) {
  try {
    const { name, items } = req.body;
    const result = skinService.updateOutfit(req.params.shareCode || req.query.shareCode, { name, items });
    if (!result) {
      return res.status(404).json({ error: 'Outfit nao encontrado.' });
    }

    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function listUserOutfits(req, res, next) {
  try {
    const userId = req.query.userId || req.params.userId;
    if (!userId) {
      return res.status(400).json({ error: 'Informe userId.' });
    }

    const outfits = skinService.listUserOutfits(userId);
    res.json({ userId, count: outfits.length, outfits });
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
  equipSkin,
  unequipSkin,
  getAvatarInventory,
  getAvatarPreview,
  getAvatarBuilderState,
  equipAvatarItem,
  unequipAvatarItem,
  createOutfit,
  getOutfit,
  testOutfit,
  purchaseOutfit,
  favoriteOutfit,
  updateOutfit,
  listUserOutfits,
};
