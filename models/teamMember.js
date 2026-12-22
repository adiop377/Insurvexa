module.exports = (sequelize, DataTypes) => {
  const TeamMember = sequelize.define(
    'TeamMember',
    {
      team_id: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
      user_id: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
      joined_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    {
      tableName: 'team_members',
      underscored: true,
      timestamps: false,
    }
  );

  return TeamMember;
};
