module.exports = (sequelize, DataTypes) => {
  const Team = sequelize.define(
    'Team',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      manager_id: { type: DataTypes.UUID },
      name: { type: DataTypes.STRING(120), allowNull: false },
      description: { type: DataTypes.TEXT },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: 'teams',
      underscored: true,
      timestamps: true,
      paranoid: true,
      indexes: [
        { unique: true, fields: ['organization_id', 'name'], where: { deleted_at: null } },
        { fields: ['organization_id', 'manager_id'] },
      ],
    }
  );

  Team.associate = (models) => {
    Team.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    Team.belongsTo(models.User, { foreignKey: 'manager_id', as: 'manager' });
    Team.belongsToMany(models.User, {
      through: models.TeamMember,
      foreignKey: 'team_id',
      otherKey: 'user_id',
      as: 'members',
    });
  };

  return Team;
};
