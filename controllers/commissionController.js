const { Op, fn, col } = require('sequelize');
const { Commission, InsurancePolicy, Sale, User } = require('../models');
const { formatCurrency, formatDate } = require('../utils/dates');
const { codeFromPrefix } = require('../utils/helpers');
const { resolveVisibleUserIds } = require('../middleware/tenantContext');
const { logActivity } = require('../services/auditService');
const { triggerAutomation } = require('../services/automationService');
const { createNotification } = require('../services/notificationService');
const { sendCsv, sendExcel } = require('../services/exportService');
const AppError = require('../utils/AppError');

async function index(req, res) {
  const visibleUserIds = await resolveVisibleUserIds(req);
  const baseWhere = { organization_id: req.tenantId };
  if (visibleUserIds !== null) {
    baseWhere.advisor_id = { [Op.in]: visibleUserIds.length ? visibleUserIds : ['00000000-0000-0000-0000-000000000000'] };
  }
  const where = { ...baseWhere };
  if (req.query.status) where.status = req.query.status;
  if (req.query.advisor_id) where.advisor_id = req.query.advisor_id;

  const org = req.user.organization;
  const [commissions, sumRows, policies, sales, advisors] = await Promise.all([
    Commission.findAll({
      where,
      include: [
        { model: InsurancePolicy, as: 'policy', attributes: ['id', 'policy_number', 'product_name'] },
        { model: Sale, as: 'sale', attributes: ['id', 'sale_code'] },
        { model: User, as: 'advisor', attributes: ['id', 'full_name', 'advisor_code'] },
        { model: User, as: 'approver', attributes: ['id', 'full_name'] },
      ],
      order: [['created_at', 'DESC']],
      limit: 200,
    }),
    Commission.findAll({
      where: baseWhere,
      attributes: ['status', [fn('COALESCE', fn('SUM', col('commission_amount')), 0), 'total']],
      group: ['status'],
      raw: true,
    }),
    InsurancePolicy.findAll({ where: { organization_id: req.tenantId }, attributes: ['id', 'policy_number', 'premium_amount', 'assigned_to'], order: [['created_at', 'DESC']], limit: 200 }),
    Sale.findAll({ where: { organization_id: req.tenantId }, attributes: ['id', 'sale_code', 'final_amount', 'assigned_to'], order: [['created_at', 'DESC']], limit: 100 }),
    User.findAll({ where: { organization_id: req.tenantId, status: 'active' }, attributes: ['id', 'full_name', 'advisor_code'], order: [['full_name', 'ASC']] }),
  ]);

  const totals = { pending: 0, approved: 0, paid: 0, rejected: 0, earned: 0 };
  for (const r of sumRows) {
    totals[r.status] = Number(r.total || 0);
  }
  totals.earned = totals.approved + totals.paid;

  return res.render('commissions/index', {
    title: 'Commission Management',
    commissions,
    totals,
    policies,
    sales,
    advisors,
    filters: req.query,
    formatDate,
    formatCurrency: (v) => formatCurrency(v, org ? org.currency : 'INR', org ? org.currency_symbol : '₹'),
  });
}

async function store(req, res) {
  const { policy_id, sale_id, advisor_id, base_amount, commission_rate, expected_date, remarks } = req.body;
  if (!advisor_id || !base_amount || commission_rate === undefined) {
    throw AppError.badRequest('Advisor, base amount, and commission rate are required.');
  }

  const base = Number(base_amount);
  const rate = Math.max(0, Number(commission_rate));
  const commAmt = Number(((base * rate) / 100).toFixed(2));

  const commission = await Commission.create({
    organization_id: req.tenantId,
    commission_code: codeFromPrefix('COM', `${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`),
    policy_id: policy_id || null,
    sale_id: sale_id || null,
    advisor_id,
    base_amount: base,
    commission_rate: rate,
    commission_amount: commAmt,
    expected_date: expected_date || null,
    status: 'pending',
    remarks: remarks || null,
  });

  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: 'commission',
    entityId: commission.id,
    action: 'created',
    description: `Commission ${commission.commission_code} recorded (${rate}% = ${commAmt}).`,
    newValues: { base_amount: base, commission_rate: rate, commission_amount: commAmt, status: 'pending' },
    ipAddress: req.ip,
  });

  req.session.flash = { type: 'success', message: `Commission ${commission.commission_code} recorded.` };
  return res.redirect(req.body.redirect_to || '/commissions');
}

async function updateStatus(req, res) {
  const commission = await Commission.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!commission) throw AppError.notFound('Commission record not found.');
  const { status, paid_date, remarks } = req.body;
  if (!['approved', 'paid', 'rejected'].includes(status)) throw AppError.badRequest('Invalid status transition.');

  const oldStatus = commission.status;
  const patch = { status, remarks: remarks || commission.remarks };
  if (status === 'approved') {
    patch.approved_by = req.user.id;
    patch.approved_at = new Date();
  }
  if (status === 'paid') {
    patch.paid_date = paid_date || new Date().toISOString().slice(0, 10);
    if (!commission.approved_by) {
      patch.approved_by = req.user.id;
      patch.approved_at = new Date();
    }
  }
  await commission.update(patch);

  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: 'commission',
    entityId: commission.id,
    action: `status_${status}`,
    description: `Commission ${commission.commission_code} changed from ${oldStatus} to ${status}.`,
    oldValues: { status: oldStatus },
    newValues: { status, paid_date: patch.paid_date || null },
    ipAddress: req.ip,
  });

  if (status === 'approved') {
    await createNotification({
      organizationId: req.tenantId,
      userId: commission.advisor_id,
      type: 'commission_approved',
      title: 'Commission Approved',
      message: `Your commission ${commission.commission_code} (${commission.commission_amount}) has been approved.`,
      link: '/commissions',
      entityType: 'commission',
      entityId: commission.id,
    });
    await triggerAutomation(req.tenantId, 'commission_approved', {
      entity_type: 'commission',
      entity_id: commission.id,
      assigned_to: commission.advisor_id,
      amount: commission.commission_amount,
      commission_code: commission.commission_code,
    });
  }

  req.session.flash = { type: 'success', message: `Commission ${commission.commission_code} marked ${status}.` };
  return res.redirect('/commissions');
}

async function exportCommissions(req, res) {
  const rows = await Commission.findAll({
    where: { organization_id: req.tenantId },
    include: [
      { model: User, as: 'advisor', attributes: ['full_name'] },
      { model: InsurancePolicy, as: 'policy', attributes: ['policy_number'] },
    ],
    order: [['created_at', 'DESC']],
    limit: 5000,
  });
  const cols = [
    { header: 'Code', key: 'commission_code', width: 14 },
    { header: 'Advisor', value: (r) => (r.advisor ? r.advisor.full_name : ''), width: 22 },
    { header: 'Policy #', value: (r) => (r.policy ? r.policy.policy_number : ''), width: 18 },
    { header: 'Base Amount', key: 'base_amount', width: 14 },
    { header: 'Rate %', key: 'commission_rate', width: 10 },
    { header: 'Commission', key: 'commission_amount', width: 14 },
    { header: 'Expected Date', key: 'expected_date', width: 14 },
    { header: 'Paid Date', key: 'paid_date', width: 14 },
    { header: 'Status', key: 'status', width: 12 },
  ];
  const fn = `commissions-${new Date().toISOString().slice(0, 10)}`;
  if (req.query.format === 'xlsx') return sendExcel(res, fn, 'Commissions', cols, rows);
  return sendCsv(res, fn, cols, rows);
}

module.exports = { index, store, updateStatus, exportCommissions };
