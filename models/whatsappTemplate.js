module.exports = (sequelize, DataTypes) => {
  const WhatsAppTemplate = sequelize.define(
    'WhatsAppTemplate',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      name: { type: DataTypes.STRING(120), allowNull: false },
      slug: { type: DataTypes.STRING(80), allowNull: false },
      provider_template_name: { type: DataTypes.STRING(120) },
      language_code: { type: DataTypes.STRING(15), allowNull: false, defaultValue: 'en_US' },
      category: {
        type: DataTypes.ENUM('welcome', 'follow_up', 'appointment', 'thank_you', 'sale_confirmation', 'custom'),
        allowNull: false,
        defaultValue: 'custom',
      },
      body_text: { type: DataTypes.TEXT, allowNull: false },
      is_approved: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: 'whatsapp_templates',
      underscored: true,
      timestamps: true,
      indexes: [{ unique: true, fields: ['organization_id', 'slug'] }],
    }
  );

  WhatsAppTemplate.associate = (models) => {
    WhatsAppTemplate.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
  };

  return WhatsAppTemplate;
};
