module.exports = (sequelize, DataTypes) => {
  const FollowUp = sequelize.define(
    'FollowUp',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      lead_id: { type: DataTypes.UUID },
      customer_id: { type: DataTypes.UUID },
      assigned_to: { type: DataTypes.UUID, allowNull: false },
      created_by: { type: DataTypes.UUID },
      title: { type: DataTypes.STRING(150), allowNull: false },
      notes: { type: DataTypes.TEXT },
      scheduled_at: { type: DataTypes.DATE, allowNull: false },
      timezone: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'Asia/Kolkata' },
      priority: {
        type: DataTypes.ENUM('low', 'medium', 'high', 'urgent'),
        allowNull: false,
        defaultValue: 'medium',
      },
      status: {
        type: DataTypes.ENUM('pending', 'completed', 'overdue', 'cancelled'),
        allowNull: false,
        defaultValue: 'pending',
      },
      completed_at: { type: DataTypes.DATE },
      reminder_sent_at: { type: DataTypes.DATE },
      overdue_notified_at: { type: DataTypes.DATE },
    },
    {
      tableName: 'follow_ups',
      underscored: true,
      timestamps: true,
      paranoid: true,
      indexes: [
        { fields: ['organization_id', 'assigned_to', 'status'] },
        { fields: ['organization_id', 'scheduled_at', 'status'] },
        { fields: ['organization_id', 'lead_id'] },
        { fields: ['organization_id', 'customer_id'] },
      ],
    }
  );

  FollowUp.associate = (models) => {
    FollowUp.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    FollowUp.belongsTo(models.Lead, { foreignKey: 'lead_id', as: 'lead' });
    FollowUp.belongsTo(models.Customer, { foreignKey: 'customer_id', as: 'customer' });
    FollowUp.belongsTo(models.User, { foreignKey: 'assigned_to', as: 'assignee' });
    FollowUp.belongsTo(models.User, { foreignKey: 'created_by', as: 'creator' });
  };

  return FollowUp;
};
