'use strict';

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const morgan = require('morgan');

const catalogRoutes = require('./routes/catalogRoutes');
const itemRoutes = require('./routes/itemRoutes');
const thumbnailRoutes = require('./routes/thumbnailRoutes');
const skinRoutes = require('./routes/skinRoutes');
const catalogController = require('./controllers/catalogController');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const cacheService = require('./services/cacheService');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(morgan('dev'));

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
      'GET /health': 'Status da API e estatisticas de cache',
    },
  });
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', uptimeSeconds: process.uptime(), cache: cacheService.stats() });
});

app.get('/catalog', catalogController.searchCatalog);
app.get('/catalog/search', catalogController.searchCatalog);
app.use('/catalog', catalogRoutes);
app.use('/item', itemRoutes);
app.use('/thumbnail', thumbnailRoutes);
app.use('/skins', skinRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`roblox-catalog-proxy rodando em http://localhost:${PORT}`);
});

module.exports = app;
