module.exports = (sequelize, DataTypes) => {
  const PremiumPayment = sequelize.define(
    'PremiumPayment',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      policy_id: { type: DataTypes.UUID, allowNull: false },
      customer_id: { type: DataTypes.UUID, allowNull: false },
      payment_code: { type: DataTypes.STRING(40), allowNull: false },
      amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
      paid_amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      due_date: { type: DataTypes.DATEONLY, allowNull: false },
      payment_date: { type: DataTypes.DATEONLY, allowNull: true },
      payment_mode: { type: DataTypes.STRING(50) },
      transaction_ref: { type: DataTypes.STRING(150) },
      status: {
        type: DataTypes.ENUM('pending', 'partially_paid', 'paid', 'overdue'),
        allowNull: false,
        defaultValue: 'pending',
      },
      remarks: { type: DataTypes.TEXT },
      recorded_by: { type: DataTypes.UUID, allowNull: true },
      verified_by: { type: DataTypes.UUID, allowNull: true },
      reminder_sent_at: { type: DataTypes.DATE },
      overdue_notified_at: { type: DataTypes.DATE },
    },
    {
      tableName: 'premium_payments',
      underscored: true,
      timestamps: true,
    }
  );

  PremiumPayment.associate = (models) => {
    PremiumPayment.belongsTo(models.InsurancePolicy, { foreignKey: 'policy_id', as: 'policy' });
    PremiumPayment.belongsTo(models.Customer, { foreignKey: 'customer_id', as: 'customer' });
    PremiumPayment.belongsTo(models.User, { foreignKey: 'recorded_by', as: 'recorder' });
    PremiumPayment.belongsTo(models.User, { foreignKey: 'verified_by', as: 'verifier' });
  };

  return PremiumPayment;
};
