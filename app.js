const path = require('path');
const express = require('express');
const expressLayouts = require('express-ejs-layouts');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');

const env = require('./config/env');
const { buildSessionMiddleware } = require('./config/session');
const { ensureUploadDirs } = require('./config/multer');
const requestLogger = require('./middleware/requestLogger');
const { csrfToken, csrfProtect } = require('./middleware/csrf');
const { loadCurrentUser, requireAuth } = require('./middleware/auth');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const webRoutes = require('./routes/web');
const apiRoutes = require('./routes/api');
const webhookRoutes = require('./routes/webhooks');

function createApp({ useMemorySession = false } = {}) {
  ensureUploadDirs();
  const app = express();
  const sessionMiddleware = buildSessionMiddleware({ useMemoryStore: useMemorySession });

  if (env.security.trustProxy) {
    app.set('trust proxy', env.security.trustProxy);
  }

  // View engine
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  app.use(expressLayouts);
  app.set('layout', 'layouts/app');

  // Security headers
  app.use(
    helmet({
      hsts: env.isProd,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net', 'https://unpkg.com'],
          scriptSrcAttr: ["'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          upgradeInsecureRequests: env.isProd ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: env.isProd ? { policy: 'same-origin' } : false,
    })
  );

  // Body parsing (preserve rawBody for webhook HMAC verification)
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        if (req.originalUrl && req.originalUrl.startsWith('/api/v1/webhooks/')) {
          req.rawBody = buf;
        }
      },
    })
  );
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(cookieParser());

  // Static assets
  app.use(express.static(path.join(__dirname, 'public'), { maxAge: env.isProd ? '7d' : 0 }));

  // Sessions & user context
  app.use(sessionMiddleware);
  app.use(csrfToken);
  app.use(requestLogger);

  // Global view locals
  app.locals.appName = env.appName;
  app.locals.nodeEnv = env.env;

  app.use(loadCurrentUser);

  // Protected uploaded files (logos/avatars) — only authenticated users can view
  app.use('/uploads', requireAuth, express.static(env.upload.dir, { dotfiles: 'deny', index: false }));

  // Webhook routes (HMAC verified, outside CSRF)
  app.use('/api/v1/webhooks', webhookRoutes);

  // CSRF protection for state-changing browser/API requests
  app.use(csrfProtect);

  // Routes
  app.use('/api/v1', apiRoutes);
  app.use('/', webRoutes);

  // Error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return { app, sessionMiddleware };
}

let defaultHandler = null;
function vercelAppHandler(req, res) {
  if (!defaultHandler) {
    defaultHandler = createApp().app;
  }
  return defaultHandler(req, res);
}
vercelAppHandler.createApp = createApp;

module.exports = vercelAppHandler;
