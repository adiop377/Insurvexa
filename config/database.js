const env = require('./env');

const urlRequiresSsl = env.db.url && /sslmode=require/i.test(env.db.url);
const useSsl = env.db.ssl || urlRequiresSsl || (env.isServerless && Boolean(env.db.url));
const dialectOptions = useSsl
  ? { ssl: { require: true, rejectUnauthorized: false } }
  : {};

const baseConfig = {
  dialect: 'postgres',
  logging: false,
  pool: {
    max: env.db.poolMax,
    min: env.db.poolMin,
    acquire: 30000,
    idle: 10000,
  },
  dialectOptions,
  define: {
    underscored: true,
    timestamps: true,
  },
};

function buildConfig(dbNameOverride) {
  if (env.db.url && !dbNameOverride) {
    return {
      url: env.db.url,
      use_env_variable: 'DATABASE_URL',
      ...baseConfig,
    };
  }
  return {
    username: env.db.user,
    password: env.db.password,
    database: dbNameOverride || env.db.name,
    host: env.db.host,
    port: env.db.port,
    ...baseConfig,
  };
}

module.exports = {
  development: buildConfig(),
  test: buildConfig(process.env.DB_TEST_NAME || `${env.db.name}_test`),
  production: buildConfig(),
};
