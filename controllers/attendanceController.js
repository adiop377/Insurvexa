const { Op, fn, col } = require('sequelize');
const { Attendance, User, CallLog, Lead, FollowUp, InsurancePolicy, Sale } = require('../models');
const { getDayBoundsInTimezone, formatDate, formatDateTime, formatCurrency } = require('../utils/dates');
const { resolveVisibleUserIds } = require('../middleware/tenantContext');
const AppError = require('../utils/AppError');

async function index(req, res) {
  const tz = (req.user.organization && req.user.organization.timezone) || 'Asia/Kolkata';
  const org = req.user.organization;
  const { dateStr: todayStr, start: todayStart, end: todayEnd } = getDayBoundsInTimezone(new Date(), tz);
  const visibleUserIds = await resolveVisibleUserIds(req);

  const selectedDate = req.query.date || todayStr;
  const filterUserId = req.query.user_id || null;

  const where = { organization_id: req.tenantId };
  if (visibleUserIds !== null) {
    where.user_id = { [Op.in]: visibleUserIds.length ? visibleUserIds : ['00000000-0000-0000-0000-000000000000'] };
  }
  if (filterUserId) {
    if (visibleUserIds !== null && !visibleUserIds.includes(filterUserId)) {
      throw AppError.forbidden('You do not have access to this employee attendance.');
    }
    where.user_id = filterUserId;
  }

  // My attendance today
  const myToday = await Attendance.findOne({
    where: { organization_id: req.tenantId, user_id: req.user.id, attendance_date: todayStr },
  });

  // Daily Work Summary for current user (or selected user within scope)
  const summaryUserId = filterUserId || req.user.id;
  const [
    records,
    employees,
    dailyCalls,
    connectedCalls,
    newLeads,
    fuCompleted,
    fuPending,
    policiesSold,
    salesRow,
  ] = await Promise.all([
    Attendance.findAll({
      where: { ...where, attendance_date: { [Op.lte]: selectedDate } },
      include: [{ model: User, as: 'user', attributes: ['id', 'full_name', 'department'] }],
      order: [['attendance_date', 'DESC'], ['check_in_at', 'DESC']],
      limit: 100,
    }),
    User.findAll({
      where: {
        organization_id: req.tenantId,
        status: 'active',
        ...(visibleUserIds !== null ? { id: { [Op.in]: visibleUserIds } } : {}),
      },
      attributes: ['id', 'full_name'],
      order: [['full_name', 'ASC']],
    }),
    CallLog.count({ where: { organization_id: req.tenantId, user_id: summaryUserId, called_at: { [Op.between]: [todayStart, todayEnd] } } }),
    CallLog.count({ where: { organization_id: req.tenantId, user_id: summaryUserId, call_status: { [Op.in]: ['connected', 'completed'] }, called_at: { [Op.between]: [todayStart, todayEnd] } } }),
    Lead.count({ where: { organization_id: req.tenantId, assigned_to: summaryUserId, created_at: { [Op.between]: [todayStart, todayEnd] } } }),
    FollowUp.count({ where: { organization_id: req.tenantId, assigned_to: summaryUserId, status: 'completed', completed_at: { [Op.between]: [todayStart, todayEnd] } } }),
    FollowUp.count({ where: { organization_id: req.tenantId, assigned_to: summaryUserId, status: { [Op.in]: ['pending', 'overdue'] } } }),
    InsurancePolicy.count({ where: { organization_id: req.tenantId, assigned_to: summaryUserId, created_at: { [Op.between]: [todayStart, todayEnd] } } }),
    Sale.findOne({
      where: { organization_id: req.tenantId, assigned_to: summaryUserId, payment_status: { [Op.in]: ['paid', 'partial'] }, created_at: { [Op.between]: [todayStart, todayEnd] } },
      attributes: [[fn('COALESCE', fn('SUM', col('final_amount')), 0), 'total']],
      raw: true,
    }),
  ]);

  return res.render('attendance/index', {
    title: 'Attendance & Daily Activity',
    myToday,
    records,
    employees,
    todayStr,
    selectedDate,
    filterUserId,
    summary: {
      dailyCalls,
      connectedCalls,
      newLeads,
      fuCompleted,
      fuPending,
      policiesSold,
      salesAmount: Number((salesRow && salesRow.total) || 0),
    },
    formatDate,
    formatDateTime,
    formatCurrency: (v) => formatCurrency(v, org ? org.currency : 'INR', org ? org.currency_symbol : '₹'),
  });
}

async function checkIn(req, res) {
  const tz = (req.user.organization && req.user.organization.timezone) || 'Asia/Kolkata';
  const { dateStr: todayStr } = getDayBoundsInTimezone(new Date(), tz);

  const [rec, created] = await Attendance.findOrCreate({
    where: { organization_id: req.tenantId, user_id: req.user.id, attendance_date: todayStr },
    defaults: {
      organization_id: req.tenantId,
      user_id: req.user.id,
      attendance_date: todayStr,
      check_in_at: new Date(),
      status: 'present',
      notes: req.body.notes || null,
    },
  });
  if (!created && !rec.check_in_at) {
    await rec.update({ check_in_at: new Date(), status: 'present' });
  }
  req.session.flash = { type: 'success', message: created ? 'Checked in successfully!' : 'Already checked in today.' };
  return res.redirect('/attendance');
}

async function checkOut(req, res) {
  const tz = (req.user.organization && req.user.organization.timezone) || 'Asia/Kolkata';
  const { dateStr: todayStr } = getDayBoundsInTimezone(new Date(), tz);
  const rec = await Attendance.findOne({
    where: { organization_id: req.tenantId, user_id: req.user.id, attendance_date: todayStr },
  });
  if (!rec || !rec.check_in_at) throw AppError.badRequest('Please check in first.');
  const now = new Date();
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(rec.check_in_at).getTime()) / 60000));
  const status = minutes < 240 ? 'half_day' : 'present';
  await rec.update({ check_out_at: now, duration_minutes: minutes, status, notes: req.body.notes || rec.notes });
  req.session.flash = { type: 'success', message: `Checked out! Worked ${Math.floor(minutes / 60)}h ${minutes % 60}m.` };
  return res.redirect('/attendance');
}

async function markManual(req, res) {
  if (!['org_admin', 'manager', 'super_admin'].includes(req.userRole)) {
    throw AppError.forbidden('Only admins or managers can manually mark attendance.');
  }
  const { user_id, attendance_date, status, notes } = req.body;
  if (!['present', 'absent', 'half_day', 'leave'].includes(status)) throw AppError.badRequest('Invalid status.');
  const [rec, created] = await Attendance.findOrCreate({
    where: { organization_id: req.tenantId, user_id, attendance_date },
    defaults: { organization_id: req.tenantId, user_id, attendance_date, status, notes: notes || null },
  });
  if (!created) await rec.update({ status, notes: notes || rec.notes });
  req.session.flash = { type: 'success', message: 'Attendance record saved.' };
  return res.redirect('/attendance');
}

module.exports = { index, checkIn, checkOut, markManual };
