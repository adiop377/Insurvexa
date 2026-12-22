module.exports = (sequelize, DataTypes) => {
  const LeadSource = sequelize.define(
    'LeadSource',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      name: { type: DataTypes.STRING(80), allowNull: false },
      slug: { type: DataTypes.STRING(80), allowNull: false },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: 'lead_sources',
      underscored: true,
      timestamps: true,
      indexes: [{ unique: true, fields: ['organization_id', 'slug'] }],
    }
  );

  LeadSource.associate = (models) => {
    LeadSource.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    LeadSource.hasMany(models.Lead, { foreignKey: 'source_id', as: 'leads' });
  };

  return LeadSource;
};
