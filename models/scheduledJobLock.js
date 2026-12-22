module.exports = (sequelize, DataTypes) => {
  const ScheduledJobLock = sequelize.define(
    'ScheduledJobLock',
    {
      lock_key: { type: DataTypes.STRING(200), primaryKey: true },
      job_name: { type: DataTypes.STRING(100), allowNull: false },
      organization_id: { type: DataTypes.UUID },
      executed_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      metadata: { type: DataTypes.JSONB, defaultValue: {} },
    },
    {
      tableName: 'scheduled_job_locks',
      underscored: true,
      timestamps: false,
    }
  );

  return ScheduledJobLock;
};
