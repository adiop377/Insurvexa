module.exports = (sequelize, DataTypes) => {
  const EmailLog = sequelize.define(
    'EmailLog',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      template_id: { type: DataTypes.UUID },
      lead_id: { type: DataTypes.UUID },
      customer_id: { type: DataTypes.UUID },
      sent_by: { type: DataTypes.UUID },
      to_email: { type: DataTypes.STRING(150), allowNull: false },
      subject: { type: DataTypes.STRING(200), allowNull: false },
      body_preview: { type: DataTypes.TEXT },
      status: {
        type: DataTypes.ENUM('queued', 'sent', 'failed', 'skipped'),
        allowNull: false,
        defaultValue: 'queued',
      },
      provider_message_id: { type: DataTypes.STRING(200) },
      error_message: { type: DataTypes.TEXT },
      sent_at: { type: DataTypes.DATE },
    },
    {
      tableName: 'email_logs',
      underscored: true,
      timestamps: true,
      updatedAt: false,
      indexes: [
        { fields: ['organization_id', 'status'] },
        { fields: ['organization_id', 'created_at'] },
      ],
    }
  );

  EmailLog.associate = (models) => {
    EmailLog.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    EmailLog.belongsTo(models.EmailTemplate, { foreignKey: 'template_id', as: 'template' });
    EmailLog.belongsTo(models.Lead, { foreignKey: 'lead_id', as: 'lead' });
    EmailLog.belongsTo(models.Customer, { foreignKey: 'customer_id', as: 'customer' });
    EmailLog.belongsTo(models.User, { foreignKey: 'sent_by', as: 'sender' });
  };

  return EmailLog;
};
