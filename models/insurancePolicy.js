module.exports = (sequelize, DataTypes) => {
  const InsurancePolicy = sequelize.define(
    'InsurancePolicy',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      policy_number: { type: DataTypes.STRING(80), allowNull: false },
      customer_id: { type: DataTypes.UUID, allowNull: false },
      product_id: { type: DataTypes.UUID, allowNull: true },
      assigned_to: { type: DataTypes.UUID, allowNull: true },
      insurance_company: { type: DataTypes.STRING(150), allowNull: false },
      policy_type: { type: DataTypes.STRING(80), allowNull: false },
      product_name: { type: DataTypes.STRING(150), allowNull: false },
      sum_assured: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      premium_amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
      payment_frequency: {
        type: DataTypes.ENUM('monthly', 'quarterly', 'half_yearly', 'yearly', 'single'),
        allowNull: false,
        defaultValue: 'yearly',
      },
      start_date: { type: DataTypes.DATEONLY, allowNull: false },
      renewal_date: { type: DataTypes.DATEONLY, allowNull: true },
      maturity_date: { type: DataTypes.DATEONLY, allowNull: true },
      status: {
        type: DataTypes.ENUM('pending', 'active', 'expired', 'cancelled', 'lapsed'),
        allowNull: false,
        defaultValue: 'active',
      },
      nominee_name: { type: DataTypes.STRING(150) },
      notes: { type: DataTypes.TEXT },
    },
    {
      tableName: 'insurance_policies',
      underscored: true,
      timestamps: true,
      paranoid: true,
    }
  );

  InsurancePolicy.associate = (models) => {
    InsurancePolicy.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    InsurancePolicy.belongsTo(models.Customer, { foreignKey: 'customer_id', as: 'customer' });
    InsurancePolicy.belongsTo(models.Product, { foreignKey: 'product_id', as: 'product' });
    InsurancePolicy.belongsTo(models.User, { foreignKey: 'assigned_to', as: 'advisor' });
    InsurancePolicy.hasMany(models.PolicyRenewal, { foreignKey: 'policy_id', as: 'renewals' });
    InsurancePolicy.hasMany(models.PremiumPayment, { foreignKey: 'policy_id', as: 'premiums' });
    InsurancePolicy.hasMany(models.Commission, { foreignKey: 'policy_id', as: 'commissions' });
    InsurancePolicy.hasMany(models.InsuranceClaim, { foreignKey: 'policy_id', as: 'claims' });
  };

  return InsurancePolicy;
};
