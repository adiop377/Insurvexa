const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const env = process.env.NODE_ENV || 'development';
const isProd = env === 'production';
const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const os = require('os');

function toBool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['true', '1', 'yes'].includes(String(value).toLowerCase());
}

function toInt(value, fallback) {
  const parsed = parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

const config = {
  env,
  isProd,
  isTest: env === 'test',
  isServerless,
  port: toInt(process.env.PORT, 3000),
  appName: process.env.APP_NAME || 'INSURVEXA',
  appUrl: process.env.APP_URL || 'http://localhost:3000',
  defaultTimezone: process.env.DEFAULT_TIMEZONE || 'Asia/Kolkata',
  defaultCurrency: process.env.DEFAULT_CURRENCY || 'INR',
  defaultCurrencySymbol: process.env.DEFAULT_CURRENCY_SYMBOL || '₹',

  security: {
    sessionSecret: process.env.SESSION_SECRET || (isProd ? '' : 'dev_insecure_session_secret_change_in_production_32ch'),
    encryptionKey: process.env.ENCRYPTION_KEY || (isProd ? '' : '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
    cookieSecure: toBool(process.env.COOKIE_SECURE, isProd),
    trustProxy: toInt(process.env.TRUST_PROXY, isProd ? 1 : 0),
    loginMaxAttempts: toInt(process.env.LOGIN_MAX_ATTEMPTS, 5),
    loginLockMinutes: toInt(process.env.LOGIN_LOCK_MINUTES, 15),
    sessionMaxAgeMs: toInt(process.env.SESSION_MAX_AGE_HOURS, 24) * 60 * 60 * 1000,
    bcryptRounds: toInt(process.env.BCRYPT_ROUNDS, env === 'test' ? 4 : 10),
  },

  db: {
    url: process.env.DATABASE_URL || '',
    host: process.env.DB_HOST || '127.0.0.1',
    port: toInt(process.env.DB_PORT, 5432),
    name: process.env.DB_NAME || 'aradhya_crm',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    ssl: toBool(process.env.DB_SSL, false),
    poolMax: toInt(process.env.DB_POOL_MAX, 20),
    poolMin: toInt(process.env.DB_POOL_MIN, 2),
  },

  redis: {
    url: process.env.REDIS_URL || '',
  },

  jobs: {
    enabled: toBool(process.env.ENABLE_SCHEDULER, !['test'].includes(env)),
    reminderCron: process.env.REMINDER_CRON || '*/5 * * * *',
    staleLeadCron: process.env.STALE_LEAD_CRON || '0 9 * * *',
    staleLeadDays: toInt(process.env.STALE_LEAD_DAYS, 3),
    dailySummaryCron: process.env.DAILY_SUMMARY_CRON || '0 20 * * *',
  },

  smtp: {
    host: process.env.SMTP_HOST || '',
    port: toInt(process.env.SMTP_PORT, 587),
    secure: toBool(process.env.SMTP_SECURE, false),
    user: process.env.SMTP_USER || '',
    password: process.env.SMTP_PASSWORD || '',
    fromName: process.env.SMTP_FROM_NAME || 'INSURVEXA',
    fromEmail: process.env.SMTP_FROM_EMAIL || 'no-reply@aradhyacrm.local',
  },

  whatsapp: {
    apiVersion: process.env.WHATSAPP_API_VERSION || 'v21.0',
    webhookVerifyToken: process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '',
    appSecret: process.env.WHATSAPP_APP_SECRET || '',
  },

  telephony: {
    webhookSecret: process.env.TELEPHONY_WEBHOOK_SECRET || '',
  },

  upload: {
    dir: isServerless
      ? path.join(os.tmpdir(), 'insurvexa-uploads')
      : path.resolve(process.cwd(), process.env.UPLOAD_DIR || './uploads'),
    maxSizeMb: toInt(process.env.MAX_UPLOAD_SIZE_MB, 5),
  },

  log: {
    level: process.env.LOG_LEVEL || (isProd ? 'info' : 'debug'),
    dir: isServerless
      ? path.join(os.tmpdir(), 'insurvexa-logs')
      : path.resolve(process.cwd(), process.env.LOG_DIR || './logs'),
  },
};

function validateProductionConfig() {
  if (!config.isProd) return;
  const errors = [];
  if (!config.security.sessionSecret || config.security.sessionSecret.length < 32) {
    errors.push('SESSION_SECRET must be set and at least 32 characters in production.');
  }
  if (!/^[0-9a-fA-F]{64}$/.test(config.security.encryptionKey)) {
    errors.push('ENCRYPTION_KEY must be a 64-character hex string (32 bytes) in production.');
  }
  if (errors.length) {
    throw new Error(`Configuration validation failed:\n- ${errors.join('\n- ')}`);
  }
}

module.exports = { ...config, validateProductionConfig };
