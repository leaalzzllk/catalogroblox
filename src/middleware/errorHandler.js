'use strict';

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const status = err.status || 500;

  console.error(`[ERROR] ${req.method} ${req.originalUrl} ->`, err.message);

  res.status(status).json({
    error: err.message || 'Erro interno no servidor',
    ...(err.robloxErrors ? { robloxErrors: err.robloxErrors } : {}),
  });
}

function notFoundHandler(req, res) {
  res.status(404).json({ error: `Rota nao encontrada: ${req.method} ${req.originalUrl}` });
}

module.exports = { errorHandler, notFoundHandler };
