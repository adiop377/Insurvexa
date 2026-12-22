const bcrypt = require('bcryptjs');
const { Op, fn, col } = require('sequelize');
const { User, Role, Team, TeamMember, Lead, CallLog, FollowUp, Sale, ActivityLog, InsurancePolicy, Commission } = require('../models');
const { logActivity } = require('../services/auditService');
const { triggerAutomation } = require('../services/automationService');
const { createNotification } = require('../services/notificationService');
const { sendCsv, sendExcel } = require('../services/exportService');
const { formatCurrency, formatDate } = require('../utils/dates');
const env = require('../config/env');
const AppError = require('../utils/AppError');

async function index(req, res) {
  const where = { organization_id: req.tenantId };
  if (req.query.status) where.status = req.query.status;
  if (req.query.role_id) where.role_id = req.query.role_id;
  if (req.query.search && req.query.search.trim()) {
    const t = `%${req.query.search.trim()}%`;
    where[Op.or] = [{ full_name: { [Op.iLike]: t } }, { email: { [Op.iLike]: t } }, { employee_code: { [Op.iLike]: t } }];
  }

  const [employees, roles, teams, managers] = await Promise.all([
    User.findAll({
      where,
      attributes: { exclude: ['password_hash'] },
      include: [
        { model: Role, as: 'role' },
        { model: User, as: 'manager', attributes: ['id', 'full_name'] },
        { model: Team, as: 'teams', attributes: ['id', 'name'], through: { attributes: [] } },
      ],
      order: [['created_at', 'DESC']],
    }),
    Role.findAll({
      where: req.isSuperAdmin
        ? {}
        : req.userRole === 'manager'
          ? { slug: 'employee' }
          : { slug: { [Op.ne]: 'super_admin' } },
      order: [['name', 'ASC']],
    }),
    Team.findAll({
      where: { organization_id: req.tenantId },
      include: [
        { model: User, as: 'manager', attributes: ['id', 'full_name'] },
        { model: User, as: 'members', attributes: ['id', 'full_name'], through: { attributes: [] } },
      ],
      order: [['name', 'ASC']],
    }),
    User.findAll({
      where: { organization_id: req.tenantId, status: 'active' },
      include: [{ model: Role, as: 'role', where: { slug: ['org_admin', 'manager'] }, attributes: [] }],
      attributes: ['id', 'full_name'],
    }),
  ]);

  return res.render('employees/index', {
    title: 'Employees & Teams',
    employees,
    roles,
    teams,
    managers,
    filters: req.query,
    formatDate,
  });
}

