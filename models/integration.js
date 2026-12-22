module.exports = (sequelize, DataTypes) => {
  const Integration = sequelize.define(
    'Integration',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      provider: {
        type: DataTypes.ENUM('smtp', 'whatsapp_cloud', 'telephony', 'payment_gateway'),
        allowNull: false,
      },
      is_enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      config: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      secrets_encrypted: { type: DataTypes.TEXT }, // AES-256-GCM encrypted JSON blob
      last_tested_at: { type: DataTypes.DATE },
      last_test_status: { type: DataTypes.STRING(40) },
      last_test_message: { type: DataTypes.TEXT },
    },
    {
      tableName: 'integrations',
      underscored: true,
      timestamps: true,
      indexes: [{ unique: true, fields: ['organization_id', 'provider'] }],
    }
  );

  Integration.associate = (models) => {
    Integration.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
  };

  return Integration;
};
