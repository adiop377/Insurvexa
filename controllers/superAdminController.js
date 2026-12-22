const bcrypt = require('bcryptjs');
const {
  sequelize,
  Organization,
  User,
  Role,
  Lead,
  Sale,
  SystemSetting,
} = require('../models');
const { provisionDefaultOrgData } = require('../services/organizationService');
const { slugify } = require('../utils/helpers');
const { logActivity } = require('../services/auditService');
const env = require('../config/env');
const AppError = require('../utils/AppError');

async function dashboard(req, res) {
  const [
    totalOrgs,
    activeOrgs,
    totalUsers,
    totalLeads,
    totalSalesCount,
    organizations,
  ] = await Promise.all([
    Organization.count(),
    Organization.count({ where: { status: 'active' } }),
    User.count(),
    Lead.count(),
    Sale.count(),
    Organization.findAll({ order: [['created_at', 'DESC']] }),
  ]);

  const orgStats = [];
  for (const org of organizations) {
    const [uCount, lCount] = await Promise.all([
      User.count({ where: { organization_id: org.id } }),
      Lead.count({ where: { organization_id: org.id } }),
    ]);
    orgStats.push({ org, users: uCount, leads: lCount });
  }

  return res.render('super-admin/index', {
    title: 'Admin — Workspaces & Branches',
    stats: {
      totalOrgs,
      activeOrgs,
      totalUsers,
      totalLeads,
      totalSalesCount,
    },
    orgStats,
  });
}

async function createOrganization(req, res) {
  const {
    name, industry, email, phone, city, state, country, timezone, currency,
    admin_name, admin_email, admin_password,
  } = req.body;

  if (!name || !admin_name || !admin_email || !admin_password) {
    throw AppError.badRequest('Organization name, admin name, email, and password are required.');
  }

  const slugBase = slugify(name) || 'org';
  let slug = slugBase;
  let counter = 1;
  while (await Organization.findOne({ where: { slug }, paranoid: false })) {
    slug = `${slugBase}-${counter++}`;
  }

  const orgAdminRole = await Role.findOne({ where: { slug: 'org_admin' } });
  const currencyMap = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AED: 'د.إ' };
  const curr = currency || 'INR';

  const org = await sequelize.transaction(async (t) => {
    const createdOrg = await Organization.create(
      {
        name: name.trim(),
        slug,
        industry: industry || 'general',
        email: email || admin_email,
        phone: phone || null,
        city: city || null,
        state: state || null,
        country: country || 'India',
        timezone: timezone || 'Asia/Kolkata',
        currency: curr,
        currency_symbol: currencyMap[curr] || curr,
        status: 'active',
      },
      { transaction: t }
    );

    await provisionDefaultOrgData(createdOrg.id, t);

    await User.create(
      {
        organization_id: createdOrg.id,
        role_id: orgAdminRole.id,
        employee_code: 'EMP-001',
        full_name: admin_name.trim(),
        email: admin_email.trim().toLowerCase(),
        password_hash: await bcrypt.hash(admin_password, env.security.bcryptRounds),
        designation: 'Organization Admin',
        status: 'active',
      },
      { transaction: t }
    );

    return createdOrg;
  });

  await logActivity({
    userId: req.user.id,
    entityType: 'organization',
    entityId: org.id,
    action: 'created',
    description: `Workspace "${org.name}" created.`,
    ipAddress: req.ip,
  });

  req.session.flash = { type: 'success', message: `Workspace "${org.name}" created with default statuses, templates, and admin account.` };
  return res.redirect('/super-admin');
}

async function updateOrgStatus(req, res) {
  const { id } = req.params;
  const { status } = req.body;
  if (!['active', 'suspended', 'trial', 'inactive'].includes(status)) {
    throw AppError.badRequest('Invalid organization status.');
  }
  const org = await Organization.findByPk(id);
  if (!org) throw AppError.notFound('Organization not found.');
  await org.update({ status });
  req.session.flash = { type: 'success', message: `${org.name} status updated to ${status}.` };
  return res.redirect('/super-admin');
}

async function switchOrganizationContext(req, res) {
  const { id } = req.params;
  if (id === 'exit') {
    delete req.session.impersonateOrgId;
    return res.redirect('/super-admin');
  }
  const org = await Organization.findByPk(id);
  if (!org) throw AppError.notFound('Organization not found.');
  req.session.impersonateOrgId = org.id;
  req.session.flash = { type: 'success', message: `Viewing workspace for ${org.name}.` };
  return res.redirect('/dashboard');
}

async function saveSystemSettings(req, res) {
  const { app_name, support_email, allow_registration } = req.body;
  await SystemSetting.upsert({
    key: 'platform',
    value: {
      app_name: app_name || 'Aradhya CRM',
      support_email: support_email || '',
      allow_registration: allow_registration === 'on' || allow_registration === 'true',
    },
    description: 'Platform-wide configuration',
    updated_by: req.user.id,
  });
  req.session.flash = { type: 'success', message: 'System settings saved.' };
  return res.redirect('/super-admin');
}

module.exports = {
  dashboard,
  createOrganization,
  updateOrgStatus,
  switchOrganizationContext,
  saveSystemSettings,
};
