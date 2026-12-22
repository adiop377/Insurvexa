module.exports = (sequelize, DataTypes) => {
  const Notification = sequelize.define(
    'Notification',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: true },
      user_id: { type: DataTypes.UUID, allowNull: false },
      type: {
        type: DataTypes.STRING(60),
        allowNull: false,
      },
      title: { type: DataTypes.STRING(150), allowNull: false },
      message: { type: DataTypes.TEXT, allowNull: false },
      link: { type: DataTypes.STRING(255) },
      entity_type: { type: DataTypes.STRING(50) },
      entity_id: { type: DataTypes.UUID },
      is_read: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      read_at: { type: DataTypes.DATE },
    },
    {
      tableName: 'notifications',
      underscored: true,
      timestamps: true,
      updatedAt: false,
      indexes: [
        { fields: ['user_id', 'is_read', 'created_at'] },
        { fields: ['organization_id', 'created_at'] },
      ],
    }
  );

  Notification.associate = (models) => {
    Notification.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    Notification.belongsTo(models.User, { foreignKey: 'user_id', as: 'user' });
  };

  return Notification;
};
