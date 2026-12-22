module.exports = (sequelize, DataTypes) => {
  const Lead = sequelize.define(
    'Lead',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      lead_code: { type: DataTypes.STRING(40), allowNull: false },
      full_name: { type: DataTypes.STRING(150), allowNull: false },
      phone: { type: DataTypes.STRING(30), allowNull: false },
      alternate_phone: { type: DataTypes.STRING(30) },
      email: { type: DataTypes.STRING(150) },
      address: { type: DataTypes.TEXT },
      city: { type: DataTypes.STRING(80) },
      state: { type: DataTypes.STRING(80) },
      source_id: { type: DataTypes.UUID },
      product_id: { type: DataTypes.UUID },
      interested_in: { type: DataTypes.STRING(150) },
      status_id: { type: DataTypes.UUID, allowNull: false },
      assigned_to: { type: DataTypes.UUID },
      created_by: { type: DataTypes.UUID },
      customer_id: { type: DataTypes.UUID },
      priority: {
        type: DataTypes.ENUM('low', 'medium', 'high', 'urgent'),
        allowNull: false,
        defaultValue: 'medium',
      },
      estimated_value: { type: DataTypes.DECIMAL(14, 2), defaultValue: 0 },
      next_follow_up_at: { type: DataTypes.DATE },
      last_contacted_at: { type: DataTypes.DATE },
      converted_at: { type: DataTypes.DATE },
      notes: { type: DataTypes.TEXT },
      whatsapp_opt_in: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      custom_fields: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    },
    {
      tableName: 'leads',
      underscored: true,
      timestamps: true,
      paranoid: true,
      indexes: [
        { unique: true, fields: ['organization_id', 'lead_code'] },
        { fields: ['organization_id', 'status_id'] },
        { fields: ['organization_id', 'assigned_to'] },
        { fields: ['organization_id', 'phone'] },
        { fields: ['organization_id', 'email'] },
        { fields: ['organization_id', 'created_at'] },
        { fields: ['organization_id', 'next_follow_up_at'] },
      ],
    }
  );

  Lead.associate = (models) => {
    Lead.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    Lead.belongsTo(models.LeadStatus, { foreignKey: 'status_id', as: 'status' });
    Lead.belongsTo(models.LeadSource, { foreignKey: 'source_id', as: 'source' });
    Lead.belongsTo(models.Product, { foreignKey: 'product_id', as: 'product' });
    Lead.belongsTo(models.User, { foreignKey: 'assigned_to', as: 'assignee' });
    Lead.belongsTo(models.User, { foreignKey: 'created_by', as: 'creator' });
    Lead.belongsTo(models.Customer, { foreignKey: 'customer_id', as: 'customer' });
    Lead.hasMany(models.LeadAssignment, { foreignKey: 'lead_id', as: 'assignments' });
    Lead.hasMany(models.CallLog, { foreignKey: 'lead_id', as: 'callLogs' });
    Lead.hasMany(models.FollowUp, { foreignKey: 'lead_id', as: 'followUps' });
  };

  return Lead;
};
