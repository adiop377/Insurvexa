module.exports = (sequelize, DataTypes) => {
  const User = sequelize.define(
    'User',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: true }, // null only for super_admin
      role_id: { type: DataTypes.UUID, allowNull: false },
      manager_id: { type: DataTypes.UUID, allowNull: true },
      employee_code: { type: DataTypes.STRING(40) },
      full_name: { type: DataTypes.STRING(150), allowNull: false },
      email: { type: DataTypes.STRING(150), allowNull: false },
      password_hash: { type: DataTypes.STRING(255), allowNull: false },
      phone: { type: DataTypes.STRING(30) },
      avatar_url: { type: DataTypes.STRING(255) },
      address: { type: DataTypes.TEXT },
      department: { type: DataTypes.STRING(80) },
      designation: { type: DataTypes.STRING(80) },
      joining_date: { type: DataTypes.DATEONLY },
      advisor_code: { type: DataTypes.STRING(40) },
      advisor_status: {
        type: DataTypes.ENUM('active', 'inactive', 'onboarding'),
        allowNull: false,
        defaultValue: 'active',
      },
      recruited_by: { type: DataTypes.UUID, allowNull: true },
      monthly_sales_target: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      monthly_premium_target: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      monthly_calls_target: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      status: {
        type: DataTypes.ENUM('active', 'inactive', 'suspended'),
        allowNull: false,
        defaultValue: 'active',
      },
      failed_login_attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      locked_until: { type: DataTypes.DATE },
      last_login_at: { type: DataTypes.DATE },
      preferences: { type: DataTypes.JSONB, allowNull: false, defaultValue: { theme: 'light' } },
    },
    {
      tableName: 'users',
      underscored: true,
      timestamps: true,
      paranoid: true,
      indexes: [
        { unique: true, fields: ['email'], where: { deleted_at: null } },
        { fields: ['organization_id', 'status'] },
        { fields: ['organization_id', 'manager_id'] },
        { fields: ['organization_id', 'role_id'] },
      ],
    }
  );

  User.associate = (models) => {
    User.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    User.belongsTo(models.Role, { foreignKey: 'role_id', as: 'role' });
    User.belongsTo(models.User, { foreignKey: 'manager_id', as: 'manager' });
    User.hasMany(models.User, { foreignKey: 'manager_id', as: 'directReports' });
    User.belongsTo(models.User, { foreignKey: 'recruited_by', as: 'recruiter' });
    User.hasMany(models.User, { foreignKey: 'recruited_by', as: 'recruits' });
    User.hasMany(models.InsurancePolicy, { foreignKey: 'assigned_to', as: 'policies' });
    User.hasMany(models.Commission, { foreignKey: 'advisor_id', as: 'commissions' });
    User.hasMany(models.Attendance, { foreignKey: 'user_id', as: 'attendanceRecords' });
    User.belongsToMany(models.Team, {
      through: models.TeamMember,
      foreignKey: 'user_id',
      otherKey: 'team_id',
      as: 'teams',
    });
    User.hasMany(models.Lead, { foreignKey: 'assigned_to', as: 'assignedLeads' });
    User.hasMany(models.CallLog, { foreignKey: 'user_id', as: 'callLogs' });
    User.hasMany(models.FollowUp, { foreignKey: 'assigned_to', as: 'followUps' });
    User.hasMany(models.Sale, { foreignKey: 'assigned_to', as: 'sales' });
    User.hasMany(models.Notification, { foreignKey: 'user_id', as: 'notifications' });
    User.hasMany(models.LoginHistory, { foreignKey: 'user_id', as: 'loginHistory' });
  };

  return User;
};
