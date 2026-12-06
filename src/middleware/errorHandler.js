'use strict';

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const status = err.status || 500;
  const requestPath = String(req.originalUrl || '').split('?')[0];

  console.error(`[ERROR] ${req.method} ${requestPath} ->`, err.message);
  if (err.retryAfter) {
    const retryAfter = String(err.retryAfter);
    if (/^\d+(?:\.\d+)?$/.test(retryAfter) || !Number.isNaN(Date.parse(retryAfter))) {
      res.set('Retry-After', retryAfter);
    }
  }

  res.status(status).json({
    error: err.message || 'Erro interno no servidor',
    ...(err.robloxErrors ? { robloxErrors: err.robloxErrors } : {}),
  });
}

function notFoundHandler(req, res) {
  const requestPath = String(req.originalUrl || '').split('?')[0];
  res.status(404).json({ error: `Rota nao encontrada: ${req.method} ${requestPath}` });
}

module.exports = { errorHandler, notFoundHandler };
