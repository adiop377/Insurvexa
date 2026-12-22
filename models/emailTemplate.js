module.exports = (sequelize, DataTypes) => {
  const EmailTemplate = sequelize.define(
    'EmailTemplate',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      name: { type: DataTypes.STRING(120), allowNull: false },
      slug: { type: DataTypes.STRING(80), allowNull: false },
      subject: { type: DataTypes.STRING(200), allowNull: false },
      body_html: { type: DataTypes.TEXT, allowNull: false },
      body_text: { type: DataTypes.TEXT },
      category: {
        type: DataTypes.ENUM('welcome', 'follow_up', 'notification', 'sale_confirmation', 'custom'),
        allowNull: false,
        defaultValue: 'custom',
      },
      variables: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: 'email_templates',
      underscored: true,
      timestamps: true,
      indexes: [{ unique: true, fields: ['organization_id', 'slug'] }],
    }
  );

  EmailTemplate.associate = (models) => {
    EmailTemplate.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
  };

  return EmailTemplate;
};
