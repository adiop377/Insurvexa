module.exports = (sequelize, DataTypes) => {
  const LeadStatus = sequelize.define(
    'LeadStatus',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      name: { type: DataTypes.STRING(80), allowNull: false },
      slug: { type: DataTypes.STRING(80), allowNull: false },
      color: { type: DataTypes.STRING(20), allowNull: false, defaultValue: '#6366f1' },
      sort_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      is_won: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      is_lost: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      is_default: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: 'lead_statuses',
      underscored: true,
      timestamps: true,
      indexes: [
        { unique: true, fields: ['organization_id', 'slug'] },
        { fields: ['organization_id', 'sort_order'] },
      ],
    }
  );

  LeadStatus.associate = (models) => {
    LeadStatus.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    LeadStatus.hasMany(models.Lead, { foreignKey: 'status_id', as: 'leads' });
  };

  return LeadStatus;
};
