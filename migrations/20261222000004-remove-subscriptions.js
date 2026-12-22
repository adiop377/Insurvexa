'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.dropTable('payment_records', { cascade: true }).catch(() => {});
    await queryInterface.dropTable('subscriptions', { cascade: true }).catch(() => {});
    await queryInterface.dropTable('subscription_plans', { cascade: true }).catch(() => {});
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.createTable('subscription_plans', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      name: { type: Sequelize.STRING(100), allowNull: false },
      slug: { type: Sequelize.STRING(60), allowNull: false, unique: true },
      description: { type: Sequelize.TEXT },
      price_monthly: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      price_yearly: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      currency: { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'INR' },
      max_users: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 5 },
      max_leads: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 500 },
      max_storage_mb: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 250 },
      features: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      sort_order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.createTable('subscriptions', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      plan_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'subscription_plans', key: 'id' }, onDelete: 'RESTRICT',
      },
      billing_cycle: { type: Sequelize.ENUM('monthly', 'yearly'), allowNull: false, defaultValue: 'monthly' },
      status: { type: Sequelize.ENUM('trial', 'active', 'past_due', 'expired', 'cancelled'), allowNull: false, defaultValue: 'active' },
      started_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      expires_at: { type: Sequelize.DATE },
      cancelled_at: { type: Sequelize.DATE },
      notes: { type: Sequelize.TEXT },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.createTable('payment_records', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      subscription_id: {
        type: Sequelize.UUID,
        references: { model: 'subscriptions', key: 'id' }, onDelete: 'SET NULL',
      },
      amount: { type: Sequelize.DECIMAL(12, 2), allowNull: false },
      currency: { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'INR' },
      gateway: { type: Sequelize.STRING(50), defaultValue: 'manual' },
      gateway_reference: { type: Sequelize.STRING(150) },
      invoice_number: { type: Sequelize.STRING(80) },
      status: { type: Sequelize.ENUM('pending', 'paid', 'failed', 'refunded'), allowNull: false, defaultValue: 'pending' },
      paid_at: { type: Sequelize.DATE },
      metadata: { type: Sequelize.JSONB, defaultValue: {} },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
  },
};
