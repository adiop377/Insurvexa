module.exports = (sequelize, DataTypes) => {
  const Sale = sequelize.define(
    'Sale',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      sale_code: { type: DataTypes.STRING(40), allowNull: false },
      customer_id: { type: DataTypes.UUID, allowNull: false },
      lead_id: { type: DataTypes.UUID },
      assigned_to: { type: DataTypes.UUID, allowNull: false },
      product_id: { type: DataTypes.UUID },
      product_name: { type: DataTypes.STRING(150) },
      deal_value: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
      discount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      final_amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
      payment_status: {
        type: DataTypes.ENUM('pending', 'partial', 'paid', 'failed', 'refunded'),
        allowNull: false,
        defaultValue: 'pending',
      },
      payment_date: { type: DataTypes.DATEONLY },
      transaction_ref: { type: DataTypes.STRING(150) },
      gateway: { type: DataTypes.STRING(50), defaultValue: 'manual' },
      notes: { type: DataTypes.TEXT },
    },
    {
      tableName: 'sales',
      underscored: true,
      timestamps: true,
      paranoid: true,
      indexes: [
        { unique: true, fields: ['organization_id', 'sale_code'] },
        { fields: ['organization_id', 'customer_id'] },
        { fields: ['organization_id', 'assigned_to'] },
        { fields: ['organization_id', 'payment_status'] },
        { fields: ['organization_id', 'created_at'] },
      ],
    }
  );

  Sale.associate = (models) => {
    Sale.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    Sale.belongsTo(models.Customer, { foreignKey: 'customer_id', as: 'customer' });
    Sale.belongsTo(models.Lead, { foreignKey: 'lead_id', as: 'lead' });
    Sale.belongsTo(models.User, { foreignKey: 'assigned_to', as: 'assignee' });
    Sale.belongsTo(models.Product, { foreignKey: 'product_id', as: 'product' });
  };

  return Sale;
};
