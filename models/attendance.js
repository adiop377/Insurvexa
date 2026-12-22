module.exports = (sequelize, DataTypes) => {
  const Attendance = sequelize.define(
    'Attendance',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      user_id: { type: DataTypes.UUID, allowNull: false },
      attendance_date: { type: DataTypes.DATEONLY, allowNull: false },
      check_in_at: { type: DataTypes.DATE, allowNull: true },
      check_out_at: { type: DataTypes.DATE, allowNull: true },
      duration_minutes: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      status: {
        type: DataTypes.ENUM('present', 'absent', 'half_day', 'leave'),
        allowNull: false,
        defaultValue: 'present',
      },
      notes: { type: DataTypes.TEXT },
    },
    {
      tableName: 'attendance',
      underscored: true,
      timestamps: true,
    }
  );

  Attendance.associate = (models) => {
    Attendance.belongsTo(models.User, { foreignKey: 'user_id', as: 'user' });
  };

  return Attendance;
};
