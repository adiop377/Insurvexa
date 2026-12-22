module.exports = (sequelize, DataTypes) => {
  const LoginHistory = sequelize.define(
    'LoginHistory',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      user_id: { type: DataTypes.UUID, allowNull: true },
      organization_id: { type: DataTypes.UUID, allowNull: true },
      email: { type: DataTypes.STRING(150), allowNull: false },
      status: { type: DataTypes.ENUM('success', 'failed', 'locked'), allowNull: false },
      reason: { type: DataTypes.STRING(150) },
      ip_address: { type: DataTypes.STRING(64) },
      user_agent: { type: DataTypes.TEXT },
    },
    {
      tableName: 'login_history',
      underscored: true,
      timestamps: true,
      updatedAt: false,
      indexes: [
        { fields: ['user_id', 'created_at'] },
        { fields: ['organization_id', 'created_at'] },
      ],
    }
  );

  LoginHistory.associate = (models) => {
    LoginHistory.belongsTo(models.User, { foreignKey: 'user_id', as: 'user' });
    LoginHistory.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
  };

  return LoginHistory;
};
