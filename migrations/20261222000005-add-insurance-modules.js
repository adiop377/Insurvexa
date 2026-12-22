'use strict';

const { v4: uuidv4 } = require('uuid');

const NEW_PERMISSIONS = [
  ['policies.view', 'policies', 'View insurance policies'],
  ['policies.manage', 'policies', 'Create, edit, delete insurance policies'],
  ['renewals.view', 'renewals', 'View policy renewals'],
  ['renewals.manage', 'renewals', 'Mark renewals completed and update renewal status'],
  ['premiums.view', 'premiums', 'View premium payment schedules & history'],
  ['premiums.manage', 'premiums', 'Record and manage premium payments'],
  ['commissions.view', 'commissions', 'View commissions'],
  ['commissions.manage', 'commissions', 'Record and edit commissions'],
  ['commissions.approve', 'commissions', 'Approve or reject commission payouts'],
  ['claims.view', 'claims', 'View insurance claims'],
  ['claims.manage', 'claims', 'Register, update, and settle insurance claims'],
  ['documents.view', 'documents', 'View and download authorized documents'],
  ['documents.upload', 'documents', 'Upload customer, policy, and claim documents'],
  ['documents.verify', 'documents', 'Verify or reject uploaded documents'],
  ['documents.delete', 'documents', 'Delete uploaded documents'],
  ['attendance.view', 'attendance', 'View attendance & daily work summaries'],
  ['attendance.manage', 'attendance', 'Check-in/out and manage team attendance'],
  ['audit.view', 'audit', 'View immutable activity & audit logs'],
];

const ROLE_NEW_PERMS = {
  super_admin: NEW_PERMISSIONS.map(([k]) => k),
  org_admin: NEW_PERMISSIONS.map(([k]) => k),
  manager: [
    'policies.view', 'policies.manage',
    'renewals.view', 'renewals.manage',
    'premiums.view', 'premiums.manage',
    'commissions.view', 'commissions.manage', 'commissions.approve',
    'claims.view', 'claims.manage',
    'documents.view', 'documents.upload', 'documents.verify',
    'attendance.view', 'attendance.manage',
    'audit.view',
  ],
  employee: [
    'policies.view',
    'renewals.view', 'renewals.manage',
    'premiums.view',
    'commissions.view',
    'claims.view', 'claims.manage',
    'documents.view', 'documents.upload',
    'attendance.view', 'attendance.manage',
  ],
};

