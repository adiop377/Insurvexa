'use strict';

const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');

const PERMISSIONS = [
  // Dashboard & Reports
  ['dashboard.view', 'dashboard', 'View organization dashboard'],
  ['reports.view', 'reports', 'View reports and analytics'],
  ['reports.export', 'reports', 'Export reports (CSV/Excel/PDF)'],
  // Leads
  ['leads.view', 'leads', 'View leads within scope'],
  ['leads.create', 'leads', 'Create new leads'],
  ['leads.update', 'leads', 'Update leads'],
  ['leads.delete', 'leads', 'Delete leads'],
  ['leads.assign', 'leads', 'Assign and reassign leads'],
  ['leads.import', 'leads', 'Bulk import leads'],
  ['leads.export', 'leads', 'Export leads'],
  ['leads.convert', 'leads', 'Convert leads to customers'],
  // Customers
  ['customers.view', 'customers', 'View customers'],
  ['customers.create', 'customers', 'Create customers'],
  ['customers.update', 'customers', 'Update customers'],
  ['customers.delete', 'customers', 'Delete customers'],
  ['customers.export', 'customers', 'Export customers'],
  // Employees & Teams
  ['employees.view', 'employees', 'View employees and teams'],
  ['employees.manage', 'employees', 'Create, update, deactivate employees and teams'],
  // Calls & Follow-ups
  ['calls.view', 'calls', 'View call logs and reports'],
  ['calls.create', 'calls', 'Log calls'],
  ['followups.view', 'followups', 'View follow-ups'],
  ['followups.manage', 'followups', 'Create, complete, reschedule, cancel follow-ups'],
  // Sales & Products
  ['sales.view', 'sales', 'View sales and deals'],
  ['sales.manage', 'sales', 'Create and edit sales'],
  ['sales.export', 'sales', 'Export sales'],
  ['products.manage', 'products', 'Manage products and services catalog'],
  // Automation & Comms
  ['automation.manage', 'automation', 'Create, edit, enable/disable automation rules'],
  ['comms.send', 'comms', 'Send WhatsApp/Email communications'],
  ['integrations.manage', 'integrations', 'Configure SMTP, WhatsApp, and telephony integrations'],
  // Settings
  ['settings.manage', 'settings', 'Manage organization profile and settings'],
  // Platform (Super Admin)
  ['platform.manage', 'platform', 'Manage all organizations, plans, and platform settings'],
];

const ROLE_PERMISSION_MAP = {
  super_admin: PERMISSIONS.map(([k]) => k),
  org_admin: PERMISSIONS.map(([k]) => k).filter((k) => k !== 'platform.manage'),
  manager: [
    'dashboard.view', 'reports.view', 'reports.export',
    'leads.view', 'leads.create', 'leads.update', 'leads.assign', 'leads.import', 'leads.export', 'leads.convert',
    'customers.view', 'customers.create', 'customers.update', 'customers.export',
    'employees.view',
    'calls.view', 'calls.create',
    'followups.view', 'followups.manage',
    'sales.view', 'sales.manage', 'sales.export',
    'comms.send',
  ],
  employee: [
    'dashboard.view',
    'leads.view', 'leads.create', 'leads.update', 'leads.convert',
    'customers.view',
    'calls.view', 'calls.create',
    'followups.view', 'followups.manage',
    'sales.view',
    'comms.send',
  ],
};

const DEFAULT_STATUSES = [
  { name: 'New', slug: 'new', color: '#6366f1', sort_order: 1, is_default: true, is_won: false, is_lost: false },
  { name: 'Contacted', slug: 'contacted', color: '#0ea5e9', sort_order: 2, is_default: false, is_won: false, is_lost: false },
  { name: 'Interested', slug: 'interested', color: '#8b5cf6', sort_order: 3, is_default: false, is_won: false, is_lost: false },
  { name: 'Follow-up Required', slug: 'follow_up_required', color: '#f59e0b', sort_order: 4, is_default: false, is_won: false, is_lost: false },
  { name: 'Not Interested', slug: 'not_interested', color: '#64748b', sort_order: 5, is_default: false, is_won: false, is_lost: false },
  { name: 'Converted', slug: 'converted', color: '#10b981', sort_order: 6, is_default: false, is_won: true, is_lost: false },
  { name: 'Lost', slug: 'lost', color: '#ef4444', sort_order: 7, is_default: false, is_won: false, is_lost: true },
];

