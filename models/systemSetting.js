module.exports = (sequelize, DataTypes) => {
  const SystemSetting = sequelize.define(
    'SystemSetting',
    {
      key: { type: DataTypes.STRING(100), primaryKey: true },
      value: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      description: { type: DataTypes.STRING(255) },
      updated_by: { type: DataTypes.UUID },
    },
    {
      tableName: 'system_settings',
      underscored: true,
      timestamps: true,
    }
  );

  return SystemSetting;
};
