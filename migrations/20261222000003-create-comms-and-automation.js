'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    // 1. integrations
    await queryInterface.createTable('integrations', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      provider: { type: Sequelize.ENUM('smtp', 'whatsapp_cloud', 'telephony', 'payment_gateway'), allowNull: false },
      is_enabled: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      config: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      secrets_encrypted: { type: Sequelize.TEXT },
      last_tested_at: { type: Sequelize.DATE },
      last_test_status: { type: Sequelize.STRING(40) },
      last_test_message: { type: Sequelize.TEXT },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('integrations', ['organization_id', 'provider'], { unique: true });

    // 2. email_templates & email_logs
    await queryInterface.createTable('email_templates', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      name: { type: Sequelize.STRING(120), allowNull: false },
      slug: { type: Sequelize.STRING(80), allowNull: false },
      subject: { type: Sequelize.STRING(200), allowNull: false },
      body_html: { type: Sequelize.TEXT, allowNull: false },
      body_text: { type: Sequelize.TEXT },
      category: {
        type: Sequelize.ENUM('welcome', 'follow_up', 'notification', 'sale_confirmation', 'custom'),
        allowNull: false, defaultValue: 'custom',
      },
      variables: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('email_templates', ['organization_id', 'slug'], { unique: true });

    await queryInterface.createTable('email_logs', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      template_id: {
        type: Sequelize.UUID,
        references: { model: 'email_templates', key: 'id' }, onDelete: 'SET NULL',
      },
      lead_id: {
        type: Sequelize.UUID,
        references: { model: 'leads', key: 'id' }, onDelete: 'SET NULL',
      },
      customer_id: {
        type: Sequelize.UUID,
        references: { model: 'customers', key: 'id' }, onDelete: 'SET NULL',
      },
      sent_by: {
        type: Sequelize.UUID,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      to_email: { type: Sequelize.STRING(150), allowNull: false },
      subject: { type: Sequelize.STRING(200), allowNull: false },
      body_preview: { type: Sequelize.TEXT },
      status: { type: Sequelize.ENUM('queued', 'sent', 'failed', 'skipped'), allowNull: false, defaultValue: 'queued' },
      provider_message_id: { type: Sequelize.STRING(200) },
      error_message: { type: Sequelize.TEXT },
      sent_at: { type: Sequelize.DATE },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('email_logs', ['organization_id', 'status']);
    await queryInterface.addIndex('email_logs', ['organization_id', 'created_at']);

    // 3. whatsapp_templates & whatsapp_messages
    await queryInterface.createTable('whatsapp_templates', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      name: { type: Sequelize.STRING(120), allowNull: false },
      slug: { type: Sequelize.STRING(80), allowNull: false },
      provider_template_name: { type: Sequelize.STRING(120) },
      language_code: { type: Sequelize.STRING(15), allowNull: false, defaultValue: 'en_US' },
      category: {
        type: Sequelize.ENUM('welcome', 'follow_up', 'appointment', 'thank_you', 'sale_confirmation', 'custom'),
        allowNull: false, defaultValue: 'custom',
      },
      body_text: { type: Sequelize.TEXT, allowNull: false },
      is_approved: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('whatsapp_templates', ['organization_id', 'slug'], { unique: true });

    await queryInterface.createTable('whatsapp_messages', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      template_id: {
        type: Sequelize.UUID,
        references: { model: 'whatsapp_templates', key: 'id' }, onDelete: 'SET NULL',
      },
      lead_id: {
        type: Sequelize.UUID,
        references: { model: 'leads', key: 'id' }, onDelete: 'SET NULL',
      },
      customer_id: {
        type: Sequelize.UUID,
        references: { model: 'customers', key: 'id' }, onDelete: 'SET NULL',
      },
      sent_by: {
        type: Sequelize.UUID,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      phone_number: { type: Sequelize.STRING(30), allowNull: false },
      direction: { type: Sequelize.ENUM('outbound', 'inbound'), allowNull: false, defaultValue: 'outbound' },
      channel: { type: Sequelize.ENUM('click_to_chat', 'cloud_api'), allowNull: false, defaultValue: 'click_to_chat' },
      message_body: { type: Sequelize.TEXT, allowNull: false },
      status: {
        type: Sequelize.ENUM('opened', 'queued', 'sent', 'delivered', 'read', 'failed', 'skipped'),
        allowNull: false, defaultValue: 'opened',
      },
      provider_message_id: { type: Sequelize.STRING(200) },
      error_message: { type: Sequelize.TEXT },
      sent_at: { type: Sequelize.DATE },
      delivered_at: { type: Sequelize.DATE },
      read_at: { type: Sequelize.DATE },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('whatsapp_messages', ['organization_id', 'phone_number']);
    await queryInterface.addIndex('whatsapp_messages', ['organization_id', 'customer_id']);
    await queryInterface.addIndex('whatsapp_messages', ['organization_id', 'lead_id']);
    await queryInterface.addIndex('whatsapp_messages', ['provider_message_id']);

    // 4. notifications
    await queryInterface.createTable('notifications', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      user_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'users', key: 'id' }, onDelete: 'CASCADE',
      },
      type: { type: Sequelize.STRING(60), allowNull: false },
      title: { type: Sequelize.STRING(150), allowNull: false },
      message: { type: Sequelize.TEXT, allowNull: false },
      link: { type: Sequelize.STRING(255) },
      entity_type: { type: Sequelize.STRING(50) },
      entity_id: { type: Sequelize.UUID },
      is_read: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      read_at: { type: Sequelize.DATE },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('notifications', ['user_id', 'is_read', 'created_at']);
    await queryInterface.addIndex('notifications', ['organization_id', 'created_at']);

    // 5. automation_rules & automation_executions & scheduled_job_locks
    await queryInterface.createTable('automation_rules', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      name: { type: Sequelize.STRING(150), allowNull: false },
      description: { type: Sequelize.TEXT },
      trigger_event: {
        type: Sequelize.ENUM(
          'lead_created', 'lead_assigned', 'lead_status_changed', 'follow_up_due',
          'follow_up_overdue', 'lead_converted', 'employee_created', 'sale_completed'
        ),
        allowNull: false,
      },
      conditions: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      actions: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
      is_enabled: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      execution_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      last_executed_at: { type: Sequelize.DATE },
      created_by: {
        type: Sequelize.UUID,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      deleted_at: { type: Sequelize.DATE },
    });
    await queryInterface.addIndex('automation_rules', ['organization_id', 'trigger_event', 'is_enabled']);

    await queryInterface.createTable('automation_executions', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      rule_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'automation_rules', key: 'id' }, onDelete: 'CASCADE',
      },
      trigger_event: { type: Sequelize.STRING(60), allowNull: false },
      entity_type: { type: Sequelize.STRING(60) },
      entity_id: { type: Sequelize.UUID },
      idempotency_key: { type: Sequelize.STRING(180), unique: true },
      status: { type: Sequelize.ENUM('pending', 'running', 'completed', 'failed', 'skipped'), allowNull: false, defaultValue: 'pending' },
      attempts: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      result: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      error_message: { type: Sequelize.TEXT },
      executed_at: { type: Sequelize.DATE },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('automation_executions', ['organization_id', 'status']);
    await queryInterface.addIndex('automation_executions', ['rule_id', 'created_at']);

    await queryInterface.createTable('scheduled_job_locks', {
      lock_key: { type: Sequelize.STRING(200), primaryKey: true },
      job_name: { type: Sequelize.STRING(100), allowNull: false },
      organization_id: {
        type: Sequelize.UUID,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      executed_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      metadata: { type: Sequelize.JSONB, defaultValue: {} },
    });
  },

  async down(queryInterface) {
    const tables = [
      'scheduled_job_locks', 'automation_executions', 'automation_rules', 'notifications',
      'whatsapp_messages', 'whatsapp_templates', 'email_logs', 'email_templates', 'integrations',
    ];
    for (const t of tables) {
      await queryInterface.dropTable(t, { cascade: true });
    }
  },
};
