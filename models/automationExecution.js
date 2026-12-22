module.exports = (sequelize, DataTypes) => {
  const AutomationExecution = sequelize.define(
    'AutomationExecution',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      rule_id: { type: DataTypes.UUID, allowNull: false },
      trigger_event: { type: DataTypes.STRING(60), allowNull: false },
      entity_type: { type: DataTypes.STRING(60) },
      entity_id: { type: DataTypes.UUID },
      idempotency_key: { type: DataTypes.STRING(180), unique: true },
      status: {
        type: DataTypes.ENUM('pending', 'running', 'completed', 'failed', 'skipped'),
        allowNull: false,
        defaultValue: 'pending',
      },
      attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      result: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      error_message: { type: DataTypes.TEXT },
      executed_at: { type: DataTypes.DATE },
    },
    {
      tableName: 'automation_executions',
      underscored: true,
      timestamps: true,
      indexes: [
        { fields: ['organization_id', 'status'] },
        { fields: ['rule_id', 'created_at'] },
      ],
    }
  );

  AutomationExecution.associate = (models) => {
    AutomationExecution.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    AutomationExecution.belongsTo(models.AutomationRule, { foreignKey: 'rule_id', as: 'rule' });
  };

  return AutomationExecution;
};
