const rateLimit = require('express-rate-limit');
const ApiResponse = require('../utils/ApiResponse');
const env = require('../config/env');

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isProd ? 400 : 2000,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => env.isTest,
  handler: (_req, res) =>
    ApiResponse.error(res, 'Too many requests. Please slow down and try again shortly.', 429, 'RATE_LIMITED'),
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isProd ? 20 : 200,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => env.isTest,
  message: 'Too many authentication attempts. Please try again after 15 minutes.',
  handler: (req, res) => {
    if (req.originalUrl.startsWith('/api/')) {
      return ApiResponse.error(res, 'Too many authentication attempts. Try again later.', 429, 'AUTH_RATE_LIMITED');
    }
    return res.status(429).render('auth/login', {
      title: 'Sign In',
      layout: 'layouts/auth',
      error: 'Too many authentication attempts. Please try again after 15 minutes.',
      email: (req.body && req.body.email) || '',
    });
  },
});

const webhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => env.isTest,
});

module.exports = { apiLimiter, authLimiter, webhookLimiter };
