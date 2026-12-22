const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const { Pool } = require('pg');
const env = require('./env');
const logger = require('./logger');

let pgPool = null;

function createSessionPool() {
  if (pgPool) return pgPool;
  const urlRequiresSsl = env.db.url && /sslmode=require/i.test(env.db.url);
  const ssl = (env.db.ssl || urlRequiresSsl || (env.isServerless && Boolean(env.db.url))) ? { rejectUnauthorized: false } : false;
  pgPool = env.db.url
    ? new Pool({ connectionString: env.db.url, ssl, max: 10 })
    : new Pool({
        host: env.db.host,
        port: env.db.port,
        database: env.env === 'test' ? (process.env.DB_TEST_NAME || `${env.db.name}_test`) : env.db.name,
        user: env.db.user,
        password: env.db.password,
        ssl,
        max: 10,
      });

  pgPool.on('error', (err) => {
    logger.error('Session PostgreSQL pool error', { error: err.message });
  });
  return pgPool;
}

function buildSessionMiddleware({ useMemoryStore = false } = {}) {
  const options = {
    name: 'aradhya.sid',
    secret: env.security.sessionSecret,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.security.cookieSecure,
      maxAge: env.security.sessionMaxAgeMs,
    },
  };

  if (!useMemoryStore && !env.isTest) {
    options.store = new pgSession({
      pool: createSessionPool(),
      tableName: 'sessions',
      createTableIfMissing: false,
      pruneSessionInterval: env.isServerless ? false : 60 * 15,
    });
  }

  return session(options);
}

async function closeSessionPool() {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
}

module.exports = { buildSessionMiddleware, closeSessionPool, createSessionPool };
