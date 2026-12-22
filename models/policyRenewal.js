module.exports = (sequelize, DataTypes) => {
  const PolicyRenewal = sequelize.define(
    'PolicyRenewal',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      policy_id: { type: DataTypes.UUID, allowNull: false },
      assigned_to: { type: DataTypes.UUID, allowNull: true },
      due_date: { type: DataTypes.DATEONLY, allowNull: false },
      renewal_amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
      status: {
        type: DataTypes.ENUM('pending', 'renewed', 'expired', 'missed'),
        allowNull: false,
        defaultValue: 'pending',
      },
      reminder_30_sent_at: { type: DataTypes.DATE },
      reminder_15_sent_at: { type: DataTypes.DATE },
      reminder_7_sent_at: { type: DataTypes.DATE },
      completed_at: { type: DataTypes.DATE },
      completed_by: { type: DataTypes.UUID, allowNull: true },
      notes: { type: DataTypes.TEXT },
    },
    {
      tableName: 'policy_renewals',
      underscored: true,
      timestamps: true,
    }
  );

  PolicyRenewal.associate = (models) => {
    PolicyRenewal.belongsTo(models.InsurancePolicy, { foreignKey: 'policy_id', as: 'policy' });
    PolicyRenewal.belongsTo(models.User, { foreignKey: 'assigned_to', as: 'advisor' });
    PolicyRenewal.belongsTo(models.User, { foreignKey: 'completed_by', as: 'completer' });
  };

  return PolicyRenewal;
};
