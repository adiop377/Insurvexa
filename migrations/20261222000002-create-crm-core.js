'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    // 1. lead_statuses
    await queryInterface.createTable('lead_statuses', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      name: { type: Sequelize.STRING(80), allowNull: false },
      slug: { type: Sequelize.STRING(80), allowNull: false },
      color: { type: Sequelize.STRING(20), allowNull: false, defaultValue: '#6366f1' },
      sort_order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      is_won: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      is_lost: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      is_default: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('lead_statuses', ['organization_id', 'slug'], { unique: true });
    await queryInterface.addIndex('lead_statuses', ['organization_id', 'sort_order']);

    // 2. lead_sources
    await queryInterface.createTable('lead_sources', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      name: { type: Sequelize.STRING(80), allowNull: false },
      slug: { type: Sequelize.STRING(80), allowNull: false },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('lead_sources', ['organization_id', 'slug'], { unique: true });

    // 3. products
    await queryInterface.createTable('products', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      code: { type: Sequelize.STRING(40) },
      name: { type: Sequelize.STRING(150), allowNull: false },
      category: { type: Sequelize.STRING(80) },
      description: { type: Sequelize.TEXT },
      price: { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      tax_rate: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      deleted_at: { type: Sequelize.DATE },
    });
    await queryInterface.addIndex('products', ['organization_id', 'is_active']);
    await queryInterface.sequelize.query(
      'CREATE UNIQUE INDEX products_org_code_active_uniq ON products (organization_id, code) WHERE deleted_at IS NULL AND code IS NOT NULL;'
    );

    // 4. customers
    await queryInterface.createTable('customers', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      customer_code: { type: Sequelize.STRING(40), allowNull: false },
      full_name: { type: Sequelize.STRING(150), allowNull: false },
      phone: { type: Sequelize.STRING(30), allowNull: false },
      alternate_phone: { type: Sequelize.STRING(30) },
      email: { type: Sequelize.STRING(150) },
      address: { type: Sequelize.TEXT },
      city: { type: Sequelize.STRING(80) },
      state: { type: Sequelize.STRING(80) },
      assigned_to: {
        type: Sequelize.UUID,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      status: { type: Sequelize.ENUM('active', 'inactive', 'churned'), allowNull: false, defaultValue: 'active' },
      customer_since: { type: Sequelize.DATEONLY, defaultValue: Sequelize.fn('NOW') },
      whatsapp_opt_in: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      notes: { type: Sequelize.TEXT },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      deleted_at: { type: Sequelize.DATE },
    });
    await queryInterface.addIndex('customers', ['organization_id', 'customer_code'], { unique: true });
    await queryInterface.sequelize.query(
      'CREATE UNIQUE INDEX customers_org_phone_active_uniq ON customers (organization_id, phone) WHERE deleted_at IS NULL;'
    );
    await queryInterface.addIndex('customers', ['organization_id', 'assigned_to']);
    await queryInterface.addIndex('customers', ['organization_id', 'status']);

    // 5. leads
    await queryInterface.createTable('leads', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      lead_code: { type: Sequelize.STRING(40), allowNull: false },
      full_name: { type: Sequelize.STRING(150), allowNull: false },
      phone: { type: Sequelize.STRING(30), allowNull: false },
      alternate_phone: { type: Sequelize.STRING(30) },
      email: { type: Sequelize.STRING(150) },
      address: { type: Sequelize.TEXT },
      city: { type: Sequelize.STRING(80) },
      state: { type: Sequelize.STRING(80) },
      source_id: {
        type: Sequelize.UUID,
        references: { model: 'lead_sources', key: 'id' }, onDelete: 'SET NULL',
      },
      product_id: {
        type: Sequelize.UUID,
        references: { model: 'products', key: 'id' }, onDelete: 'SET NULL',
      },
      interested_in: { type: Sequelize.STRING(150) },
      status_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'lead_statuses', key: 'id' }, onDelete: 'RESTRICT',
      },
      assigned_to: {
        type: Sequelize.UUID,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      created_by: {
        type: Sequelize.UUID,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      customer_id: {
        type: Sequelize.UUID,
        references: { model: 'customers', key: 'id' }, onDelete: 'SET NULL',
      },
      priority: { type: Sequelize.ENUM('low', 'medium', 'high', 'urgent'), allowNull: false, defaultValue: 'medium' },
      estimated_value: { type: Sequelize.DECIMAL(14, 2), defaultValue: 0 },
      next_follow_up_at: { type: Sequelize.DATE },
      last_contacted_at: { type: Sequelize.DATE },
      converted_at: { type: Sequelize.DATE },
      notes: { type: Sequelize.TEXT },
      whatsapp_opt_in: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      custom_fields: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      deleted_at: { type: Sequelize.DATE },
    });
    await queryInterface.addIndex('leads', ['organization_id', 'lead_code'], { unique: true });
    await queryInterface.addIndex('leads', ['organization_id', 'status_id']);
    await queryInterface.addIndex('leads', ['organization_id', 'assigned_to']);
    await queryInterface.addIndex('leads', ['organization_id', 'phone']);
    await queryInterface.addIndex('leads', ['organization_id', 'email']);
    await queryInterface.addIndex('leads', ['organization_id', 'created_at']);
    await queryInterface.addIndex('leads', ['organization_id', 'next_follow_up_at']);

    // 6. lead_assignments
    await queryInterface.createTable('lead_assignments', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      lead_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'leads', key: 'id' }, onDelete: 'CASCADE',
      },
      assigned_from: {
        type: Sequelize.UUID,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      assigned_to: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'users', key: 'id' }, onDelete: 'CASCADE',
      },
      assigned_by: {
        type: Sequelize.UUID,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      reason: { type: Sequelize.STRING(255) },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('lead_assignments', ['organization_id', 'lead_id']);
    await queryInterface.addIndex('lead_assignments', ['organization_id', 'assigned_to']);

    // 7. call_logs
    await queryInterface.createTable('call_logs', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      call_code: { type: Sequelize.STRING(40), allowNull: false },
      lead_id: {
        type: Sequelize.UUID,
        references: { model: 'leads', key: 'id' }, onDelete: 'SET NULL',
      },
      customer_id: {
        type: Sequelize.UUID,
        references: { model: 'customers', key: 'id' }, onDelete: 'SET NULL',
      },
      user_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'users', key: 'id' }, onDelete: 'CASCADE',
      },
      phone_number: { type: Sequelize.STRING(30), allowNull: false },
      call_type: { type: Sequelize.ENUM('incoming', 'outgoing', 'missed'), allowNull: false },
      call_status: { type: Sequelize.ENUM('connected', 'not_answered', 'busy', 'failed', 'completed'), allowNull: false },
      called_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      duration_seconds: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      notes: { type: Sequelize.TEXT },
      next_follow_up_at: { type: Sequelize.DATE },
      source: { type: Sequelize.ENUM('manual', 'android_app', 'cloud_telephony'), allowNull: false, defaultValue: 'manual' },
      external_call_id: { type: Sequelize.STRING(150) },
      recording_url: { type: Sequelize.STRING(500) },
      metadata: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('call_logs', ['organization_id', 'call_code'], { unique: true });
    await queryInterface.addIndex('call_logs', ['organization_id', 'user_id', 'called_at']);
    await queryInterface.addIndex('call_logs', ['organization_id', 'lead_id']);
    await queryInterface.addIndex('call_logs', ['organization_id', 'customer_id']);
    await queryInterface.addIndex('call_logs', ['organization_id', 'call_status']);

    // 8. follow_ups
    await queryInterface.createTable('follow_ups', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      lead_id: {
        type: Sequelize.UUID,
        references: { model: 'leads', key: 'id' }, onDelete: 'CASCADE',
      },
      customer_id: {
        type: Sequelize.UUID,
        references: { model: 'customers', key: 'id' }, onDelete: 'CASCADE',
      },
      assigned_to: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'users', key: 'id' }, onDelete: 'CASCADE',
      },
      created_by: {
        type: Sequelize.UUID,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      title: { type: Sequelize.STRING(150), allowNull: false },
      notes: { type: Sequelize.TEXT },
      scheduled_at: { type: Sequelize.DATE, allowNull: false },
      timezone: { type: Sequelize.STRING(60), allowNull: false, defaultValue: 'Asia/Kolkata' },
      priority: { type: Sequelize.ENUM('low', 'medium', 'high', 'urgent'), allowNull: false, defaultValue: 'medium' },
      status: { type: Sequelize.ENUM('pending', 'completed', 'overdue', 'cancelled'), allowNull: false, defaultValue: 'pending' },
      completed_at: { type: Sequelize.DATE },
      reminder_sent_at: { type: Sequelize.DATE },
      overdue_notified_at: { type: Sequelize.DATE },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      deleted_at: { type: Sequelize.DATE },
    });
    await queryInterface.addIndex('follow_ups', ['organization_id', 'assigned_to', 'status']);
    await queryInterface.addIndex('follow_ups', ['organization_id', 'scheduled_at', 'status']);
    await queryInterface.addIndex('follow_ups', ['organization_id', 'lead_id']);
    await queryInterface.addIndex('follow_ups', ['organization_id', 'customer_id']);

    // 9. notes
    await queryInterface.createTable('notes', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      entity_type: { type: Sequelize.ENUM('lead', 'customer', 'sale', 'employee'), allowNull: false },
      entity_id: { type: Sequelize.UUID, allowNull: false },
      user_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'users', key: 'id' }, onDelete: 'CASCADE',
      },
      content: { type: Sequelize.TEXT, allowNull: false },
      is_pinned: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      deleted_at: { type: Sequelize.DATE },
    });
    await queryInterface.addIndex('notes', ['organization_id', 'entity_type', 'entity_id']);

    // 10. sales
    await queryInterface.createTable('sales', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      sale_code: { type: Sequelize.STRING(40), allowNull: false },
      customer_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'customers', key: 'id' }, onDelete: 'RESTRICT',
      },
      lead_id: {
        type: Sequelize.UUID,
        references: { model: 'leads', key: 'id' }, onDelete: 'SET NULL',
      },
      assigned_to: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'users', key: 'id' }, onDelete: 'RESTRICT',
      },
      product_id: {
        type: Sequelize.UUID,
        references: { model: 'products', key: 'id' }, onDelete: 'SET NULL',
      },
      product_name: { type: Sequelize.STRING(150) },
      deal_value: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
      discount: { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      final_amount: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
      payment_status: { type: Sequelize.ENUM('pending', 'partial', 'paid', 'failed', 'refunded'), allowNull: false, defaultValue: 'pending' },
      payment_date: { type: Sequelize.DATEONLY },
      transaction_ref: { type: Sequelize.STRING(150) },
      gateway: { type: Sequelize.STRING(50), defaultValue: 'manual' },
      notes: { type: Sequelize.TEXT },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      deleted_at: { type: Sequelize.DATE },
    });
    await queryInterface.addIndex('sales', ['organization_id', 'sale_code'], { unique: true });
    await queryInterface.addIndex('sales', ['organization_id', 'customer_id']);
    await queryInterface.addIndex('sales', ['organization_id', 'assigned_to']);
    await queryInterface.addIndex('sales', ['organization_id', 'payment_status']);
    await queryInterface.addIndex('sales', ['organization_id', 'created_at']);

    // 11. activity_logs
    await queryInterface.createTable('activity_logs', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      user_id: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      entity_type: { type: Sequelize.STRING(60), allowNull: false },
      entity_id: { type: Sequelize.UUID, allowNull: true },
      action: { type: Sequelize.STRING(80), allowNull: false },
      description: { type: Sequelize.TEXT, allowNull: false },
      metadata: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      ip_address: { type: Sequelize.STRING(64) },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('activity_logs', ['organization_id', 'created_at']);
    await queryInterface.addIndex('activity_logs', ['organization_id', 'entity_type', 'entity_id']);
    await queryInterface.addIndex('activity_logs', ['user_id', 'created_at']);
  },

  async down(queryInterface) {
    const tables = [
      'activity_logs', 'sales', 'notes', 'follow_ups', 'call_logs',
      'lead_assignments', 'leads', 'customers', 'products', 'lead_sources', 'lead_statuses',
    ];
    for (const t of tables) {
      await queryInterface.dropTable(t, { cascade: true });
    }
  },
};
