const fs = require('fs');
const path = require('path');
const winston = require('winston');
const env = require('./env');

const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.errors({ stack: true }),
  winston.format.splat(),
  winston.format.json()
);

const consoleFormat = winston.format.combine(
  winston.format.colorize(),
  winston.format.timestamp({ format: 'HH:mm:ss' }),
  winston.format.printf(({ timestamp, level, message, ...meta }) => {
    const rest = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
    return `${timestamp} ${level}: ${message}${rest}`;
  })
);

const transports = [];
const exceptionHandlers = [];
const rejectionHandlers = [];

// On Vercel/Lambda serverless, filesystem is read-only — log to stdout/stderr only.
if (!env.isServerless) {
  try {
    if (!fs.existsSync(env.log.dir)) {
      fs.mkdirSync(env.log.dir, { recursive: true });
    }
    transports.push(
      new winston.transports.File({
        filename: path.join(env.log.dir, 'error.log'),
        level: 'error',
        maxsize: 5 * 1024 * 1024,
        maxFiles: 5,
      }),
      new winston.transports.File({
        filename: path.join(env.log.dir, 'combined.log'),
        maxsize: 10 * 1024 * 1024,
        maxFiles: 7,
      })
    );
    exceptionHandlers.push(
      new winston.transports.File({ filename: path.join(env.log.dir, 'exceptions.log') })
    );
    rejectionHandlers.push(
      new winston.transports.File({ filename: path.join(env.log.dir, 'rejections.log') })
    );
  } catch (_) {
    // Fallback to console-only logging if directory is not writable
  }
}

if (!env.isTest || transports.length === 0) {
  transports.push(
    new winston.transports.Console({
      format: env.isProd ? logFormat : consoleFormat,
    })
  );
}

const logger = winston.createLogger({
  level: env.log.level,
  defaultMeta: { service: 'insurvexa' },
  format: logFormat,
  transports,
  ...(exceptionHandlers.length ? { exceptionHandlers } : {}),
  ...(rejectionHandlers.length ? { rejectionHandlers } : {}),
});

module.exports = logger;
