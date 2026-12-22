'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    // Enable pgcrypto for gen_random_uuid() fallback if needed
    await queryInterface.sequelize.query('CREATE EXTENSION IF NOT EXISTS "pgcrypto";').catch(() => {});

    // 1. sessions (connect-pg-simple)
    await queryInterface.createTable('sessions', {
      sid: { type: Sequelize.STRING, primaryKey: true, allowNull: false },
      sess: { type: Sequelize.JSON, allowNull: false },
      expire: { type: Sequelize.DATE(6), allowNull: false },
    });
    await queryInterface.addIndex('sessions', ['expire'], { name: 'IDX_session_expire' });

    // 2. subscription_plans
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

    // 3. organizations
    await queryInterface.createTable('organizations', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      name: { type: Sequelize.STRING(150), allowNull: false },
      slug: { type: Sequelize.STRING(100), allowNull: false, unique: true },
      industry: { type: Sequelize.STRING(80), defaultValue: 'general' },
      email: { type: Sequelize.STRING(150) },
      phone: { type: Sequelize.STRING(30) },
      website: { type: Sequelize.STRING(255) },
      address: { type: Sequelize.TEXT },
      city: { type: Sequelize.STRING(80) },
      state: { type: Sequelize.STRING(80) },
      country: { type: Sequelize.STRING(80), defaultValue: 'India' },
      logo_url: { type: Sequelize.STRING(255) },
      timezone: { type: Sequelize.STRING(60), allowNull: false, defaultValue: 'Asia/Kolkata' },
      currency: { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'INR' },
      currency_symbol: { type: Sequelize.STRING(5), allowNull: false, defaultValue: '₹' },
      status: { type: Sequelize.ENUM('active', 'suspended', 'trial', 'inactive'), allowNull: false, defaultValue: 'active' },
      settings: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      deleted_at: { type: Sequelize.DATE },
    });

    // 4. subscriptions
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
    await queryInterface.addIndex('subscriptions', ['organization_id', 'status']);
    await queryInterface.addIndex('subscriptions', ['expires_at']);

    // 5. payment_records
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
    await queryInterface.addIndex('payment_records', ['organization_id', 'status']);

    // 6. roles & permissions
    await queryInterface.createTable('roles', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      name: { type: Sequelize.STRING(80), allowNull: false },
      slug: { type: Sequelize.STRING(60), allowNull: false, unique: true },
      description: { type: Sequelize.TEXT },
      is_system: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });

    await queryInterface.createTable('permissions', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      key: { type: Sequelize.STRING(100), allowNull: false, unique: true },
      module: { type: Sequelize.STRING(60), allowNull: false },
      description: { type: Sequelize.STRING(255) },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });

    await queryInterface.createTable('role_permissions', {
      role_id: {
        type: Sequelize.UUID, allowNull: false, primaryKey: true,
        references: { model: 'roles', key: 'id' }, onDelete: 'CASCADE',
      },
      permission_id: {
        type: Sequelize.UUID, allowNull: false, primaryKey: true,
        references: { model: 'permissions', key: 'id' }, onDelete: 'CASCADE',
      },
    });

    // 7. users
    await queryInterface.createTable('users', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      role_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'roles', key: 'id' }, onDelete: 'RESTRICT',
      },
      manager_id: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      employee_code: { type: Sequelize.STRING(40) },
      full_name: { type: Sequelize.STRING(150), allowNull: false },
      email: { type: Sequelize.STRING(150), allowNull: false },
      password_hash: { type: Sequelize.STRING(255), allowNull: false },
      phone: { type: Sequelize.STRING(30) },
      avatar_url: { type: Sequelize.STRING(255) },
      address: { type: Sequelize.TEXT },
      department: { type: Sequelize.STRING(80) },
      designation: { type: Sequelize.STRING(80) },
      joining_date: { type: Sequelize.DATEONLY },
      status: { type: Sequelize.ENUM('active', 'inactive', 'suspended'), allowNull: false, defaultValue: 'active' },
      failed_login_attempts: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      locked_until: { type: Sequelize.DATE },
      last_login_at: { type: Sequelize.DATE },
      preferences: { type: Sequelize.JSONB, allowNull: false, defaultValue: { theme: 'light' } },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      deleted_at: { type: Sequelize.DATE },
    });
    await queryInterface.sequelize.query(
      'CREATE UNIQUE INDEX users_email_active_uniq ON users (email) WHERE deleted_at IS NULL;'
    );
    await queryInterface.addIndex('users', ['organization_id', 'status']);
    await queryInterface.addIndex('users', ['organization_id', 'manager_id']);
    await queryInterface.addIndex('users', ['organization_id', 'role_id']);

    // 8. teams & team_members
    await queryInterface.createTable('teams', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      manager_id: {
        type: Sequelize.UUID,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      name: { type: Sequelize.STRING(120), allowNull: false },
      description: { type: Sequelize.TEXT },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      deleted_at: { type: Sequelize.DATE },
    });
    await queryInterface.sequelize.query(
      'CREATE UNIQUE INDEX teams_org_name_active_uniq ON teams (organization_id, name) WHERE deleted_at IS NULL;'
    );

    await queryInterface.createTable('team_members', {
      team_id: {
        type: Sequelize.UUID, allowNull: false, primaryKey: true,
        references: { model: 'teams', key: 'id' }, onDelete: 'CASCADE',
      },
      user_id: {
        type: Sequelize.UUID, allowNull: false, primaryKey: true,
        references: { model: 'users', key: 'id' }, onDelete: 'CASCADE',
      },
      joined_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });

    // 9. login_history & password_reset_tokens & system_settings
    await queryInterface.createTable('login_history', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      user_id: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      organization_id: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      email: { type: Sequelize.STRING(150), allowNull: false },
      status: { type: Sequelize.ENUM('success', 'failed', 'locked'), allowNull: false },
      reason: { type: Sequelize.STRING(150) },
      ip_address: { type: Sequelize.STRING(64) },
      user_agent: { type: Sequelize.TEXT },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('login_history', ['user_id', 'created_at']);
    await queryInterface.addIndex('login_history', ['organization_id', 'created_at']);

    await queryInterface.createTable('password_reset_tokens', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      user_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'users', key: 'id' }, onDelete: 'CASCADE',
      },
      token_hash: { type: Sequelize.STRING(128), allowNull: false, unique: true },
      expires_at: { type: Sequelize.DATE, allowNull: false },
      used_at: { type: Sequelize.DATE },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });

    await queryInterface.createTable('system_settings', {
      key: { type: Sequelize.STRING(100), primaryKey: true },
      value: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      description: { type: Sequelize.STRING(255) },
      updated_by: {
        type: Sequelize.UUID,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
  },

  async down(queryInterface) {
    const tables = [
      'system_settings', 'password_reset_tokens', 'login_history', 'team_members',
      'teams', 'users', 'role_permissions', 'permissions', 'roles', 'payment_records',
      'subscriptions', 'organizations', 'subscription_plans', 'sessions',
    ];
    for (const t of tables) {
      await queryInterface.dropTable(t, { cascade: true });
    }
  },
};
