const env = require('./env');
const logger = require('./logger');

let redisConnection = null;
let bullQueue = null;
let bullEnabled = false;

async function initQueue() {
  if (!env.redis.url) {
    logger.info('REDIS_URL not configured — using node-cron + PostgreSQL job fallback');
    return { mode: 'cron-db', queue: null };
  }

  try {
    const IORedis = require('ioredis');
    const { Queue } = require('bullmq');

    redisConnection = new IORedis(env.redis.url, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      retryStrategy: (times) => (times > 3 ? null : Math.min(times * 500, 2000)),
    });

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Redis connection timeout')), 4000);
      redisConnection.once('ready', () => {
        clearTimeout(timer);
        resolve();
      });
      redisConnection.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    bullQueue = new Queue('aradhya-crm-jobs', { connection: redisConnection });
    bullEnabled = true;
    logger.info('BullMQ + Redis job queue initialized');
    return { mode: 'bullmq', queue: bullQueue, connection: redisConnection };
  } catch (err) {
    logger.warn('Redis unavailable — falling back to node-cron + PostgreSQL execution', {
      error: err.message,
    });
    if (redisConnection) {
      try {
        redisConnection.disconnect();
      } catch (_) {
        // ignore
      }
      redisConnection = null;
    }
    bullEnabled = false;
    return { mode: 'cron-db', queue: null };
  }
}

function getQueue() {
  return bullEnabled ? bullQueue : null;
}

function getRedisConnection() {
  return bullEnabled ? redisConnection : null;
}

function isBullEnabled() {
  return bullEnabled;
}

async function closeQueue() {
  if (bullQueue) {
    await bullQueue.close();
    bullQueue = null;
  }
  if (redisConnection) {
    await redisConnection.quit().catch(() => redisConnection.disconnect());
    redisConnection = null;
  }
  bullEnabled = false;
}

module.exports = { initQueue, getQueue, getRedisConnection, isBullEnabled, closeQueue };
