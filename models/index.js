const fs = require('fs');
const path = require('path');
const { Sequelize, DataTypes } = require('sequelize');
const pg = require('pg'); // Explicit require so Vercel/NFT bundles pg cleanly
const env = require('../config/env');
const dbConfigAll = require('../config/database');

const currentEnv = env.env || 'development';
const dbConfig = { ...(dbConfigAll[currentEnv] || dbConfigAll.development), dialectModule: pg };

const sequelize = dbConfig.url
  ? new Sequelize(dbConfig.url, dbConfig)
  : new Sequelize(dbConfig.database, dbConfig.username, dbConfig.password, dbConfig);

const db = {};

fs.readdirSync(__dirname)
  .filter((file) => file.endsWith('.js') && file !== 'index.js')
  .forEach((file) => {
    const modelDef = require(path.join(__dirname, file));
    const model = modelDef(sequelize, DataTypes);
    db[model.name] = model;
  });

Object.keys(db).forEach((modelName) => {
  if (typeof db[modelName].associate === 'function') {
    db[modelName].associate(db);
  }
});

db.sequelize = sequelize;
db.Sequelize = Sequelize;

module.exports = db;
