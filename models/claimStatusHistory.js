module.exports = (sequelize, DataTypes) => {
  const ClaimStatusHistory = sequelize.define(
    'ClaimStatusHistory',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      claim_id: { type: DataTypes.UUID, allowNull: false },
      changed_by: { type: DataTypes.UUID, allowNull: true },
      from_status: { type: DataTypes.STRING(40) },
      to_status: { type: DataTypes.STRING(40), allowNull: false },
      remarks: { type: DataTypes.TEXT },
    },
    {
      tableName: 'claim_status_history',
      underscored: true,
      timestamps: true,
      updatedAt: false,
    }
  );

  ClaimStatusHistory.associate = (models) => {
    ClaimStatusHistory.belongsTo(models.InsuranceClaim, { foreignKey: 'claim_id', as: 'claim' });
    ClaimStatusHistory.belongsTo(models.User, { foreignKey: 'changed_by', as: 'user' });
  };

  return ClaimStatusHistory;
};