module.exports = {
  async up(queryInterface, Sequelize) {
    // 1. Extend existing users table with advisor & target fields
    await queryInterface.addColumn('users', 'advisor_code', { type: Sequelize.STRING(40), allowNull: true });
    await queryInterface.addColumn('users', 'advisor_status', {
      type: Sequelize.ENUM('active', 'inactive', 'onboarding'),
      allowNull: false,
      defaultValue: 'active',
    });
    await queryInterface.addColumn('users', 'recruited_by', {
      type: Sequelize.UUID,
      allowNull: true,
      references: { model: 'users', key: 'id' },
      onDelete: 'SET NULL',
    });
    await queryInterface.addColumn('users', 'monthly_sales_target', { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });
    await queryInterface.addColumn('users', 'monthly_premium_target', { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });
    await queryInterface.addColumn('users', 'monthly_calls_target', { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 });

    // 2. Extend products table with configurable default_commission_rate
    await queryInterface.addColumn('products', 'default_commission_rate', {
      type: Sequelize.DECIMAL(6, 2),
      allowNull: false,
      defaultValue: 0,
    });

    // 3. Extend activity_logs with old_values & new_values for audit diffs
    await queryInterface.addColumn('activity_logs', 'old_values', { type: Sequelize.JSONB, allowNull: true });
    await queryInterface.addColumn('activity_logs', 'new_values', { type: Sequelize.JSONB, allowNull: true });

    // 4. Extend automation_rules trigger_event ENUM in PostgreSQL
    for (const val of ['policy_renewal_due', 'premium_overdue', 'commission_approved', 'claim_status_changed']) {
      await queryInterface.sequelize.query(
        `ALTER TYPE "enum_automation_rules_trigger_event" ADD VALUE IF NOT EXISTS '${val}';`
      );
    }

    // 5. insurance_policies
    await queryInterface.createTable('insurance_policies', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      policy_number: { type: Sequelize.STRING(80), allowNull: false },
      customer_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'customers', key: 'id' }, onDelete: 'RESTRICT',
      },
      product_id: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'products', key: 'id' }, onDelete: 'SET NULL',
      },
      assigned_to: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      insurance_company: { type: Sequelize.STRING(150), allowNull: false },
      policy_type: { type: Sequelize.STRING(80), allowNull: false },
      product_name: { type: Sequelize.STRING(150), allowNull: false },
      sum_assured: { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      premium_amount: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
      payment_frequency: {
        type: Sequelize.ENUM('monthly', 'quarterly', 'half_yearly', 'yearly', 'single'),
        allowNull: false, defaultValue: 'yearly',
      },
      start_date: { type: Sequelize.DATEONLY, allowNull: false },
      renewal_date: { type: Sequelize.DATEONLY, allowNull: true },
      maturity_date: { type: Sequelize.DATEONLY, allowNull: true },
      status: {
        type: Sequelize.ENUM('pending', 'active', 'expired', 'cancelled', 'lapsed'),
        allowNull: false, defaultValue: 'active',
      },
      nominee_name: { type: Sequelize.STRING(150) },
      notes: { type: Sequelize.TEXT },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      deleted_at: { type: Sequelize.DATE },
    });
    await queryInterface.sequelize.query(
      'CREATE UNIQUE INDEX policies_org_number_active_uniq ON insurance_policies (organization_id, policy_number) WHERE deleted_at IS NULL;'
    );
    await queryInterface.addIndex('insurance_policies', ['organization_id', 'customer_id']);
    await queryInterface.addIndex('insurance_policies', ['organization_id', 'assigned_to']);
    await queryInterface.addIndex('insurance_policies', ['organization_id', 'status']);
    await queryInterface.addIndex('insurance_policies', ['organization_id', 'renewal_date']);

    // 6. policy_renewals
    await queryInterface.createTable('policy_renewals', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      policy_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'insurance_policies', key: 'id' }, onDelete: 'CASCADE',
      },
      assigned_to: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      due_date: { type: Sequelize.DATEONLY, allowNull: false },
      renewal_amount: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
      status: {
        type: Sequelize.ENUM('pending', 'renewed', 'expired', 'missed'),
        allowNull: false, defaultValue: 'pending',
      },
      reminder_30_sent_at: { type: Sequelize.DATE },
      reminder_15_sent_at: { type: Sequelize.DATE },
      reminder_7_sent_at: { type: Sequelize.DATE },
      completed_at: { type: Sequelize.DATE },
      completed_by: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      notes: { type: Sequelize.TEXT },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('policy_renewals', ['policy_id', 'due_date'], { unique: true });
    await queryInterface.addIndex('policy_renewals', ['organization_id', 'status', 'due_date']);

    // 7. premium_payments
    await queryInterface.createTable('premium_payments', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      policy_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'insurance_policies', key: 'id' }, onDelete: 'CASCADE',
      },
      customer_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'customers', key: 'id' }, onDelete: 'RESTRICT',
      },
      payment_code: { type: Sequelize.STRING(40), allowNull: false },
      amount: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
      paid_amount: { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      due_date: { type: Sequelize.DATEONLY, allowNull: false },
      payment_date: { type: Sequelize.DATEONLY, allowNull: true },
      payment_mode: { type: Sequelize.STRING(50) },
      transaction_ref: { type: Sequelize.STRING(150) },
      status: {
        type: Sequelize.ENUM('pending', 'partially_paid', 'paid', 'overdue'),
        allowNull: false, defaultValue: 'pending',
      },
      remarks: { type: Sequelize.TEXT },
      recorded_by: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      verified_by: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      reminder_sent_at: { type: Sequelize.DATE },
      overdue_notified_at: { type: Sequelize.DATE },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('premium_payments', ['organization_id', 'payment_code'], { unique: true });
    await queryInterface.addIndex('premium_payments', ['organization_id', 'status', 'due_date']);
    await queryInterface.addIndex('premium_payments', ['organization_id', 'policy_id']);
    await queryInterface.addIndex('premium_payments', ['organization_id', 'customer_id']);

    // 8. commissions
    await queryInterface.createTable('commissions', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      commission_code: { type: Sequelize.STRING(40), allowNull: false },
      policy_id: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'insurance_policies', key: 'id' }, onDelete: 'SET NULL',
      },
      sale_id: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'sales', key: 'id' }, onDelete: 'SET NULL',
      },
      advisor_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'users', key: 'id' }, onDelete: 'RESTRICT',
      },
      base_amount: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
      commission_rate: { type: Sequelize.DECIMAL(6, 2), allowNull: false },
      commission_amount: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
      expected_date: { type: Sequelize.DATEONLY, allowNull: true },
      paid_date: { type: Sequelize.DATEONLY, allowNull: true },
      status: {
        type: Sequelize.ENUM('pending', 'approved', 'paid', 'rejected'),
        allowNull: false, defaultValue: 'pending',
      },
      approved_by: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      approved_at: { type: Sequelize.DATE },
      remarks: { type: Sequelize.TEXT },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('commissions', ['organization_id', 'commission_code'], { unique: true });
    await queryInterface.addIndex('commissions', ['organization_id', 'advisor_id', 'status']);
    await queryInterface.addIndex('commissions', ['organization_id', 'policy_id']);

    // 9. insurance_claims & claim_status_history
    await queryInterface.createTable('insurance_claims', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      claim_ref: { type: Sequelize.STRING(60), allowNull: false },
      customer_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'customers', key: 'id' }, onDelete: 'RESTRICT',
      },
      policy_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'insurance_policies', key: 'id' }, onDelete: 'RESTRICT',
      },
      assigned_to: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      claim_type: { type: Sequelize.STRING(80), allowNull: false },
      claim_amount: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
      approved_amount: { type: Sequelize.DECIMAL(14, 2), allowNull: true },
      submitted_date: { type: Sequelize.DATEONLY, allowNull: false },
      settled_date: { type: Sequelize.DATEONLY, allowNull: true },
      status: {
        type: Sequelize.ENUM('submitted', 'under_review', 'documents_required', 'approved', 'rejected', 'settled'),
        allowNull: false, defaultValue: 'submitted',
      },
      description: { type: Sequelize.TEXT },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      deleted_at: { type: Sequelize.DATE },
    });
    await queryInterface.addIndex('insurance_claims', ['organization_id', 'claim_ref'], { unique: true });
    await queryInterface.addIndex('insurance_claims', ['organization_id', 'status']);
    await queryInterface.addIndex('insurance_claims', ['organization_id', 'policy_id']);

    await queryInterface.createTable('claim_status_history', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      claim_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'insurance_claims', key: 'id' }, onDelete: 'CASCADE',
      },
      changed_by: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      from_status: { type: Sequelize.STRING(40) },
      to_status: { type: Sequelize.STRING(40), allowNull: false },
      remarks: { type: Sequelize.TEXT },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('claim_status_history', ['claim_id', 'created_at']);

    // 10. documents (private storage, never exposed via public static URL)
    await queryInterface.createTable('documents', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      entity_type: { type: Sequelize.ENUM('customer', 'policy', 'claim'), allowNull: false },
      entity_id: { type: Sequelize.UUID, allowNull: false },
      doc_type: {
        type: Sequelize.ENUM('pan', 'aadhaar', 'address_proof', 'photo', 'policy_doc', 'receipt', 'claim_doc', 'other'),
        allowNull: false,
      },
      title: { type: Sequelize.STRING(150), allowNull: false },
      original_name: { type: Sequelize.STRING(255), allowNull: false },
      stored_name: { type: Sequelize.STRING(255), allowNull: false },
      mime_type: { type: Sequelize.STRING(120), allowNull: false },
      size_bytes: { type: Sequelize.INTEGER, allowNull: false },
      verification_status: {
        type: Sequelize.ENUM('pending', 'verified', 'rejected'),
        allowNull: false, defaultValue: 'pending',
      },
      verification_remarks: { type: Sequelize.TEXT },
      verified_by: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      verified_at: { type: Sequelize.DATE },
      uploaded_by: {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
      },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      deleted_at: { type: Sequelize.DATE },
    });
    await queryInterface.addIndex('documents', ['organization_id', 'entity_type', 'entity_id']);
    await queryInterface.addIndex('documents', ['organization_id', 'verification_status']);

    // 11. attendance
    await queryInterface.createTable('attendance', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      organization_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE',
      },
      user_id: {
        type: Sequelize.UUID, allowNull: false,
        references: { model: 'users', key: 'id' }, onDelete: 'CASCADE',
      },
      attendance_date: { type: Sequelize.DATEONLY, allowNull: false },
      check_in_at: { type: Sequelize.DATE, allowNull: true },
      check_out_at: { type: Sequelize.DATE, allowNull: true },
      duration_minutes: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      status: {
        type: Sequelize.ENUM('present', 'absent', 'half_day', 'leave'),
        allowNull: false, defaultValue: 'present',
      },
      notes: { type: Sequelize.TEXT },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('attendance', ['organization_id', 'user_id', 'attendance_date'], { unique: true });
    await queryInterface.addIndex('attendance', ['organization_id', 'attendance_date']);

    // 12. Seed new RBAC permissions & role mappings
    const now = new Date();
    const permDefs = NEW_PERMISSIONS.map(([key, module, description]) => ({
      id: uuidv4(), key, module, description, created_at: now, updated_at: now,
    }));
    await queryInterface.bulkInsert('permissions', permDefs, { ignoreDuplicates: true });

    const [roles] = await queryInterface.sequelize.query('SELECT id, slug FROM roles;');
    const [perms] = await queryInterface.sequelize.query('SELECT id, key FROM permissions;');
    const roleBySlug = Object.fromEntries(roles.map((r) => [r.slug, r.id]));
    const permByKey = Object.fromEntries(perms.map((p) => [p.key, p.id]));

    const rpRows = [];
    for (const [slug, keys] of Object.entries(ROLE_NEW_PERMS)) {
      const rId = roleBySlug[slug];
      if (!rId) continue;
      for (const k of keys) {
        const pId = permByKey[k];
        if (pId) rpRows.push({ role_id: rId, permission_id: pId });
      }
    }
    if (rpRows.length) {
      await queryInterface.bulkInsert('role_permissions', rpRows, { ignoreDuplicates: true });
    }
  },

  async down(queryInterface) {
    for (const t of ['attendance', 'documents', 'claim_status_history', 'insurance_claims', 'commissions', 'premium_payments', 'policy_renewals', 'insurance_policies']) {
      await queryInterface.dropTable(t, { cascade: true });
    }
    await queryInterface.removeColumn('activity_logs', 'new_values').catch(() => {});
    await queryInterface.removeColumn('activity_logs', 'old_values').catch(() => {});
    await queryInterface.removeColumn('products', 'default_commission_rate').catch(() => {});
    for (const col of ['monthly_calls_target', 'monthly_premium_target', 'monthly_sales_target', 'recruited_by', 'advisor_status', 'advisor_code']) {
      await queryInterface.removeColumn('users', col).catch(() => {});
    }
    await queryInterface.bulkDelete('permissions', { key: NEW_PERMISSIONS.map(([k]) => k) });
  },
};
