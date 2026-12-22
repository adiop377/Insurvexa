const fs = require('fs');
const path = require('path');
const winston = require('winston');
const env = require('./env');

if (!fs.existsSync(env.log.dir)) {
  fs.mkdirSync(env.log.dir, { recursive: true });
}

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

const transports = [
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
  }),
];

if (!env.isTest) {
  transports.push(
    new winston.transports.Console({
      format: env.isProd ? logFormat : consoleFormat,
    })
  );
}

const logger = winston.createLogger({
  level: env.log.level,
  defaultMeta: { service: 'aradhya-crm' },
  format: logFormat,
  transports,
  exceptionHandlers: [
    new winston.transports.File({ filename: path.join(env.log.dir, 'exceptions.log') }),
  ],
  rejectionHandlers: [
    new winston.transports.File({ filename: path.join(env.log.dir, 'rejections.log') }),
  ],
});

module.exports = logger;
