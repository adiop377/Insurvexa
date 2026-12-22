module.exports = (sequelize, DataTypes) => {
  const Organization = sequelize.define(
    'Organization',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      name: { type: DataTypes.STRING(150), allowNull: false },
      slug: { type: DataTypes.STRING(100), allowNull: false, unique: true },
      industry: { type: DataTypes.STRING(80), defaultValue: 'general' },
      email: { type: DataTypes.STRING(150) },
      phone: { type: DataTypes.STRING(30) },
      website: { type: DataTypes.STRING(255) },
      address: { type: DataTypes.TEXT },
      city: { type: DataTypes.STRING(80) },
      state: { type: DataTypes.STRING(80) },
      country: { type: DataTypes.STRING(80), defaultValue: 'India' },
      logo_url: { type: DataTypes.STRING(255) },
      timezone: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'Asia/Kolkata' },
      currency: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'INR' },
      currency_symbol: { type: DataTypes.STRING(5), allowNull: false, defaultValue: '₹' },
      status: {
        type: DataTypes.ENUM('active', 'suspended', 'trial', 'inactive'),
        allowNull: false,
        defaultValue: 'active',
      },
      settings: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    },
    {
      tableName: 'organizations',
      underscored: true,
      timestamps: true,
      paranoid: true,
    }
  );

  Organization.associate = (models) => {
    Organization.hasMany(models.User, { foreignKey: 'organization_id', as: 'users' });
    Organization.hasMany(models.Team, { foreignKey: 'organization_id', as: 'teams' });
    Organization.hasMany(models.Lead, { foreignKey: 'organization_id', as: 'leads' });
    Organization.hasMany(models.Customer, { foreignKey: 'organization_id', as: 'customers' });
    Organization.hasMany(models.Sale, { foreignKey: 'organization_id', as: 'sales' });
    Organization.hasMany(models.Product, { foreignKey: 'organization_id', as: 'products' });
    Organization.hasMany(models.Integration, { foreignKey: 'organization_id', as: 'integrations' });
  };

  return Organization;
};
