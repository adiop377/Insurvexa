const { Op, fn, col, literal } = require('sequelize');
const { CallLog, Lead, Customer, User, FollowUp } = require('../models');
const { parsePagination } = require('../utils/pagination');
const { normalizePhone, buildTelLink } = require('../utils/phone');
const { codeFromPrefix } = require('../utils/helpers');
const { verifyHmacSha256 } = require('../utils/crypto');
const { getDayBoundsInTimezone, formatDateTime, formatDuration, parseDateRange } = require('../utils/dates');
const { resolveVisibleUserIds } = require('../middleware/tenantContext');
const { logActivity } = require('../services/auditService');
const env = require('../config/env');
const ApiResponse = require('../utils/ApiResponse');
const AppError = require('../utils/AppError');

async function index(req, res) {
  const { page, limit, offset } = parsePagination(req.query);
  const visibleUserIds = await resolveVisibleUserIds(req);
  const where = { organization_id: req.tenantId };

  if (visibleUserIds !== null) {
    where.user_id = { [Op.in]: visibleUserIds.length ? visibleUserIds : ['00000000-0000-0000-0000-000000000000'] };
  }
  if (req.query.call_type) where.call_type = req.query.call_type;
  if (req.query.call_status) where.call_status = req.query.call_status;
  if (req.query.user_id) where.user_id = req.query.user_id;
  if (req.query.search && req.query.search.trim()) {
    const t = `%${req.query.search.trim()}%`;
    where[Op.or] = [{ phone_number: { [Op.iLike]: t } }, { call_code: { [Op.iLike]: t } }, { notes: { [Op.iLike]: t } }];
  }
  const { start, end } = parseDateRange(req.query);
  if (start || end) {
    where.called_at = {};
    if (start) where.called_at[Op.gte] = start;
    if (end) where.called_at[Op.lte] = end;
  }

  const tz = (req.user.organization && req.user.organization.timezone) || 'Asia/Kolkata';
  const { start: todayStart, end: todayEnd } = getDayBoundsInTimezone(new Date(), tz);
  const statsBaseWhere = { organization_id: req.tenantId };
  if (visibleUserIds !== null) {
    statsBaseWhere.user_id = { [Op.in]: visibleUserIds.length ? visibleUserIds : ['00000000-0000-0000-0000-000000000000'] };
  }

  const [
    { rows: calls, count: total },
    totalCalls,
    connectedCalls,
    missedCalls,
    todayCalls,
    durationRow,
    empStats,
    leads,
    customers,
    employees,
  ] = await Promise.all([
    CallLog.findAndCountAll({
      where,
      include: [
        { model: User, as: 'user', attributes: ['id', 'full_name'] },
        { model: Lead, as: 'lead', attributes: ['id', 'full_name'] },
        { model: Customer, as: 'customer', attributes: ['id', 'full_name'] },
      ],
      order: [['called_at', 'DESC']],
      limit,
      offset,
    }),
    CallLog.count({ where: statsBaseWhere }),
    CallLog.count({ where: { ...statsBaseWhere, call_status: { [Op.in]: ['connected', 'completed'] } } }),
    CallLog.count({ where: { ...statsBaseWhere, call_type: 'missed' } }),
    CallLog.count({ where: { ...statsBaseWhere, called_at: { [Op.between]: [todayStart, todayEnd] } } }),
    CallLog.findOne({
      where: statsBaseWhere,
      attributes: [[fn('COALESCE', fn('SUM', col('duration_seconds')), 0), 'total_sec']],
      raw: true,
    }),
    CallLog.findAll({
      where: statsBaseWhere,
      include: [{ model: User, as: 'user', attributes: ['full_name'] }],
      attributes: [
        'user_id',
        [fn('COUNT', col('CallLog.id')), 'total'],
        [fn('SUM', literal(`CASE WHEN "call_status" IN ('connected','completed') THEN 1 ELSE 0 END`)), 'connected'],
        [fn('COALESCE', fn('SUM', col('duration_seconds')), 0), 'duration'],
      ],
      group: ['CallLog.user_id', 'user.id', 'user.full_name'],
      order: [[literal('total'), 'DESC']],
      limit: 10,
      raw: true,
      nest: true,
    }),
    Lead.findAll({ where: { organization_id: req.tenantId }, attributes: ['id', 'full_name', 'phone'], order: [['created_at', 'DESC']], limit: 100 }),
    Customer.findAll({ where: { organization_id: req.tenantId }, attributes: ['id', 'full_name', 'phone'], order: [['created_at', 'DESC']], limit: 100 }),
    User.findAll({ where: { organization_id: req.tenantId, status: 'active' }, attributes: ['id', 'full_name'], order: [['full_name', 'ASC']] }),
  ]);

  return res.render('calls/index', {
    title: 'Call Tracking',
    calls,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    stats: {
      totalCalls,
      connectedCalls,
      missedCalls,
      todayCalls,
      totalDuration: formatDuration((durationRow && durationRow.total_sec) || 0),
    },
    empStats,
    leads,
    customers,
    employees,
    filters: req.query,
    formatDateTime,
    formatDuration,
    buildTelLink,
  });
}

