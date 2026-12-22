module.exports = (sequelize, DataTypes) => {
  const WhatsAppMessage = sequelize.define(
    'WhatsAppMessage',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      template_id: { type: DataTypes.UUID },
      lead_id: { type: DataTypes.UUID },
      customer_id: { type: DataTypes.UUID },
      sent_by: { type: DataTypes.UUID },
      phone_number: { type: DataTypes.STRING(30), allowNull: false },
      direction: { type: DataTypes.ENUM('outbound', 'inbound'), allowNull: false, defaultValue: 'outbound' },
      channel: { type: DataTypes.ENUM('click_to_chat', 'cloud_api'), allowNull: false, defaultValue: 'click_to_chat' },
      message_body: { type: DataTypes.TEXT, allowNull: false },
      status: {
        type: DataTypes.ENUM('opened', 'queued', 'sent', 'delivered', 'read', 'failed', 'skipped'),
        allowNull: false,
        defaultValue: 'opened',
      },
      provider_message_id: { type: DataTypes.STRING(200) },
      error_message: { type: DataTypes.TEXT },
      sent_at: { type: DataTypes.DATE },
      delivered_at: { type: DataTypes.DATE },
      read_at: { type: DataTypes.DATE },
    },
    {
      tableName: 'whatsapp_messages',
      underscored: true,
      timestamps: true,
      indexes: [
        { fields: ['organization_id', 'phone_number'] },
        { fields: ['organization_id', 'customer_id'] },
        { fields: ['organization_id', 'lead_id'] },
        { fields: ['provider_message_id'] },
      ],
    }
  );

  WhatsAppMessage.associate = (models) => {
    WhatsAppMessage.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    WhatsAppMessage.belongsTo(models.WhatsAppTemplate, { foreignKey: 'template_id', as: 'template' });
    WhatsAppMessage.belongsTo(models.Lead, { foreignKey: 'lead_id', as: 'lead' });
    WhatsAppMessage.belongsTo(models.Customer, { foreignKey: 'customer_id', as: 'customer' });
    WhatsAppMessage.belongsTo(models.User, { foreignKey: 'sent_by', as: 'sender' });
  };

  return WhatsAppMessage;
};
