module.exports = (sequelize, DataTypes) => {
  const Commission = sequelize.define(
    'Commission',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      commission_code: { type: DataTypes.STRING(40), allowNull: false },
      policy_id: { type: DataTypes.UUID, allowNull: true },
      sale_id: { type: DataTypes.UUID, allowNull: true },
      advisor_id: { type: DataTypes.UUID, allowNull: false },
      base_amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
      commission_rate: { type: DataTypes.DECIMAL(6, 2), allowNull: false },
      commission_amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
      expected_date: { type: DataTypes.DATEONLY, allowNull: true },
      paid_date: { type: DataTypes.DATEONLY, allowNull: true },
      status: {
        type: DataTypes.ENUM('pending', 'approved', 'paid', 'rejected'),
        allowNull: false,
        defaultValue: 'pending',
      },
      approved_by: { type: DataTypes.UUID, allowNull: true },
      approved_at: { type: DataTypes.DATE },
      remarks: { type: DataTypes.TEXT },
    },
    {
      tableName: 'commissions',
      underscored: true,
      timestamps: true,
    }
  );

  Commission.associate = (models) => {
    Commission.belongsTo(models.InsurancePolicy, { foreignKey: 'policy_id', as: 'policy' });
    Commission.belongsTo(models.Sale, { foreignKey: 'sale_id', as: 'sale' });
    Commission.belongsTo(models.User, { foreignKey: 'advisor_id', as: 'advisor' });
    Commission.belongsTo(models.User, { foreignKey: 'approved_by', as: 'approver' });
  };

  return Commission;
};
