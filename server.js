const http = require('http');
const env = require('./config/env');
const logger = require('./config/logger');
const { sequelize } = require('./models');
const { createApp } = require('./app');
const { initSocket } = require('./sockets');
const { initQueue, closeQueue } = require('./config/queue');
const { startScheduler, stopScheduler } = require('./jobs/scheduler');
const { closeSessionPool } = require('./config/session');

async function bootstrap() {
  env.validateProductionConfig();

  try {
    await sequelize.authenticate();
    logger.info('PostgreSQL connection established successfully.');
  } catch (err) {
    logger.error('Unable to connect to PostgreSQL database', { error: err.message });
    process.exit(1);
  }

  await initQueue();

  const { app, sessionMiddleware } = createApp();
  const server = http.createServer(app);
  initSocket(server, sessionMiddleware);

  startScheduler();

  server.listen(env.port, () => {
    logger.info(`${env.appName} listening on ${env.appUrl} (port ${env.port}, env=${env.env})`);
  });

  // Graceful shutdown
  const shutdown = async (signal) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    await stopScheduler();
    await closeQueue();
    await closeSessionPool();
    server.close(async () => {
      await sequelize.close().catch(() => {});
      logger.info('Shutdown complete.');
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  logger.error('Fatal bootstrap error', { error: err.message, stack: err.stack });
  process.exit(1);
});
