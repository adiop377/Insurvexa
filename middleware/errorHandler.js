const logger = require('../config/logger');
const AppError = require('../utils/AppError');
const ApiResponse = require('../utils/ApiResponse');

function isApiRequest(req) {
  return req.originalUrl.startsWith('/api/') ||
    req.xhr ||
    (req.headers.accept && req.headers.accept.includes('application/json') && !req.headers.accept.includes('text/html'));
}

function notFoundHandler(req, res, next) {
  if (isApiRequest(req)) {
    return ApiResponse.error(res, `Endpoint not found: ${req.method} ${req.originalUrl}`, 404, 'NOT_FOUND');
  }
  return res.status(404).render('errors/404', {
    title: 'Page Not Found',
    layout: req.session && req.session.userId ? 'layouts/app' : 'layouts/auth',
  });
}

function errorHandler(err, req, res, _next) {
  if (res.headersSent) return _next(err);
  let statusCode = err.statusCode || 500;
  let code = err.code || 'INTERNAL_ERROR';
  let message = err.message || 'An unexpected error occurred';
  let details = err.details || null;

  // Map Sequelize errors cleanly
  if (err.name === 'SequelizeValidationError') {
    statusCode = 400;
    code = 'VALIDATION_ERROR';
    message = 'Validation failed';
    details = err.errors.map((e) => ({ field: e.path, message: e.message }));
  } else if (err.name === 'SequelizeUniqueConstraintError') {
    statusCode = 409;
    code = 'DUPLICATE_ENTRY';
    const fields = err.errors ? err.errors.map((e) => e.path).join(', ') : 'record';
    message = `A record with the same ${fields} already exists.`;
  } else if (err.name === 'SequelizeForeignKeyConstraintError') {
    statusCode = 400;
    code = 'INVALID_REFERENCE';
    message = 'Referenced record does not exist or cannot be removed while in use.';
  } else if (err.code === 'LIMIT_FILE_SIZE') {
    statusCode = 400;
    code = 'FILE_TOO_LARGE';
    message = 'Uploaded file exceeds the allowed size limit.';
  }

  // Log operational 4xx at warn level, 5xx at error level
  if (statusCode >= 500) {
    logger.error('Unhandled server error', {
      message: err.message,
      stack: err.stack,
      method: req.method,
      url: req.originalUrl,
      userId: req.user ? req.user.id : null,
      organizationId: req.tenantId || null,
    });
    if (process.env.NODE_ENV === 'production' && !(err instanceof AppError)) {
      message = 'Something went wrong. Please try again later.';
    }
  } else {
    logger.warn('Client/operational error', {
      statusCode,
      code,
      message,
      method: req.method,
      url: req.originalUrl,
    });
  }

  if (isApiRequest(req)) {
    return ApiResponse.error(res, message, statusCode, code, details);
  }

  if (req.session && statusCode >= 400 && statusCode < 500) {
    req.session.flash = { type: 'error', message };
    const back = req.get('Referer');
    if (back && statusCode !== 403 && statusCode !== 404 && req.method !== 'GET') {
      return res.redirect(back);
    }
  }

  const view = statusCode === 403 ? 'errors/403' : statusCode === 404 ? 'errors/404' : 'errors/500';
  return res.status(statusCode).render(view, {
    title: statusCode === 403 ? 'Access Denied' : statusCode === 404 ? 'Not Found' : 'Server Error',
    message,
    statusCode,
    layout: req.session && req.session.userId ? 'layouts/app' : 'layouts/auth',
  });
}

module.exports = { notFoundHandler, errorHandler, isApiRequest };