async function show(req, res) {
  const employee = await User.findOne({
    where: { id: req.params.id, organization_id: req.tenantId },
    attributes: { exclude: ['password_hash'] },
    include: [
      { model: Role, as: 'role' },
      { model: User, as: 'manager', attributes: ['id', 'full_name'] },
      { model: Team, as: 'teams', attributes: ['id', 'name'], through: { attributes: [] } },
    ],
  });
  if (!employee) throw AppError.notFound('Employee not found.');

  const [
    totalLeads,
    convertedLeads,
    totalCalls,
    connectedCalls,
    pendingFollowUps,
    revenueRow,
    activities,
    roles,
    managers,
    policiesSold,
    premiumRow,
    commRow,
    recruitedCount,
  ] = await Promise.all([
    Lead.count({ where: { organization_id: req.tenantId, assigned_to: employee.id } }),
    Lead.count({ where: { organization_id: req.tenantId, assigned_to: employee.id, converted_at: { [Op.ne]: null } } }),
    CallLog.count({ where: { organization_id: req.tenantId, user_id: employee.id } }),
    CallLog.count({ where: { organization_id: req.tenantId, user_id: employee.id, call_status: { [Op.in]: ['connected', 'completed'] } } }),
    FollowUp.count({ where: { organization_id: req.tenantId, assigned_to: employee.id, status: ['pending', 'overdue'] } }),
    Sale.findOne({
      where: { organization_id: req.tenantId, assigned_to: employee.id, payment_status: { [Op.in]: ['paid', 'partial'] } },
      attributes: [[fn('COALESCE', fn('SUM', col('final_amount')), 0), 'total']],
      raw: true,
    }),
    ActivityLog.findAll({ where: { organization_id: req.tenantId, user_id: employee.id }, order: [['created_at', 'DESC']], limit: 20 }),
    Role.findAll({ where: { slug: { [Op.ne]: 'super_admin' } } }),
    User.findAll({
      where: { organization_id: req.tenantId, id: { [Op.ne]: employee.id }, status: 'active' },
      attributes: ['id', 'full_name'],
    }),
    InsurancePolicy.count({ where: { organization_id: req.tenantId, assigned_to: employee.id } }),
    InsurancePolicy.findOne({
      where: { organization_id: req.tenantId, assigned_to: employee.id },
      attributes: [[fn('COALESCE', fn('SUM', col('premium_amount')), 0), 'total']],
      raw: true,
    }),
    Commission.findOne({
      where: { organization_id: req.tenantId, advisor_id: employee.id, status: { [Op.in]: ['approved', 'paid'] } },
      attributes: [[fn('COALESCE', fn('SUM', col('commission_amount')), 0), 'total']],
      raw: true,
    }),
    User.count({ where: { organization_id: req.tenantId, recruited_by: employee.id } }),
  ]);

  const org = req.user.organization;
  return res.render('employees/show', {
    title: `Employee: ${employee.full_name}`,
    employee,
    perf: {
      totalLeads,
      convertedLeads,
      lostLeads: Math.max(0, totalLeads - convertedLeads),
      conversionRate: totalLeads > 0 ? ((convertedLeads / totalLeads) * 100).toFixed(1) : '0.0',
      totalCalls,
      connectedCalls,
      pendingFollowUps,
      revenue: Number((revenueRow && revenueRow.total) || 0),
      policiesSold,
      totalPremium: Number((premiumRow && premiumRow.total) || 0),
      commissionEarned: Number((commRow && commRow.total) || 0),
      recruitedCount,
    },
    activities,
    roles,
    managers,
    formatDate,
    formatCurrency: (v) => formatCurrency(v, org ? org.currency : 'INR', org ? org.currency_symbol : '₹'),
  });
}

async function store(req, res) {
  const role = await Role.findByPk(req.body.role_id);
  if (!role) throw AppError.badRequest('Invalid role selected.');
  // Super Admin can create any role except privilege escalation checks; Managers can ONLY create Employee (Lead Management) accounts
  if (role.slug === 'super_admin' && !req.isSuperAdmin) {
    throw AppError.forbidden('Only Super Admin can create Super Admin accounts.');
  }
  if (req.userRole === 'manager' && role.slug !== 'employee') {
    throw AppError.forbidden('Managers can only create Employee (Lead Management) accounts.');
  }

  const count = await User.count({ where: { organization_id: req.tenantId }, paranoid: false });
  const employeeCode = `EMP-${String(count + 1).padStart(3, '0')}`;

  const emp = await User.create({
    organization_id: req.tenantId,
    role_id: role.id,
    manager_id: req.body.manager_id || null,
    employee_code: employeeCode,
    full_name: req.body.full_name,
    email: req.body.email.toLowerCase(),
    password_hash: await bcrypt.hash(req.body.password, env.security.bcryptRounds),
    phone: req.body.phone || null,
    address: req.body.address || null,
    department: req.body.department || null,
    designation: req.body.designation || null,
    joining_date: req.body.joining_date || new Date().toISOString().slice(0, 10),
    advisor_code: req.body.advisor_code || `ADV-${String(count + 1).padStart(3, '0')}`,
    advisor_status: req.body.advisor_status || 'active',
    recruited_by: req.body.recruited_by || null,
    monthly_sales_target: Number(req.body.monthly_sales_target || 0),
    monthly_premium_target: Number(req.body.monthly_premium_target || 0),
    monthly_calls_target: parseInt(req.body.monthly_calls_target, 10) || 0,
    status: req.body.status || 'active',
  });

  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: 'employee',
    entityId: emp.id,
    action: 'created',
    description: `Employee "${emp.full_name}" (${employeeCode}) added.`,
    ipAddress: req.ip,
  });

  await createNotification({
    organizationId: req.tenantId,
    userId: emp.id,
    type: 'welcome',
    title: 'Welcome to INSURVEXA',
    message: `Your account (${emp.email}) is ready.`,
    link: '/dashboard',
  });

  await triggerAutomation(req.tenantId, 'employee_created', {
    entity_type: 'employee',
    entity_id: emp.id,
    user_id: emp.id,
    name: emp.full_name,
    email: emp.email,
  });

  req.session.flash = { type: 'success', message: `Employee "${emp.full_name}" added successfully.` };
  return res.redirect('/employees');
}

