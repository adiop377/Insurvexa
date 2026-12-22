const { Op } = require('sequelize');
const { FollowUp, Lead, Customer, User } = require('../models');
const { parsePagination } = require('../utils/pagination');
const { getDayBoundsInTimezone, formatDateTime } = require('../utils/dates');
const { resolveVisibleUserIds } = require('../middleware/tenantContext');
const { logActivity } = require('../services/auditService');
const ApiResponse = require('../utils/ApiResponse');
const AppError = require('../utils/AppError');

async function index(req, res) {
  const { page, limit, offset } = parsePagination(req.query);
  const visibleUserIds = await resolveVisibleUserIds(req);
  const tz = (req.user.organization && req.user.organization.timezone) || 'Asia/Kolkata';
  const { start: todayStart, end: todayEnd } = getDayBoundsInTimezone(new Date(), tz);
  const now = new Date();

  const baseWhere = { organization_id: req.tenantId };
  if (visibleUserIds !== null) {
    baseWhere.assigned_to = { [Op.in]: visibleUserIds.length ? visibleUserIds : ['00000000-0000-0000-0000-000000000000'] };
  }

  const filter = req.query.filter || 'all';
  const where = { ...baseWhere };
  if (filter === 'today') {
    where.status = { [Op.in]: ['pending', 'overdue'] };
    where.scheduled_at = { [Op.between]: [todayStart, todayEnd] };
  } else if (filter === 'upcoming') {
    where.status = 'pending';
    where.scheduled_at = { [Op.gt]: todayEnd };
  } else if (filter === 'overdue') {
    where[Op.or] = [{ status: 'overdue' }, { status: 'pending', scheduled_at: { [Op.lt]: now } }];
  } else if (filter === 'completed') {
    where.status = 'completed';
  } else if (filter === 'cancelled') {
    where.status = 'cancelled';
  }

  const [
    { rows: followUps, count: total },
    todayCount,
    upcomingCount,
    overdueCount,
    completedCount,
    leads,
    customers,
    employees,
  ] = await Promise.all([
    FollowUp.findAndCountAll({
      where,
      include: [
        { model: Lead, as: 'lead', attributes: ['id', 'full_name', 'phone'] },
        { model: Customer, as: 'customer', attributes: ['id', 'full_name', 'phone'] },
        { model: User, as: 'assignee', attributes: ['id', 'full_name'] },
      ],
      order: [['scheduled_at', 'ASC']],
      limit,
      offset,
    }),
    FollowUp.count({ where: { ...baseWhere, status: { [Op.in]: ['pending', 'overdue'] }, scheduled_at: { [Op.between]: [todayStart, todayEnd] } } }),
    FollowUp.count({ where: { ...baseWhere, status: 'pending', scheduled_at: { [Op.gt]: todayEnd } } }),
    FollowUp.count({ where: { ...baseWhere, [Op.or]: [{ status: 'overdue' }, { status: 'pending', scheduled_at: { [Op.lt]: now } }] } }),
    FollowUp.count({ where: { ...baseWhere, status: 'completed' } }),
    Lead.findAll({ where: { organization_id: req.tenantId }, attributes: ['id', 'full_name', 'phone'], order: [['created_at', 'DESC']], limit: 100 }),
    Customer.findAll({ where: { organization_id: req.tenantId }, attributes: ['id', 'full_name', 'phone'], order: [['created_at', 'DESC']], limit: 100 }),
    User.findAll({ where: { organization_id: req.tenantId, status: 'active' }, attributes: ['id', 'full_name'], order: [['full_name', 'ASC']] }),
  ]);

  return res.render('follow-ups/index', {
    title: 'Follow-ups & Reminders',
    followUps,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    filter,
    counts: { todayCount, upcomingCount, overdueCount, completedCount },
    leads,
    customers,
    employees,
    formatDateTime,
  });
}

async function store(req, res) {
  const tz = (req.user.organization && req.user.organization.timezone) || 'Asia/Kolkata';
  const fu = await FollowUp.create({
    organization_id: req.tenantId,
    lead_id: req.body.lead_id || null,
    customer_id: req.body.customer_id || null,
    assigned_to: req.body.assigned_to || req.user.id,
    created_by: req.user.id,
    title: req.body.title,
    notes: req.body.notes || null,
    scheduled_at: new Date(req.body.scheduled_at),
    timezone: tz,
    priority: req.body.priority || 'medium',
    status: 'pending',
  });

  if (fu.lead_id) {
    await Lead.update({ next_follow_up_at: fu.scheduled_at }, { where: { id: fu.lead_id, organization_id: req.tenantId } });
    await logActivity({
      organizationId: req.tenantId,
      userId: req.user.id,
      entityType: 'lead',
      entityId: fu.lead_id,
      action: 'follow_up_created',
      description: `Follow-up "${fu.title}" scheduled.`,
    });
  }

  if (req.originalUrl.startsWith('/api/')) return ApiResponse.created(res, fu, 'Follow-up created.');
  req.session.flash = { type: 'success', message: 'Follow-up scheduled.' };
  return res.redirect(req.body.redirect_to || (fu.lead_id ? `/leads/${fu.lead_id}` : '/follow-ups'));
}

async function complete(req, res) {
  const fu = await FollowUp.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!fu) throw AppError.notFound('Follow-up not found.');
  await fu.update({ status: 'completed', completed_at: new Date(), notes: req.body.notes || fu.notes });
  if (req.originalUrl.startsWith('/api/')) return ApiResponse.success(res, fu, 'Follow-up marked completed.');
  req.session.flash = { type: 'success', message: 'Follow-up completed.' };
  return res.redirect(req.get('Referer') || '/follow-ups');
}

async function reschedule(req, res) {
  const fu = await FollowUp.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!fu) throw AppError.notFound('Follow-up not found.');
  if (!req.body.scheduled_at) throw AppError.badRequest('New date/time is required.');
  await fu.update({
    scheduled_at: new Date(req.body.scheduled_at),
    status: 'pending',
    reminder_sent_at: null,
    overdue_notified_at: null,
    notes: req.body.notes || fu.notes,
  });
  req.session.flash = { type: 'success', message: 'Follow-up rescheduled.' };
  return res.redirect(req.get('Referer') || '/follow-ups');
}

async function cancel(req, res) {
  const fu = await FollowUp.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!fu) throw AppError.notFound('Follow-up not found.');
  await fu.update({ status: 'cancelled' });
  req.session.flash = { type: 'success', message: 'Follow-up cancelled.' };
  return res.redirect(req.get('Referer') || '/follow-ups');
}

module.exports = { index, store, complete, reschedule, cancel };