const DEFAULT_SOURCES = [
  { name: 'Website', slug: 'website' },
  { name: 'Facebook Ads', slug: 'facebook_ads' },
  { name: 'Google Ads', slug: 'google_ads' },
  { name: 'Referral', slug: 'referral' },
  { name: 'Cold Call', slug: 'cold_call' },
  { name: 'WhatsApp', slug: 'whatsapp' },
  { name: 'Walk-in', slug: 'walk_in' },
  { name: 'Partner', slug: 'partner' },
];

module.exports = {
  async up(queryInterface) {
    const now = new Date();

    // 1. Roles
    const roleDefs = [
      { id: uuidv4(), name: 'Super Admin', slug: 'super_admin', description: 'Platform administrator across all organizations', is_system: true, created_at: now, updated_at: now },
      { id: uuidv4(), name: 'Organization Admin', slug: 'org_admin', description: 'Full control within a single organization', is_system: true, created_at: now, updated_at: now },
      { id: uuidv4(), name: 'Manager', slug: 'manager', description: 'Team manager with lead assignment & reporting access', is_system: true, created_at: now, updated_at: now },
      { id: uuidv4(), name: 'Employee', slug: 'employee', description: 'Sales agent managing assigned leads, calls & follow-ups', is_system: true, created_at: now, updated_at: now },
    ];
    await queryInterface.bulkInsert('roles', roleDefs, { ignoreDuplicates: true });
    const [roleRows] = await queryInterface.sequelize.query('SELECT id, slug FROM roles;');
    const roleBySlug = Object.fromEntries(roleRows.map((r) => [r.slug, r.id]));

    // 3. Permissions
    const permDefs = PERMISSIONS.map(([key, module, description]) => ({
      id: uuidv4(), key, module, description, created_at: now, updated_at: now,
    }));
    await queryInterface.bulkInsert('permissions', permDefs, { ignoreDuplicates: true });
    const [permRows] = await queryInterface.sequelize.query('SELECT id, key FROM permissions;');
    const permByKey = Object.fromEntries(permRows.map((p) => [p.key, p.id]));

    // 4. Role Permissions
    const rpRows = [];
    for (const [roleSlug, keys] of Object.entries(ROLE_PERMISSION_MAP)) {
      const roleId = roleBySlug[roleSlug];
      if (!roleId) continue;
      for (const k of keys) {
        const permId = permByKey[k];
        if (permId) rpRows.push({ role_id: roleId, permission_id: permId });
      }
    }
    await queryInterface.bulkInsert('role_permissions', rpRows, { ignoreDuplicates: true });

    // 5. Super Admin User
    const superAdminEmail = process.env.SEED_SUPER_ADMIN_EMAIL || 'superadmin@aradhyacrm.com';
    const superAdminPass = process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMe@123!';
    const [existingSA] = await queryInterface.sequelize.query(
      'SELECT id FROM users WHERE email = :email LIMIT 1;',
      { replacements: { email: superAdminEmail } }
    );
    if (!existingSA.length) {
      await queryInterface.bulkInsert('users', [{
        id: uuidv4(),
        organization_id: null,
        role_id: roleBySlug.super_admin,
        employee_code: 'SA-001',
        full_name: 'Platform Super Admin',
        email: superAdminEmail,
        password_hash: await bcrypt.hash(superAdminPass, 10),
        designation: 'Super Administrator',
        status: 'active',
        preferences: JSON.stringify({ theme: 'light' }),
        created_at: now,
        updated_at: now,
      }]);
    }

    // 6. Demo Organization (Acme Insurance Agency) — so platform is immediately testable
    const demoSlug = 'acme-insurance';
    const [existingOrg] = await queryInterface.sequelize.query(
      'SELECT id FROM organizations WHERE slug = :slug LIMIT 1;',
      { replacements: { slug: demoSlug } }
    );
    if (!existingOrg.length) {
      const orgId = uuidv4();
      await queryInterface.bulkInsert('organizations', [{
        id: orgId,
        name: 'Acme Insurance & Financial Services',
        slug: demoSlug,
        industry: 'insurance',
        email: 'contact@acmeinsurance.com',
        phone: '+91 9876543210',
        city: 'Mumbai',
        state: 'Maharashtra',
        country: 'India',
        timezone: 'Asia/Kolkata',
        currency: 'INR',
        currency_symbol: '₹',
        status: 'active',
        settings: JSON.stringify({ stale_lead_days: 3, reminder_minutes_before: 15 }),
        created_at: now,
        updated_at: now,
      }]);

      // Statuses & Sources
      await queryInterface.bulkInsert('lead_statuses', DEFAULT_STATUSES.map((s) => ({
        id: uuidv4(), organization_id: orgId, ...s, is_active: true, created_at: now, updated_at: now,
      })));
      await queryInterface.bulkInsert('lead_sources', DEFAULT_SOURCES.map((s) => ({
        id: uuidv4(), organization_id: orgId, ...s, is_active: true, created_at: now, updated_at: now,
      })));

      // Default Templates
      await queryInterface.bulkInsert('email_templates', [
        {
          id: uuidv4(), organization_id: orgId, name: 'Welcome Lead', slug: 'welcome_lead',
          subject: 'Welcome to {{organization_name}}, {{name}}!',
          body_html: '<p>Hi {{name}},</p><p>Thank you for reaching out to {{organization_name}}. Our advisor {{employee_name}} will contact you shortly regarding {{product_name}}.</p><p>Regards,<br>{{organization_name}}</p>',
          body_text: 'Hi {{name}}, thank you for reaching out to {{organization_name}}. Our advisor {{employee_name}} will contact you shortly.',
          category: 'welcome', variables: JSON.stringify(['name', 'organization_name', 'employee_name', 'product_name']),
          is_active: true, created_at: now, updated_at: now,
        },
        {
          id: uuidv4(), organization_id: orgId, name: 'Follow-up Reminder', slug: 'follow_up_reminder',
          subject: 'Following up on your inquiry - {{organization_name}}',
          body_html: '<p>Hi {{name}},</p><p>This is a friendly follow-up regarding your interest in {{product_name}}. Please reply or call us at {{phone}} at your convenience.</p>',
          body_text: 'Hi {{name}}, this is a friendly follow-up regarding {{product_name}}.',
          category: 'follow_up', variables: JSON.stringify(['name', 'organization_name', 'product_name', 'phone']),
          is_active: true, created_at: now, updated_at: now,
        },
        {
          id: uuidv4(), organization_id: orgId, name: 'Sale Confirmation', slug: 'sale_confirmation',
          subject: 'Thank you for your purchase - {{sale_code}}',
          body_html: '<p>Hi {{name}},</p><p>Thank you for choosing {{organization_name}}. Your order <strong>{{sale_code}}</strong> for {{product_name}} (Amount: {{amount}}) has been recorded.</p>',
          body_text: 'Thank you for choosing {{organization_name}}. Order {{sale_code}} for {{product_name}} ({{amount}}) recorded.',
          category: 'sale_confirmation', variables: JSON.stringify(['name', 'organization_name', 'sale_code', 'product_name', 'amount']),
          is_active: true, created_at: now, updated_at: now,
        },
      ]);

      await queryInterface.bulkInsert('whatsapp_templates', [
        {
          id: uuidv4(), organization_id: orgId, name: 'Welcome Message', slug: 'welcome_message',
          category: 'welcome', body_text: 'Hello {{name}}, thank you for contacting {{organization_name}}! My name is {{employee_name}}. How can we assist you today?',
          language_code: 'en_US', is_approved: false, is_active: true, created_at: now, updated_at: now,
        },
        {
          id: uuidv4(), organization_id: orgId, name: 'Follow-up Reminder', slug: 'follow_up_reminder',
          category: 'follow_up', body_text: 'Hi {{name}}, just checking in regarding {{product_name}} from {{organization_name}}. Is now a good time to talk?',
          language_code: 'en_US', is_approved: false, is_active: true, created_at: now, updated_at: now,
        },
        {
          id: uuidv4(), organization_id: orgId, name: 'Appointment Reminder', slug: 'appointment_reminder',
          category: 'appointment', body_text: 'Reminder: Your consultation with {{organization_name}} is scheduled for {{date_time}}. Reply YES to confirm.',
          language_code: 'en_US', is_approved: false, is_active: true, created_at: now, updated_at: now,
        },
        {
          id: uuidv4(), organization_id: orgId, name: 'Thank You Message', slug: 'thank_you_message',
          category: 'thank_you', body_text: 'Thank you for speaking with us today, {{name}}! Feel free to message us anytime for questions.',
          language_code: 'en_US', is_approved: false, is_active: true, created_at: now, updated_at: now,
        },
        {
          id: uuidv4(), organization_id: orgId, name: 'Sales Confirmation', slug: 'sales_confirmation',
          category: 'sale_confirmation', body_text: 'Congratulations {{name}}! Your deal ({{sale_code}}) for {{product_name}} amounting to {{amount}} is confirmed. Welcome aboard!',
          language_code: 'en_US', is_approved: false, is_active: true, created_at: now, updated_at: now,
        },
      ]);

      // Demo Admin, Manager & Agents
      const demoPass = await bcrypt.hash(process.env.SEED_DEMO_ORG_ADMIN_PASSWORD || 'ChangeMe@123!', 10);
      const adminId = uuidv4();
      const mgrId = uuidv4();
      const emp1Id = uuidv4();
      const emp2Id = uuidv4();

      await queryInterface.bulkInsert('users', [
        {
          id: adminId, organization_id: orgId, role_id: roleBySlug.org_admin,
          employee_code: 'EMP-001', full_name: 'Arjun Mehta',
          email: process.env.SEED_DEMO_ORG_ADMIN_EMAIL || 'admin@acmeinsurance.com',
          password_hash: demoPass, phone: '+91 9820011101',
          department: 'Management', designation: 'Managing Director', joining_date: '2024-01-10',
          status: 'active', preferences: JSON.stringify({ theme: 'light' }), created_at: now, updated_at: now,
        },
        {
          id: mgrId, organization_id: orgId, role_id: roleBySlug.manager, manager_id: adminId,
          employee_code: 'EMP-002', full_name: 'Priya Sharma',
          email: 'manager@acmeinsurance.com', password_hash: demoPass, phone: '+91 9820011102',
          department: 'Sales', designation: 'Sales Manager', joining_date: '2024-03-15',
          status: 'active', preferences: JSON.stringify({ theme: 'light' }), created_at: now, updated_at: now,
        },
        {
          id: emp1Id, organization_id: orgId, role_id: roleBySlug.employee, manager_id: mgrId,
          employee_code: 'EMP-003', full_name: 'Rohan Verma',
          email: 'rohan@acmeinsurance.com', password_hash: demoPass, phone: '+91 9820011103',
          department: 'Sales', designation: 'Senior Sales Executive', joining_date: '2024-06-01',
          status: 'active', preferences: JSON.stringify({ theme: 'light' }), created_at: now, updated_at: now,
        },
        {
          id: emp2Id, organization_id: orgId, role_id: roleBySlug.employee, manager_id: mgrId,
          employee_code: 'EMP-004', full_name: 'Sneha Patel',
          email: 'sneha@acmeinsurance.com', password_hash: demoPass, phone: '+91 9820011104',
          department: 'Telecalling', designation: 'Sales Advisor', joining_date: '2024-08-12',
          status: 'active', preferences: JSON.stringify({ theme: 'light' }), created_at: now, updated_at: now,
        },
      ]);

      // Team
      const teamId = uuidv4();
      await queryInterface.bulkInsert('teams', [{
        id: teamId, organization_id: orgId, manager_id: mgrId, name: 'Mumbai Sales Team',
        description: 'Primary inbound & outbound insurance sales team', is_active: true, created_at: now, updated_at: now,
      }]);
      await queryInterface.bulkInsert('team_members', [
        { team_id: teamId, user_id: emp1Id, joined_at: now },
        { team_id: teamId, user_id: emp2Id, joined_at: now },
      ]);

      // Products
      await queryInterface.bulkInsert('products', [
        { id: uuidv4(), organization_id: orgId, code: 'PRD-001', name: 'Family Health Shield', category: 'Health Insurance', price: 24000, tax_rate: 18, is_active: true, created_at: now, updated_at: now },
        { id: uuidv4(), organization_id: orgId, code: 'PRD-002', name: 'Term Life Protect 1Cr', category: 'Life Insurance', price: 18500, tax_rate: 18, is_active: true, created_at: now, updated_at: now },
        { id: uuidv4(), organization_id: orgId, code: 'PRD-003', name: 'Comprehensive Motor Cover', category: 'Motor Insurance', price: 12000, tax_rate: 18, is_active: true, created_at: now, updated_at: now },
      ]);

      // Default Automation Rules
      await queryInterface.bulkInsert('automation_rules', [
        {
          id: uuidv4(), organization_id: orgId, name: 'Notify Assignee on Lead Assignment',
          description: 'Send an in-app notification whenever a lead is assigned to an employee.',
          trigger_event: 'lead_assigned', conditions: JSON.stringify({}),
          actions: JSON.stringify([{ type: 'notify_user', title: 'New Lead Assigned', message: 'You have been assigned lead {{name}} ({{phone}}).' }]),
          is_enabled: true, execution_count: 0, created_by: adminId, created_at: now, updated_at: now,
        },
        {
          id: uuidv4(), organization_id: orgId, name: 'Log Activity on Lead Conversion',
          description: 'Write an activity log entry and notify manager when a lead converts.',
          trigger_event: 'lead_converted', conditions: JSON.stringify({}),
          actions: JSON.stringify([
            { type: 'log_activity', description: 'Lead {{name}} converted into customer automatically.' },
            { type: 'notify_manager', title: 'Lead Converted', message: '{{name}} was converted to a customer.' },
          ]),
          is_enabled: true, execution_count: 0, created_by: adminId, created_at: now, updated_at: now,
        },
        {
          id: uuidv4(), organization_id: orgId, name: 'Notify Manager on Overdue Follow-up',
          description: 'Escalate overdue follow-ups to the assignee manager.',
          trigger_event: 'follow_up_overdue', conditions: JSON.stringify({}),
          actions: JSON.stringify([{ type: 'notify_manager', title: 'Overdue Follow-up Alert', message: 'Follow-up "{{title}}" is overdue.' }]),
          is_enabled: true, execution_count: 0, created_by: adminId, created_at: now, updated_at: now,
        },
      ]);
    }
  },

  async down(queryInterface) {
    await queryInterface.bulkDelete('organizations', { slug: 'acme-insurance' });
    await queryInterface.bulkDelete('users', { email: process.env.SEED_SUPER_ADMIN_EMAIL || 'superadmin@aradhyacrm.com' });
    await queryInterface.bulkDelete('role_permissions', null);
    await queryInterface.bulkDelete('permissions', null);
    await queryInterface.bulkDelete('roles', null);
  },
};
