module.exports = (sequelize, DataTypes) => {
  const Document = sequelize.define(
    'Document',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      organization_id: { type: DataTypes.UUID, allowNull: false },
      entity_type: { type: DataTypes.ENUM('customer', 'policy', 'claim'), allowNull: false },
      entity_id: { type: DataTypes.UUID, allowNull: false },
      doc_type: {
        type: DataTypes.ENUM('pan', 'aadhaar', 'address_proof', 'photo', 'policy_doc', 'receipt', 'claim_doc', 'other'),
        allowNull: false,
      },
      title: { type: DataTypes.STRING(150), allowNull: false },
      original_name: { type: DataTypes.STRING(255), allowNull: false },
      stored_name: { type: DataTypes.STRING(255), allowNull: false },
      mime_type: { type: DataTypes.STRING(120), allowNull: false },
      size_bytes: { type: DataTypes.INTEGER, allowNull: false },
      verification_status: {
        type: SequelizeEnumOrDefault(DataTypes),
        allowNull: false,
        defaultValue: 'pending',
      },
      verification_remarks: { type: DataTypes.TEXT },
      verified_by: { type: DataTypes.UUID, allowNull: true },
      verified_at: { type: DataTypes.DATE },
      uploaded_by: { type: DataTypes.UUID, allowNull: true },
    },
    {
      tableName: 'documents',
      underscored: true,
      timestamps: true,
      paranoid: true,
    }
  );

  Document.associate = (models) => {
    Document.belongsTo(models.User, { foreignKey: 'uploaded_by', as: 'uploader' });
    Document.belongsTo(models.User, { foreignKey: 'verified_by', as: 'verifier' });
  };

  return Document;
};

function SequelizeEnumOrDefault(DataTypes) {
  return DataTypes.ENUM('pending', 'verified', 'rejected');
}
