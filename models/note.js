module.exports = (sequelize, DataTypes) => {
  const Note = sequelize.define(
    'Note',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      entity_type: {
        type: DataTypes.ENUM('lead', 'customer', 'sale', 'employee'),
        allowNull: false,
      },
      entity_id: { type: DataTypes.UUID, allowNull: false },
      user_id: { type: DataTypes.UUID, allowNull: false },
      content: { type: DataTypes.TEXT, allowNull: false },
      is_pinned: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    },
    {
      tableName: 'notes',
      underscored: true,
      timestamps: true,
      paranoid: true,
      indexes: [{ fields: ['organization_id', 'entity_type', 'entity_id'] }],
    }
  );

  Note.associate = (models) => {
    Note.belongsTo(models.Organization, { foreignKey: 'organization_id', as: 'organization' });
    Note.belongsTo(models.User, { foreignKey: 'user_id', as: 'author' });
  };

  return Note;
};
