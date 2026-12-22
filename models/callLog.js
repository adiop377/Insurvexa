module.exports = (sequelize, DataTypes) => {
  const CallLog = sequelize.define(
    'CallLog',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      call_code: { type: DataTypes.STRING(40), allowNull: false },
      lead_id: { type: DataTypes.UUID },
      customer_id: { type: DataTypes.UUID },
      user_id: { type: DataTypes.UUID, allowNull: false },
      phone_number: { type: DataTypes.STRING(30), allowNull: false },
      call_type: {
        type: DataTypes.ENUM('incoming', 'outgoing', 'missed'),
        allowNull: false,
      },
      call_status: {
        type: DataTypes.ENUM('connected', 'not_answered', 'busy', 'failed', 'completed'),
        allowNull: false,
      },
      called_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      duration_seconds: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      notes: { type: DataTypes.TEXT },
      next_follow_up_at: { type: DataTypes.DATE },
      source: {
        type: DataTypes.ENUM('manual', 'android_app', 'cloud_telephony'),
        allowNull: false,
        defaultValue: 'manual',
      },
      external_call_id: { type: DataTypes.STRING(150) },
      recording_url: { type: DataTypes.STRING(500) },
      metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    },
    {
      tableName: 'call_logs',
      underscored: true,
      timestamps: true,
      indexes: [
        { unique: true, fields: ['organization_id', 'call_code'] },
        { fields: ['organization_id', 'user_id', 'called_at'] },
        { fields: ['organization_id', 'lead_id'] },
        { fields: ['organization_id', 'customer_id'] },
        { fields: ['organization_id', 'call_status'] },
      ],
    }
  );

  CallLog.associate = (models) => {
    CallLog.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    CallLog.belongsTo(models.Lead, { foreignKey: 'lead_id', as: 'lead' });
    CallLog.belongsTo(models.Customer, { foreignKey: 'customer_id', as: 'customer' });
    CallLog.belongsTo(models.User, { foreignKey: 'user_id', as: 'user' });
  };

  return CallLog;
};
