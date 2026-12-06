'use strict';

const crypto = require('crypto');

const PLAYER_ID_PATTERN = /^[1-9]\d{0,19}$/;

function authenticateAfterliv(req, res, next) {
  const expectedToken = process.env.AFTERLIV_API_TOKEN;
  if (!expectedToken) {
    return res.status(503).json({ error: 'Operacoes de jogador desabilitadas: configure AFTERLIV_API_TOKEN.' });
  }
  if (Buffer.byteLength(expectedToken, 'utf8') < 32) {
    return res.status(503).json({ error: 'AFTERLIV_API_TOKEN deve ter pelo menos 32 bytes.' });
  }

  const authorization = String(req.get('authorization') || '');
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  const suppliedToken = match ? Buffer.from(match[1]) : Buffer.alloc(0);
  const expectedTokenBuffer = Buffer.from(expectedToken);
  const suppliedDigest = crypto.createHash('sha256').update(suppliedToken).digest();
  const expectedDigest = crypto.createHash('sha256').update(expectedTokenBuffer).digest();
  const digestMatches = crypto.timingSafeEqual(suppliedDigest, expectedDigest);
  if (suppliedToken.length !== expectedTokenBuffer.length || !digestMatches) {
    return res.status(401).json({ error: 'Nao autorizado.' });
  }

  const playerId = String(req.get('x-afterliv-player-id') || '').trim();
  if (!PLAYER_ID_PATTERN.test(playerId)) {
    return res.status(400).json({ error: 'Informe um identificador Roblox valido em X-Afterliv-Player-Id.' });
  }

  const suppliedIds = [
    req.body && req.body.userId,
    req.query && req.query.userId,
    req.params && req.params.userId,
  ].filter((value) => value !== undefined && value !== null && value !== '');
  if (suppliedIds.some((value) => String(value).trim() !== playerId)) {
    return res.status(403).json({ error: 'O jogador informado nao corresponde ao jogador autenticado.' });
  }

  req.playerId = playerId;
  next();
}

module.exports = { authenticateAfterliv };
