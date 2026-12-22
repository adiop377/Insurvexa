module.exports = (sequelize, DataTypes) => {
  const AutomationRule = sequelize.define(
    'AutomationRule',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      name: { type: DataTypes.STRING(150), allowNull: false },
      description: { type: DataTypes.TEXT },
      trigger_event: {
        type: DataTypes.ENUM(
          'lead_created',
          'lead_assigned',
          'lead_status_changed',
          'follow_up_due',
          'follow_up_overdue',
          'lead_converted',
          'employee_created',
          'sale_completed',
          'policy_renewal_due',
          'premium_overdue',
          'commission_approved',
          'claim_status_changed'
        ),
        allowNull: false,
      },
      conditions: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      actions: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
      is_enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      execution_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      last_executed_at: { type: DataTypes.DATE },
      created_by: { type: DataTypes.UUID },
    },
    {
      tableName: 'automation_rules',
      underscored: true,
      timestamps: true,
      paranoid: true,
      indexes: [
        { fields: ['organization_id', 'trigger_event', 'is_enabled'] },
      ],
    }
  );

  AutomationRule.associate = (models) => {
    AutomationRule.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    AutomationRule.belongsTo(models.User, { foreignKey: 'created_by', as: 'creator' });
    AutomationRule.hasMany(models.AutomationExecution, { foreignKey: 'rule_id', as: 'executions' });
  };

  return AutomationRule;
};
