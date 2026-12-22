module.exports = (sequelize, DataTypes) => {
  const InsuranceClaim = sequelize.define(
    'InsuranceClaim',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      claim_ref: { type: DataTypes.STRING(60), allowNull: false },
      customer_id: { type: DataTypes.UUID, allowNull: false },
      policy_id: { type: DataTypes.UUID, allowNull: false },
      assigned_to: { type: DataTypes.UUID, allowNull: true },
      claim_type: { type: DataTypes.STRING(80), allowNull: false },
      claim_amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
      approved_amount: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
      submitted_date: { type: DataTypes.DATEONLY, allowNull: false },
      settled_date: { type: DataTypes.DATEONLY, allowNull: true },
      status: {
        type: DataTypes.ENUM('submitted', 'under_review', 'documents_required', 'approved', 'rejected', 'settled'),
        allowNull: false,
        defaultValue: 'submitted',
      },
      description: { type: DataTypes.TEXT },
    },
    {
      tableName: 'insurance_claims',
      underscored: true,
      timestamps: true,
      paranoid: true,
    }
  );

  InsuranceClaim.associate = (models) => {
    InsuranceClaim.belongsTo(models.Customer, { foreignKey: 'customer_id', as: 'customer' });
    InsuranceClaim.belongsTo(models.InsurancePolicy, { foreignKey: 'policy_id', as: 'policy' });
    InsuranceClaim.belongsTo(models.User, { foreignKey: 'assigned_to', as: 'assignee' });
    InsuranceClaim.hasMany(models.ClaimStatusHistory, { foreignKey: 'claim_id', as: 'history' });
  };

  return InsuranceClaim;
};
