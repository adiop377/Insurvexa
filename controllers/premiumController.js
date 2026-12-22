const { Op, fn, col } = require('sequelize');
const { PremiumPayment, InsurancePolicy, Customer } = require('../models');
const { formatCurrency, formatDate } = require('../utils/dates');
const { codeFromPrefix } = require('../utils/helpers');
const { logActivity } = require('../services/auditService');
const { sendCsv, sendExcel } = require('../services/exportService');
const AppError = require('../utils/AppError');

async function index(req, res) {
  const where = { organization_id: req.tenantId };
  if (req.query.status) where.status = req.query.status;
  if (req.query.search && req.query.search.trim()) {
    const t = `%${req.query.search.trim()}%`;
    where[Op.or] = [{ payment_code: { [Op.iLike]: t } }, { transaction_ref: { [Op.iLike]: t } }];
  }

  const org = req.user.organization;
  const [payments, policies, collectedRow, pendingRow, overdueRow] = await Promise.all([
    PremiumPayment.findAll({
      where,
      include: [
        { model: InsurancePolicy, as: 'policy', attributes: ['id', 'policy_number', 'insurance_company', 'product_name'] },
        { model: Customer, as: 'customer', attributes: ['id', 'full_name', 'phone'] },
      ],
      order: [['due_date', 'DESC']],
      limit: 200,
    }),
    InsurancePolicy.findAll({
      where: { organization_id: req.tenantId },
      include: [{ model: Customer, as: 'customer', attributes: ['full_name'] }],
      order: [['created_at', 'DESC']],
      limit: 200,
    }),
    PremiumPayment.findOne({
      where: { organization_id: req.tenantId },
      attributes: [[fn('COALESCE', fn('SUM', col('paid_amount')), 0), 'total']],
      raw: true,
    }),
    PremiumPayment.findOne({
      where: { organization_id: req.tenantId, status: { [Op.in]: ['pending', 'partially_paid'] } },
      attributes: [[fn('COALESCE', fn('SUM', col('amount')), 0), 'amt'], [fn('COALESCE', fn('SUM', col('paid_amount')), 0), 'paid']],
      raw: true,
    }),
    PremiumPayment.findOne({
      where: { organization_id: req.tenantId, status: 'overdue' },
      attributes: [[fn('COALESCE', fn('SUM', col('amount')), 0), 'amt'], [fn('COALESCE', fn('SUM', col('paid_amount')), 0), 'paid']],
      raw: true,
    }),
  ]);

  const pendingAmount = Math.max(0, Number((pendingRow && pendingRow.amt) || 0) - Number((pendingRow && pendingRow.paid) || 0));
  const overdueAmount = Math.max(0, Number((overdueRow && overdueRow.amt) || 0) - Number((overdueRow && overdueRow.paid) || 0));

  return res.render('premiums/index', {
    title: 'Premium Management',
    payments,
    policies,
    totals: {
      collected: Number((collectedRow && collectedRow.total) || 0),
      pending: pendingAmount,
      overdue: overdueAmount,
    },
    filters: req.query,
    formatDate,
    formatCurrency: (v) => formatCurrency(v, org ? org.currency : 'INR', org ? org.currency_symbol : '₹'),
  });
}