async function update(req, res) {
  const emp = await User.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!emp) throw AppError.notFound('Employee not found.');
  const patch = { ...req.body };
  if (patch.role_id) {
    const role = await Role.findByPk(patch.role_id);
    if (!role || role.slug === 'super_admin') throw AppError.badRequest('Invalid role.');
  }
  await emp.update(patch);
  req.session.flash = { type: 'success', message: 'Employee updated.' };
  return res.redirect(`/employees/${emp.id}`);
}

async function toggleStatus(req, res) {
  const emp = await User.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!emp) throw AppError.notFound('Employee not found.');
  if (emp.id === req.user.id) throw AppError.badRequest('You cannot deactivate your own account.');
  const nextStatus = emp.status === 'active' ? 'inactive' : 'active';
  await emp.update({ status: nextStatus });
  req.session.flash = { type: 'success', message: `${emp.full_name} is now ${nextStatus}.` };
  return res.redirect('/employees');
}

async function resetPassword(req, res) {
  const emp = await User.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!emp) throw AppError.notFound('Employee not found.');
  const newPass = String(req.body.new_password || '');
  if (newPass.length < 8) throw AppError.badRequest('Password must be at least 8 characters.');
  await emp.update({ password_hash: await bcrypt.hash(newPass, env.security.bcryptRounds), failed_login_attempts: 0, locked_until: null });
  req.session.flash = { type: 'success', message: `Password reset for ${emp.full_name}.` };
  return res.redirect(`/employees/${emp.id}`);
}

async function storeTeam(req, res) {
  const team = await Team.create({
    organization_id: req.tenantId,
    name: req.body.name,
    description: req.body.description || null,
    manager_id: req.body.manager_id || null,
  });
  const memberIds = Array.isArray(req.body.member_ids)
    ? req.body.member_ids
    : (req.body.member_ids ? [req.body.member_ids] : []);
  if (memberIds.length) {
    await TeamMember.bulkCreate(memberIds.map((uid) => ({ team_id: team.id, user_id: uid })), { ignoreDuplicates: true });
  }
  req.session.flash = { type: 'success', message: `Team "${team.name}" created.` };
  return res.redirect('/employees#teams');
}

async function updateTeamMembers(req, res) {
  const team = await Team.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!team) throw AppError.notFound('Team not found.');
  const memberIds = Array.isArray(req.body.member_ids)
    ? req.body.member_ids
    : (req.body.member_ids ? [req.body.member_ids] : []);
  await TeamMember.destroy({ where: { team_id: team.id } });
  if (memberIds.length) {
    await TeamMember.bulkCreate(memberIds.map((uid) => ({ team_id: team.id, user_id: uid })), { ignoreDuplicates: true });
  }
  req.session.flash = { type: 'success', message: `Team "${team.name}" updated.` };
  return res.redirect('/employees#teams');
}

async function exportEmployees(req, res) {
  const users = await User.findAll({
    where: { organization_id: req.tenantId },
    include: [{ model: Role, as: 'role', attributes: ['name'] }],
    order: [['full_name', 'ASC']],
  });
  const cols = [
    { header: 'Employee ID', key: 'employee_code', width: 14 },
    { header: 'Name', key: 'full_name', width: 22 },
    { header: 'Email', key: 'email', width: 26 },
    { header: 'Phone', key: 'phone', width: 16 },
    { header: 'Department', key: 'department', width: 16 },
    { header: 'Designation', key: 'designation', width: 18 },
    { header: 'Role', value: (r) => (r.role ? r.role.name : ''), width: 18 },
    { header: 'Status', key: 'status', width: 12 },
  ];
  const fn = `employees-${new Date().toISOString().slice(0, 10)}`;
  if (req.query.format === 'xlsx') return sendExcel(res, fn, 'Employees', cols, users);
  return sendCsv(res, fn, cols, users);
}

module.exports = { index, show, store, update, toggleStatus, resetPassword, storeTeam, updateTeamMembers, exportEmployees };
