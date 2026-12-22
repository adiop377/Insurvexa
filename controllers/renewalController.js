const { Op } = require('sequelize');
const { sequelize, PolicyRenewal, InsurancePolicy, Customer, User, PremiumPayment } = require('../models');
const { resolveVisibleUserIds } = require('../middleware/tenantContext');
const { formatCurrency, formatDate } = require('../utils/dates');
const { codeFromPrefix } = require('../utils/helpers');
const { logActivity } = require('../services/auditService');
const { advanceDateByFrequency } = require('./policyController');
const AppError = require('../utils/AppError');

async function index(req, res) {
  const visibleUserIds = await resolveVisibleUserIds(req);
  const filter = req.query.filter || 'all';
  const today = new Date().toISOString().slice(0, 10);
  const addDays = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
  };

  const baseWhere = { organization_id: req.tenantId };
  if (visibleUserIds !== null) {
    baseWhere.assigned_to = { [Op.in]: visibleUserIds.length ? visibleUserIds : ['00000000-0000-0000-0000-000000000000'] };
  }

  const where = { ...baseWhere };
  if (filter === '7') {
    where.status = 'pending';
    where.due_date = { [Op.between]: [today, addDays(7)] };
  } else if (filter === '15') {
    where.status = 'pending';
    where.due_date = { [Op.between]: [today, addDays(15)] };
  } else if (filter === '30') {
    where.status = 'pending';
    where.due_date = { [Op.between]: [today, addDays(30)] };
  } else if (filter === 'overdue') {
    where.status = { [Op.in]: ['pending', 'missed'] };
    where.due_date = { [Op.lt]: today };
  } else if (['renewed', 'expired', 'missed', 'pending'].includes(filter)) {
    where.status = filter;
  }

  const org = req.user.organization;
  const [renewals, due7, due15, due30, overdueCount, renewedCount] = await Promise.all([
    PolicyRenewal.findAll({
      where,
      include: [
        {
          model: InsurancePolicy,
          as: 'policy',
          include: [{ model: Customer, as: 'customer', attributes: ['id', 'full_name', 'phone'] }],
        },
        { model: User, as: 'advisor', attributes: ['id', 'full_name'] },
      ],
      order: [['due_date', 'ASC']],
      limit: 200,
    }),
    PolicyRenewal.count({ where: { ...baseWhere, status: 'pending', due_date: { [Op.between]: [today, addDays(7)] } } }),
    PolicyRenewal.count({ where: { ...baseWhere, status: 'pending', due_date: { [Op.between]: [today, addDays(15)] } } }),
    PolicyRenewal.count({ where: { ...baseWhere, status: 'pending', due_date: { [Op.between]: [today, addDays(30)] } } }),
    PolicyRenewal.count({ where: { ...baseWhere, status: { [Op.in]: ['pending', 'missed'] }, due_date: { [Op.lt]: today } } }),
    PolicyRenewal.count({ where: { ...baseWhere, status: 'renewed' } }),
  ]);

  return res.render('renewals/index', {
    title: 'Policy Renewals',
    renewals,
    filter,
    counts: { due7, due15, due30, overdueCount, renewedCount },
    today,
    formatDate,
    formatCurrency: (v) => formatCurrency(v, org ? org.currency : 'INR', org ? org.currency_symbol : '₹'),
  });
}

async function markRenewed(req, res) {
  const renewal = await PolicyRenewal.findOne({
    where: { id: req.params.id, organization_id: req.tenantId },
    include: [{ model: InsurancePolicy, as: 'policy' }],
  });
  if (!renewal || !renewal.policy) throw AppError.notFound('Renewal record not found.');
  if (renewal.status === 'renewed') throw AppError.badRequest('This renewal is already marked completed.');

  await sequelize.transaction(async (t) => {
    const policy = renewal.policy;
    await renewal.update(
      { status: 'renewed', completed_at: new Date(), completed_by: req.user.id, notes: req.body.notes || renewal.notes },
      { transaction: t }
    );

    const nextDue = advanceDateByFrequency(renewal.due_date, policy.payment_frequency);
    await policy.update({ status: 'active', renewal_date: nextDue || policy.renewal_date }, { transaction: t });

    if (nextDue) {
      await PolicyRenewal.findOrCreate({
        where: { policy_id: policy.id, due_date: nextDue },
        defaults: {
          organization_id: req.tenantId,
          policy_id: policy.id,
          assigned_to: policy.assigned_to || req.user.id,
          due_date: nextDue,
          renewal_amount: policy.premium_amount,
          status: 'pending',
        },
        transaction: t,
      });

      await PremiumPayment.create(
        {
          organization_id: req.tenantId,
          policy_id: policy.id,
          customer_id: policy.customer_id,
          payment_code: codeFromPrefix('PRM', `${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`),
          amount: policy.premium_amount,
          paid_amount: 0,
          due_date: renewal.due_date,
          status: 'pending',
          recorded_by: req.user.id,
          remarks: `Renewal cycle scheduled for ${renewal.due_date} (confirm payment manually).`,
        },
        { transaction: t }
      );
    }

    await logActivity({
      organizationId: req.tenantId,
      userId: req.user.id,
      entityType: 'policy',
      entityId: policy.id,
      action: 'renewed',
      description: `Policy "${policy.policy_number}" renewal for ${renewal.due_date} marked completed.`,
      oldValues: { status: 'pending', renewal_date: renewal.due_date },
      newValues: { status: 'renewed', next_renewal_date: nextDue },
      ipAddress: req.ip,
      transaction: t,
    });
  });

  req.session.flash = { type: 'success', message: 'Renewal marked completed and next cycle scheduled.' };
  return res.redirect(req.get('Referer') || '/renewals');
}

async function updateStatus(req, res) {
  const renewal = await PolicyRenewal.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!renewal) throw AppError.notFound('Renewal not found.');
  const { status, notes } = req.body;
  if (!['pending', 'expired', 'missed'].includes(status)) throw AppError.badRequest('Invalid renewal status.');
  await renewal.update({ status, notes: notes || renewal.notes });
  req.session.flash = { type: 'success', message: `Renewal status updated to ${status}.` };
  return res.redirect(req.get('Referer') || '/renewals');
}

module.exports = { index, markRenewed, updateStatus };
