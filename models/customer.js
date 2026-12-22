module.exports = (sequelize, DataTypes) => {
  const Customer = sequelize.define(
    'Customer',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      customer_code: { type: DataTypes.STRING(40), allowNull: false },
      full_name: { type: DataTypes.STRING(150), allowNull: false },
      phone: { type: DataTypes.STRING(30), allowNull: false },
      alternate_phone: { type: DataTypes.STRING(30) },
      email: { type: DataTypes.STRING(150) },
      address: { type: DataTypes.TEXT },
      city: { type: DataTypes.STRING(80) },
      state: { type: DataTypes.STRING(80) },
      assigned_to: { type: DataTypes.UUID },
      status: {
        type: DataTypes.ENUM('active', 'inactive', 'churned'),
        allowNull: false,
        defaultValue: 'active',
      },
      customer_since: { type: DataTypes.DATEONLY, defaultValue: DataTypes.NOW },
      whatsapp_opt_in: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      notes: { type: DataTypes.TEXT },
    },
    {
      tableName: 'customers',
      underscored: true,
      timestamps: true,
      paranoid: true,
      indexes: [
        { unique: true, fields: ['organization_id', 'customer_code'] },
        { unique: true, fields: ['organization_id', 'phone'], where: { deleted_at: null } },
        { fields: ['organization_id', 'assigned_to'] },
        { fields: ['organization_id', 'status'] },
      ],
    }
  );

  Customer.associate = (models) => {
    Customer.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    Customer.belongsTo(models.User, { foreignKey: 'assigned_to', as: 'assignee' });
    Customer.hasMany(models.Lead, { foreignKey: 'customer_id', as: 'leads' });
    Customer.hasMany(models.Sale, { foreignKey: 'customer_id', as: 'sales' });
    Customer.hasMany(models.CallLog, { foreignKey: 'customer_id', as: 'callLogs' });
    Customer.hasMany(models.FollowUp, { foreignKey: 'customer_id', as: 'followUps' });
    Customer.hasMany(models.InsurancePolicy, { foreignKey: 'customer_id', as: 'policies' });
    Customer.hasMany(models.PremiumPayment, { foreignKey: 'customer_id', as: 'premiums' });
    Customer.hasMany(models.InsuranceClaim, { foreignKey: 'customer_id', as: 'claims' });
  };

  return Customer;
};