async function store(req, res) {
  const phone = normalizePhone(req.body.phone_number);
  const callLog = await CallLog.create({
    organization_id: req.tenantId,
    call_code: codeFromPrefix('CL', `${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`),
    lead_id: req.body.lead_id || null,
    customer_id: req.body.customer_id || null,
    user_id: req.user.id,
    phone_number: phone,
    call_type: req.body.call_type,
    call_status: req.body.call_status,
    called_at: req.body.called_at ? new Date(req.body.called_at) : new Date(),
    duration_seconds: Math.max(0, parseInt(req.body.duration_seconds, 10) || 0),
    notes: req.body.notes || null,
    next_follow_up_at: req.body.next_follow_up_at ? new Date(req.body.next_follow_up_at) : null,
    source: 'manual',
  });

  // Update lead last_contacted_at & optional follow-up
  if (callLog.lead_id) {
    const patch = { last_contacted_at: callLog.called_at };
    if (callLog.next_follow_up_at) patch.next_follow_up_at = callLog.next_follow_up_at;
    await Lead.update(patch, { where: { id: callLog.lead_id, organization_id: req.tenantId } });

    await logActivity({
      organizationId: req.tenantId,
      userId: req.user.id,
      entityType: 'lead',
      entityId: callLog.lead_id,
      action: 'call_logged',
      description: `${callLog.call_type} call logged (${callLog.call_status}, ${formatDuration(callLog.duration_seconds)}).`,
    });
  }

  if (callLog.next_follow_up_at) {
    await FollowUp.create({
      organization_id: req.tenantId,
      lead_id: callLog.lead_id,
      customer_id: callLog.customer_id,
      assigned_to: req.user.id,
      created_by: req.user.id,
      title: `Follow-up after call (${phone})`,
      notes: callLog.notes || 'Scheduled from call log.',
      scheduled_at: callLog.next_follow_up_at,
      timezone: (req.user.organization && req.user.organization.timezone) || 'Asia/Kolkata',
    });
  }

  if (req.originalUrl.startsWith('/api/')) {
    return ApiResponse.created(res, callLog, 'Call log saved.');
  }
  req.session.flash = { type: 'success', message: `Call logged (${callLog.call_code}).` };
  const redirectBack = req.body.redirect_to || (callLog.lead_id ? `/leads/${callLog.lead_id}` : '/calls');
  return res.redirect(redirectBack);
}

/**
 * Webhook endpoint for Android companion apps or Cloud Telephony providers.
 * Requires valid HMAC-SHA256 signature in X-Telephony-Signature header.
 */
async function telephonyWebhook(req, res) {
  const sig = req.headers['x-telephony-signature'];
  const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
  if (!env.telephony.webhookSecret || !verifyHmacSha256(rawBody, sig, env.telephony.webhookSecret)) {
    throw AppError.unauthorized('Invalid or missing telephony webhook signature.', 'INVALID_SIGNATURE');
  }

  const { organization_id, user_id, phone_number, call_type, call_status, duration_seconds, external_call_id, recording_url, source } = req.body;
  if (!organization_id || !user_id || !phone_number) {
    throw AppError.badRequest('organization_id, user_id, and phone_number are required.');
  }

  const callLog = await CallLog.create({
    organization_id,
    user_id,
    call_code: codeFromPrefix('CL', `${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`),
    phone_number: normalizePhone(phone_number),
    call_type: ['incoming', 'outgoing', 'missed'].includes(call_type) ? call_type : 'outgoing',
    call_status: ['connected', 'not_answered', 'busy', 'failed', 'completed'].includes(call_status) ? call_status : 'completed',
    duration_seconds: Math.max(0, parseInt(duration_seconds, 10) || 0),
    source: source === 'android_app' ? 'android_app' : 'cloud_telephony',
    external_call_id: external_call_id || null,
    recording_url: recording_url || null,
    metadata: req.body.metadata || {},
  });

  return ApiResponse.created(res, { id: callLog.id, call_code: callLog.call_code }, 'Call event synchronized.');
}

module.exports = { index, store, telephonyWebhook };
