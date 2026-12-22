const logger = require('../config/logger');

function requestLogger(req, res, next) {
  const start = Date.now();
  res.on('finish', () => {
    if (req.originalUrl.startsWith('/public/') || req.originalUrl.startsWith('/css/') || req.originalUrl.startsWith('/js/')) {
      return;
    }
    const durationMs = Date.now() - start;
    logger.info('HTTP request', {
      method: req.method,
      url: req.originalUrl,
      status: res.statusCode,
      durationMs,
      ip: req.ip,
      userId: req.session ? req.session.userId : null,
    });
  });
  next();
}

module.exports = requestLogger;