async function store(req, res) {
  const { policy_id, amount, paid_amount, due_date, payment_date, payment_mode, transaction_ref, status, remarks } = req.body;
  const policy = await InsurancePolicy.findOne({ where: { id: policy_id, organization_id: req.tenantId } });
  if (!policy) throw AppError.notFound('Policy not found.');

  const amt = Number(amount || policy.premium_amount);
  const paidAmt = Math.min(amt, Math.max(0, Number(paid_amount || 0)));

  // Require manual verification ref/date before marking paid
  const finalStatus = status || (paidAmt >= amt ? 'paid' : paidAmt > 0 ? 'partially_paid' : 'pending');
  if (finalStatus === 'paid' && !payment_date && !transaction_ref) {
    throw AppError.badRequest('Provide a payment date or transaction reference to confirm a paid premium.');
  }

  const payment = await PremiumPayment.create({
    organization_id: req.tenantId,
    policy_id: policy.id,
    customer_id: policy.customer_id,
    payment_code: codeFromPrefix('PRM', `${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`),
    amount: amt,
    paid_amount: finalStatus === 'paid' ? amt : paidAmt,
    due_date: due_date || new Date().toISOString().slice(0, 10),
    payment_date: payment_date || null,
    payment_mode: payment_mode || null,
    transaction_ref: transaction_ref || null,
    status: finalStatus,
    remarks: remarks || null,
    recorded_by: req.user.id,
    verified_by: ['paid', 'partially_paid'].includes(finalStatus) ? req.user.id : null,
  });

  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: 'policy',
    entityId: policy.id,
    action: 'premium_recorded',
    description: `Premium ${payment.payment_code} (${finalStatus}) recorded for policy ${policy.policy_number}.`,
    newValues: { amount: amt, paid_amount: payment.paid_amount, status: finalStatus, transaction_ref },
    ipAddress: req.ip,
  });

  req.session.flash = { type: 'success', message: `Premium payment ${payment.payment_code} saved.` };
  return res.redirect(req.body.redirect_to || '/premiums');
}

async function confirmPayment(req, res) {
  const payment = await PremiumPayment.findOne({
    where: { id: req.params.id, organization_id: req.tenantId },
    include: [{ model: InsurancePolicy, as: 'policy' }],
  });
  if (!payment) throw AppError.notFound('Premium payment record not found.');

  const paidAmt = Number(req.body.paid_amount || payment.amount);
  const txRef = String(req.body.transaction_ref || '').trim();
  const payDate = req.body.payment_date || new Date().toISOString().slice(0, 10);
  if (!txRef && !req.body.payment_mode) {
    throw AppError.badRequest('Enter a payment mode or transaction reference to verify payment.');
  }

  const oldValues = { status: payment.status, paid_amount: payment.paid_amount };
  const nextStatus = paidAmt >= Number(payment.amount) ? 'paid' : 'partially_paid';

  await payment.update({
    paid_amount: Math.min(Number(payment.amount), paidAmt),
    payment_date: payDate,
    payment_mode: req.body.payment_mode || payment.payment_mode,
    transaction_ref: txRef || payment.transaction_ref,
    status: nextStatus,
    verified_by: req.user.id,
    remarks: req.body.remarks || payment.remarks,
  });

  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: 'policy',
    entityId: payment.policy_id,
    action: 'premium_verified',
    description: `Premium ${payment.payment_code} manually verified as ${nextStatus}.`,
    oldValues,
    newValues: { status: nextStatus, paid_amount: paidAmt, transaction_ref: txRef },
    ipAddress: req.ip,
  });

  req.session.flash = { type: 'success', message: `Payment ${payment.payment_code} confirmed as ${nextStatus}.` };
  return res.redirect(req.get('Referer') || '/premiums');
}

async function exportPremiums(req, res) {
  const rows = await PremiumPayment.findAll({
    where: { organization_id: req.tenantId },
    include: [
      { model: InsurancePolicy, as: 'policy', attributes: ['policy_number'] },
      { model: Customer, as: 'customer', attributes: ['full_name'] },
    ],
    order: [['due_date', 'DESC']],
    limit: 5000,
  });
  const cols = [
    { header: 'Code', key: 'payment_code', width: 14 },
    { header: 'Policy #', value: (r) => (r.policy ? r.policy.policy_number : ''), width: 18 },
    { header: 'Customer', value: (r) => (r.customer ? r.customer.full_name : ''), width: 22 },
    { header: 'Amount', key: 'amount', width: 14 },
    { header: 'Paid', key: 'paid_amount', width: 14 },
    { header: 'Due Date', key: 'due_date', width: 14 },
    { header: 'Payment Date', key: 'payment_date', width: 14 },
    { header: 'Mode', key: 'payment_mode', width: 14 },
    { header: 'Ref #', key: 'transaction_ref', width: 18 },
    { header: 'Status', key: 'status', width: 14 },
  ];
  const fn = `premiums-${new Date().toISOString().slice(0, 10)}`;
  if (req.query.format === 'xlsx') return sendExcel(res, fn, 'Premiums', cols, rows);
  return sendCsv(res, fn, cols, rows);
}

module.exports = { index, store, confirmPayment, exportPremiums };
