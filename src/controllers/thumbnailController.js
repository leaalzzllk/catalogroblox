'use strict';

const robloxService = require('../services/robloxService');

const VALID_SIZES = [
  '30x30', '42x42', '50x50', '60x62', '75x75', '110x110',
  '140x140', '150x150', '160x100', '160x600', '175x175',
  '250x250', '256x144', '300x250', '304x166', '384x216',
  '396x396', '420x420', '480x270', '720x720', '768x432',
];

function resolveSize(size) {
  if (size && VALID_SIZES.includes(size)) return size;
  return '420x420';
}

/**
 * GET /thumbnail/:id
 * Query params:
 *   type   -> "asset" (padrao) ou "bundle"
 *   size   -> uma das dimensoes suportadas oficialmente (padrao 420x420)
 *   format -> "Png" (padrao) ou "Jpeg"
 *   redirect -> "true" para responder com 302 direto para a imagem (uso em <img src="">)
 */
async function getThumbnail(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'id invalido.' });
    }

    const type = String(req.query.type || 'asset').toLowerCase();
    const size = resolveSize(req.query.size);
    const format = req.query.format === 'Jpeg' ? 'Jpeg' : 'Png';

    const { data } =
      type === 'bundle'
        ? await robloxService.getBundleThumbnails({ bundleIds: [id], size, format })
        : await robloxService.getAssetThumbnails({ assetIds: [id], size, format });

    const thumb = (data.data || [])[0];

    if (!thumb || thumb.state !== 'Completed' || !thumb.imageUrl) {
      return res.status(404).json({ error: `Miniatura para ${type} ${id} indisponivel.`, raw: thumb || null });
    }

    if (req.query.redirect === 'true') {
      return res.redirect(302, thumb.imageUrl);
    }

    res.json({
      targetId: thumb.targetId,
      state: thumb.state,
      imageUrl: thumb.imageUrl,
      size,
      format,
      type,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /thumbnails?ids=1,2,3&type=asset
 * Endpoint utilitario (nao pedido explicitamente, mas util) para buscar
 * miniaturas em lote, evitando N chamadas de /thumbnail/:id no cliente.
 * O Roblox aceita ate 100 ids por chamada nesse endpoint.
 */
async function getThumbnailsBatch(req, res, next) {
  try {
    const idsParam = req.query.ids;
    if (!idsParam) {
      return res.status(400).json({ error: 'Informe ?ids=1,2,3 (maximo 100 ids).' });
    }

    const ids = idsParam
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);

    if (ids.length === 0) {
      return res.status(400).json({ error: 'Nenhum id valido informado.' });
    }
    if (ids.length > 100) {
      return res.status(400).json({ error: 'Maximo de 100 ids por requisicao (limite da API oficial).' });
    }

    const type = String(req.query.type || 'asset').toLowerCase();
    const size = resolveSize(req.query.size);
    const format = req.query.format === 'Jpeg' ? 'Jpeg' : 'Png';

    const { data } =
      type === 'bundle'
        ? await robloxService.getBundleThumbnails({ bundleIds: ids, size, format })
        : await robloxService.getAssetThumbnails({ assetIds: ids, size, format });

    res.json({
      count: (data.data || []).length,
      items: (data.data || []).map((t) => ({
        targetId: t.targetId,
        state: t.state,
        imageUrl: t.imageUrl,
      })),
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { getThumbnail, getThumbnailsBatch };
