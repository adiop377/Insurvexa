module.exports = (sequelize, DataTypes) => {
  const LeadAssignment = sequelize.define(
    'LeadAssignment',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      lead_id: { type: DataTypes.UUID, allowNull: false },
      assigned_from: { type: DataTypes.UUID },
      assigned_to: { type: DataTypes.UUID, allowNull: false },
      assigned_by: { type: DataTypes.UUID },
      reason: { type: DataTypes.STRING(255) },
    },
    {
      tableName: 'lead_assignments',
      underscored: true,
      timestamps: true,
      updatedAt: false,
      indexes: [
        { fields: ['organization_id', 'lead_id'] },
        { fields: ['organization_id', 'assigned_to'] },
      ],
    }
  );

  LeadAssignment.associate = (models) => {
    LeadAssignment.belongsTo(models.Lead, { foreignKey: 'lead_id', as: 'lead' });
    LeadAssignment.belongsTo(models.User, { foreignKey: 'assigned_from', as: 'previousAssignee' });
    LeadAssignment.belongsTo(models.User, { foreignKey: 'assigned_to', as: 'newAssignee' });
    LeadAssignment.belongsTo(models.User, { foreignKey: 'assigned_by', as: 'assigner' });
  };

  return LeadAssignment;
};
