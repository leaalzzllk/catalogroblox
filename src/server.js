'use strict';

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const morgan = require('morgan');

const catalogRoutes = require('./routes/catalogRoutes');
const itemRoutes = require('./routes/itemRoutes');
const thumbnailRoutes = require('./routes/thumbnailRoutes');
const skinRoutes = require('./routes/skinRoutes');
const adminRoutes = require('./routes/adminRoutes');
const catalogController = require('./controllers/catalogController');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const cacheService = require('./services/cacheService');
const robloxService = require('./services/robloxService');
const metricsService = require('./services/metricsService');
const skinService = require('./services/skinService');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
morgan.token('safe-path', (req) => String(req.originalUrl || '').split('?')[0]);
app.use(morgan(':method :safe-path :status :res[content-length] - :response-time ms'));

app.get('/', (req, res) => {
  res.json({
    name: 'roblox-catalog-proxy',
    description: 'Proxy REST para o catalogo oficial do Roblox (catalog.roblox.com e thumbnails.roblox.com)',
    endpoints: {
      'GET /catalog': 'Busca livre no catalogo (keyword, category, subcategory, cursor, limit, sortType...)',
      'GET /catalog/search': 'Busca livre no catalogo (é o mesmo que /catalog)',
      'GET /catalog/details': 'Resolução rápida em lote por ids, assetIds, bundleIds e publicAnimationIds',
      'GET /catalog/items': 'Alias de /catalog/details para lookup em lote',
      'GET /catalog/pages': 'Busca paginada atraves de varios cursor pages (use maxPages para limitar)',
      'GET /catalog/all': 'Busca muitas paginas em uma unica resposta agregada (flat)',
      'GET /catalog/filters': 'Retorna categorias e subcategorias disponiveis para filtrar como no Roblox',
      'GET /catalog/types': 'Lista os atalhos de categoria disponiveis',
      'GET /catalog/sections': 'Lista as secoes de loja para o UI do jogo',
      'GET /catalog/store': 'Retorna a loja completa com secoes e atalhos para a UI',
      'GET /catalog/:type': 'Atalho por tipo: hats, hair, faces, shirts, pants, accessories, bundles, animations, emotes...',
      'GET /item/:id': 'Detalhes de um item (Asset ou Bundle): nome, preco, criador, descricao, tipo, thumbnail',
      'GET /thumbnail/:id': 'Miniatura oficial de um item (?type=asset|bundle&size=&format=&redirect=true)',
      'GET /thumbnail/batch': 'Miniaturas em lote (?ids=1,2,3&type=asset)',
      'GET /skins': 'Lista todas as skins salvas no sistema',
      'GET /skins/:code': 'Busca a skin pelo codigo',
      'POST /skins': 'Cria uma nova skin com assets, bundles e animations',
      'POST /skins/:code/claim': 'Resgata uma skin pelo codigo para um userId',
      'POST /skins/:code/purchase': 'Compra a skin pelo codigo para um userId',
      'GET /skins/user': 'Lista as skins resgatadas pelo userId',
      'GET /skins/user/purchases': 'Lista as skins compradas pelo userId',
      'GET /skins/outfits/:shareCode': 'Le um outfit compartilhado publicamente',
      'POST /skins/outfits/:shareCode/test': 'Testa publicamente um outfit compartilhado',
      'PATCH /skins/outfits/:shareCode': 'Atualiza um outfit do jogador autenticado',
      'DELETE /skins/outfits/:shareCode': 'Exclui um outfit do jogador autenticado',
      'GET /health': 'Status da API e estatisticas de cache',
      'GET /admin': 'Painel administrativo protegido por ADMIN_API_TOKEN',
      'GET /admin/metrics': 'Metricas agregadas protegidas por ADMIN_API_TOKEN',
      'GET /v1/*': 'Aliases versionados dos endpoints existentes',
    },
  });
});

async function getHealth(req, res) {
  let storage;
  try {
    storage = await skinService.health();
  } catch (error) {
    const code = typeof error.code === 'string' ? error.code : 'unknown';
    console.error(`[health] storage check failed (${code})`);
    storage = { status: 'unavailable', backend: skinService.backend };
  }
  const healthy = storage.status === 'ok';
  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    uptimeSeconds: process.uptime(),
    memory: process.memoryUsage(),
    cpuUsageMicros: process.cpuUsage(),
    cache: cacheService.stats(),
    upstream: robloxService.getProtectionStats(),
    storage,
  });
}

app.use(metricsService.middleware);
app.get('/health', getHealth);
app.get('/v1/health', getHealth);
app.get('/catalog', catalogController.searchCatalog);
app.get('/catalog/search', catalogController.searchCatalog);
app.use('/catalog', catalogRoutes);
app.use('/item', itemRoutes);
app.use('/thumbnail', thumbnailRoutes);
app.use('/skins', skinRoutes);
app.use('/v1/catalog', catalogRoutes);
app.use('/v1/item', itemRoutes);
app.use('/v1/thumbnail', thumbnailRoutes);
app.use('/v1/skins', skinRoutes);
app.use('/admin', adminRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

async function startServer() {
  await skinService.initialize();
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`roblox-catalog-proxy rodando na porta ${PORT}`);
  });

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Encerrando servidor (${signal}).`);
    server.close(async (error) => {
      if (error) {
        console.error('Falha ao encerrar o servidor HTTP.');
        process.exitCode = 1;
      }
      try {
        await skinService.close();
      } catch (closeError) {
        console.error('Falha ao encerrar o pool do banco de dados.');
        process.exitCode = 1;
      }
    });
  }

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  return server;
}

if (require.main === module) {
  startServer().catch(async (error) => {
    console.error(`[startup] ${error.message}`);
    try {
      await skinService.close();
    } catch (closeError) {
      console.error('[startup] Could not close the storage connection pool.');
    }
    process.exitCode = 1;
  });
}

module.exports = app;
module.exports.startServer = startServer;
