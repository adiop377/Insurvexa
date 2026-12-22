module.exports = (sequelize, DataTypes) => {
  const Product = sequelize.define(
    'Product',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      code: { type: DataTypes.STRING(40) },
      name: { type: DataTypes.STRING(150), allowNull: false },
      category: { type: DataTypes.STRING(80) },
      description: { type: DataTypes.TEXT },
      price: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      tax_rate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
      default_commission_rate: { type: DataTypes.DECIMAL(6, 2), allowNull: false, defaultValue: 0 },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: 'products',
      underscored: true,
      timestamps: true,
      paranoid: true,
      indexes: [
        { fields: ['organization_id', 'is_active'] },
        { unique: true, fields: ['organization_id', 'code'], where: { deleted_at: null, code: { [sequelize.Sequelize.Op.ne]: null } } },
      ],
    }
  );

  Product.associate = (models) => {
    Product.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    Product.hasMany(models.Sale, { foreignKey: 'product_id', as: 'sales' });
  };

  return Product;
};
