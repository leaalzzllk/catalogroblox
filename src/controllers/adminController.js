'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const cacheService = require('../services/cacheService');
const metricsService = require('../services/metricsService');
const robloxService = require('../services/robloxService');

const dashboard = fs.readFileSync(path.resolve(__dirname, '..', 'admin', 'dashboard.html'), 'utf8');
const PERIODS = {
  '5m': 5 * 60,
  '1h': 60 * 60,
  '24h': 24 * 60 * 60,
  '7d': 7 * 24 * 60 * 60,
};

function authenticateAdmin(req, res, next) {
  const expectedToken = process.env.ADMIN_API_TOKEN;
  if (!expectedToken) {
    return res.status(503).json({ error: 'Painel administrativo desabilitado: configure ADMIN_API_TOKEN.' });
  }

  if (Buffer.byteLength(expectedToken, 'utf8') < 32) {
    return res.status(503).json({ error: 'Painel administrativo desabilitado: ADMIN_API_TOKEN deve ter pelo menos 32 bytes.' });
  }

  const authorization = String(req.get('authorization') || '');
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  const suppliedToken = match ? Buffer.from(match[1]) : Buffer.alloc(0);
  const expectedTokenBuffer = Buffer.from(expectedToken);
  const suppliedDigest = crypto.createHash('sha256').update(suppliedToken).digest();
  const expectedDigest = crypto.createHash('sha256').update(expectedTokenBuffer).digest();
  const digestMatches = crypto.timingSafeEqual(suppliedDigest, expectedDigest);
  const valid = suppliedToken.length === expectedTokenBuffer.length && digestMatches;

  if (!valid) {
    return res.status(401).json({ error: 'Nao autorizado.' });
  }

  next();
}

function getDashboard(req, res) {
  res.set('Cache-Control', 'no-store');
  res.type('html').send(dashboard);
}

function getMetrics(req, res) {
  const period = String(req.query.period || '1h');
  if (!Object.prototype.hasOwnProperty.call(PERIODS, period)) {
    return res.status(400).json({
      error: 'Periodo invalido.',
      supportedPeriods: Object.keys(PERIODS),
    });
  }

  res.set('Cache-Control', 'no-store');
  res.json(metricsService.getSummary(
    PERIODS[period],
    cacheService.stats(),
    robloxService.getProtectionStats(),
  ));
}

module.exports = { authenticateAdmin, getDashboard, getMetrics };
