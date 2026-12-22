const { generateToken, safeCompare } = require('../utils/crypto');
const ApiResponse = require('../utils/ApiResponse');
const { isApiRequest } = require('./errorHandler');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function csrfToken(req, res, next) {
  if (req.session) {
    if (!req.session.csrfToken) {
      req.session.csrfToken = generateToken(24);
    }
    res.locals.csrfToken = req.session.csrfToken;
  } else {
    res.locals.csrfToken = '';
  }
  next();
}

function csrfProtect(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  // Webhook endpoints authenticate via HMAC signatures instead of browser sessions
  if (req.originalUrl.startsWith('/api/v1/webhooks/')) return next();

  const expected = req.session ? req.session.csrfToken : null;
  const provided =
    (req.body && req.body._csrf) ||
    req.headers['x-csrf-token'] ||
    req.headers['x-xsrf-token'] ||
    req.query._csrf;

  if (!expected || !provided || !safeCompare(expected, provided)) {
    if (isApiRequest(req)) {
      return ApiResponse.error(res, 'Invalid or missing CSRF token. Refresh the page and try again.', 403, 'INVALID_CSRF_TOKEN');
    }
    return res.status(403).render('errors/403', {
      title: 'Invalid Request',
      message: 'Your form session expired or CSRF token was invalid. Please go back and try again.',
      layout: req.session && req.session.userId ? 'layouts/app' : 'layouts/auth',
    });
  }

  return next();
}

module.exports = { csrfToken, csrfProtect };
