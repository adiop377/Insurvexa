module.exports = (sequelize, DataTypes) => {
  const RolePermission = sequelize.define(
    'RolePermission',
    {
      role_id: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
      permission_id: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
    },
    {
      tableName: 'role_permissions',
      underscored: true,
      timestamps: false,
    }
  );

  return RolePermission;
};
