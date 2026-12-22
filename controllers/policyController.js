const { Op } = require('sequelize');
const {
  sequelize,
  InsurancePolicy,
  PolicyRenewal,
  PremiumPayment,
  Commission,
  InsuranceClaim,
  Document,
  Customer,
  Product,
  User,
  ActivityLog,
} = require('../models');
const { parsePagination } = require('../utils/pagination');
const { codeFromPrefix } = require('../utils/helpers');
const { formatCurrency, formatDate, formatDateTime } = require('../utils/dates');
const { resolveVisibleUserIds } = require('../middleware/tenantContext');
const { logActivity } = require('../services/auditService');
const { sendCsv, sendExcel } = require('../services/exportService');
const AppError = require('../utils/AppError');

function advanceDateByFrequency(dateStr, frequency) {
  if (!dateStr || frequency === 'single') return null;
  const d = new Date(dateStr + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return null;
  if (frequency === 'monthly') d.setUTCMonth(d.getUTCMonth() + 1);
  else if (frequency === 'quarterly') d.setUTCMonth(d.getUTCMonth() + 3);
  else if (frequency === 'half_yearly') d.setUTCMonth(d.getUTCMonth() + 6);
  else d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

async function index(req, res) {
  const { page, limit, offset } = parsePagination(req.query);
  const visibleUserIds = await resolveVisibleUserIds(req);
  const where = { organization_id: req.tenantId };
  if (visibleUserIds !== null) {
    where.assigned_to = { [Op.in]: visibleUserIds.length ? visibleUserIds : ['00000000-0000-0000-0000-000000000000'] };
  }
  if (req.query.status) where.status = req.query.status;
  if (req.query.assigned_to) where.assigned_to = req.query.assigned_to;
  if (req.query.company) where.insurance_company = { [Op.iLike]: `%${req.query.company.trim()}%` };
  if (req.query.renewal_from || req.query.renewal_to) {
    where.renewal_date = {};
    if (req.query.renewal_from) where.renewal_date[Op.gte] = req.query.renewal_from;
    if (req.query.renewal_to) where.renewal_date[Op.lte] = req.query.renewal_to;
  }
  if (req.query.search && req.query.search.trim()) {
    const t = `%${req.query.search.trim()}%`;
    where[Op.or] = [
      { policy_number: { [Op.iLike]: t } },
      { insurance_company: { [Op.iLike]: t } },
      { product_name: { [Op.iLike]: t } },
      { policy_type: { [Op.iLike]: t } },
    ];
  }

  const org = req.user.organization;
  const [{ rows: policies, count: total }, customers, products, employees, statsRows] = await Promise.all([
    InsurancePolicy.findAndCountAll({
      where,
      include: [
        { model: Customer, as: 'customer', attributes: ['id', 'full_name', 'phone'] },
        { model: User, as: 'advisor', attributes: ['id', 'full_name'] },
        { model: Product, as: 'product', attributes: ['id', 'name', 'default_commission_rate'] },
      ],
      order: [['created_at', 'DESC']],
      limit,
      offset,
    }),
    Customer.findAll({ where: { organization_id: req.tenantId }, attributes: ['id', 'full_name', 'phone'], order: [['full_name', 'ASC']], limit: 300 }),
    Product.findAll({ where: { organization_id: req.tenantId, is_active: true }, order: [['name', 'ASC']] }),
    User.findAll({ where: { organization_id: req.tenantId, status: 'active' }, attributes: ['id', 'full_name'], order: [['full_name', 'ASC']] }),
    InsurancePolicy.findAll({
      where: { organization_id: req.tenantId, ...(visibleUserIds !== null ? { assigned_to: where.assigned_to } : {}) },
      attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'cnt']],
      group: ['status'],
      raw: true,
    }),
  ]);

  const counts = { active: 0, pending: 0, expired: 0, cancelled: 0, lapsed: 0 };
  for (const r of statsRows) counts[r.status] = Number(r.cnt);

  return res.render('policies/index', {
    title: 'Insurance Policies',
    policies,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    counts,
    customers,
    products,
    employees,
    filters: req.query,
    formatDate,
    formatCurrency: (v) => formatCurrency(v, org ? org.currency : 'INR', org ? org.currency_symbol : '₹'),
  });
}

async function show(req, res) {
  const visibleUserIds = await resolveVisibleUserIds(req);
  const policy = await InsurancePolicy.findOne({
    where: { id: req.params.id, organization_id: req.tenantId },
    include: [
      { model: Customer, as: 'customer' },
      { model: Product, as: 'product' },
      { model: User, as: 'advisor', attributes: ['id', 'full_name', 'email', 'phone', 'advisor_code'] },
    ],
  });
  if (!policy) throw AppError.notFound('Policy not found.');
  if (visibleUserIds !== null && !visibleUserIds.includes(policy.assigned_to)) {
    throw AppError.forbidden('You do not have access to this policy.');
  }

  const org = req.user.organization;
  const [renewals, premiums, commissions, claims, documents, activities, employees, products] = await Promise.all([
    PolicyRenewal.findAll({ where: { organization_id: req.tenantId, policy_id: policy.id }, order: [['due_date', 'DESC']] }),
    PremiumPayment.findAll({ where: { organization_id: req.tenantId, policy_id: policy.id }, order: [['due_date', 'DESC']] }),
    Commission.findAll({ where: { organization_id: req.tenantId, policy_id: policy.id }, include: [{ model: User, as: 'advisor', attributes: ['full_name'] }], order: [['created_at', 'DESC']] }),
    InsuranceClaim.findAll({ where: { organization_id: req.tenantId, policy_id: policy.id }, order: [['submitted_date', 'DESC']] }),
    Document.findAll({ where: { organization_id: req.tenantId, entity_type: 'policy', entity_id: policy.id }, include: [{ model: User, as: 'uploader', attributes: ['full_name'] }], order: [['created_at', 'DESC']] }),
    ActivityLog.findAll({ where: { organization_id: req.tenantId, entity_type: 'policy', entity_id: policy.id }, include: [{ model: User, as: 'user', attributes: ['full_name'] }], order: [['created_at', 'DESC']], limit: 30 }),
    User.findAll({ where: { organization_id: req.tenantId, status: 'active' }, attributes: ['id', 'full_name'] }),
    Product.findAll({ where: { organization_id: req.tenantId, is_active: true }, order: [['name', 'ASC']] }),
  ]);

  return res.render('policies/show', {
    title: `Policy: ${policy.policy_number}`,
    policy,
    renewals,
    premiums,
    commissions,
    claims,
    documents,
    activities,
    employees,
    products,
    formatDate,
    formatDateTime,
    formatCurrency: (v) => formatCurrency(v, org ? org.currency : 'INR', org ? org.currency_symbol : '₹'),
  });
}

async function store(req, res) {
  const {
    policy_number, customer_id, product_id, assigned_to, insurance_company,
    policy_type, product_name, sum_assured, premium_amount, payment_frequency,
    start_date, renewal_date, maturity_date, status, nominee_name, notes,
    commission_rate,
  } = req.body;

  if (!policy_number || !customer_id || !insurance_company || !policy_type || !premium_amount || !start_date) {
    throw AppError.badRequest('Policy number, customer, company, type, premium amount, and start date are required.');
  }

  const customer = await Customer.findOne({ where: { id: customer_id, organization_id: req.tenantId } });
  if (!customer) throw AppError.notFound('Customer not found.');

  let finalProductName = product_name || '';
  let defaultRate = 0;
  if (product_id) {
    const product = await Product.findOne({ where: { id: product_id, organization_id: req.tenantId } });
    if (product) {
      if (!finalProductName) finalProductName = product.name;
      defaultRate = Number(product.default_commission_rate || 0);
    }
  }
  if (!finalProductName) finalProductName = `${insurance_company} ${policy_type}`;

  const freq = payment_frequency || 'yearly';
  const computedRenewalDate = renewal_date || advanceDateByFrequency(start_date, freq);
  const advisorId = assigned_to || customer.assigned_to || req.user.id;
  const premAmount = Number(premium_amount);

  const policy = await sequelize.transaction(async (t) => {
    const created = await InsurancePolicy.create(
      {
        organization_id: req.tenantId,
        policy_number: policy_number.trim(),
        customer_id: customer.id,
        product_id: product_id || null,
        assigned_to: advisorId,
        insurance_company: insurance_company.trim(),
        policy_type: policy_type.trim(),
        product_name: finalProductName.trim(),
        sum_assured: Number(sum_assured || 0),
        premium_amount: premAmount,
        payment_frequency: freq,
        start_date,
        renewal_date: computedRenewalDate,
        maturity_date: maturity_date || null,
        status: status || 'active',
        nominee_name: nominee_name || null,
        notes: notes || null,
      },
      { transaction: t }
    );

    // Auto-schedule first premium record as Pending (never auto-marked paid!)
    await PremiumPayment.create(
      {
        organization_id: req.tenantId,
        policy_id: created.id,
        customer_id: customer.id,
        payment_code: codeFromPrefix('PRM', `${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`),
        amount: premAmount,
        paid_amount: 0,
        due_date: start_date,
        status: 'pending',
        recorded_by: req.user.id,
        remarks: 'Initial premium schedule generated on policy creation.',
      },
      { transaction: t }
    );

    // Auto-create upcoming renewal entry if recurring
    if (computedRenewalDate && freq !== 'single') {
      await PolicyRenewal.create(
        {
          organization_id: req.tenantId,
          policy_id: created.id,
          assigned_to: advisorId,
          due_date: computedRenewalDate,
          renewal_amount: premAmount,
          status: 'pending',
        },
        { transaction: t }
      );
    }

    // Optional configurable commission record (only when rate > 0)
    const rate = commission_rate !== undefined && commission_rate !== '' ? Number(commission_rate) : defaultRate;
    if (rate > 0 && advisorId) {
      await Commission.create(
        {
          organization_id: req.tenantId,
          commission_code: codeFromPrefix('COM', `${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`),
          policy_id: created.id,
          advisor_id: advisorId,
          base_amount: premAmount,
          commission_rate: rate,
          commission_amount: Number(((premAmount * rate) / 100).toFixed(2)),
          status: 'pending',
          remarks: `Auto-calculated at ${rate}% rate on policy creation.`,
        },
        { transaction: t }
      );
    }

    await logActivity({
      organizationId: req.tenantId,
      userId: req.user.id,
      entityType: 'policy',
      entityId: created.id,
      action: 'created',
      description: `Policy "${created.policy_number}" created for ${customer.full_name}.`,
      newValues: { policy_number: created.policy_number, insurance_company: created.insurance_company, premium_amount: premAmount, status: created.status },
      ipAddress: req.ip,
      transaction: t,
    });

    return created;
  });

  req.session.flash = { type: 'success', message: `Policy "${policy.policy_number}" created with renewal & premium schedule.` };
  return res.redirect(`/policies/${policy.id}`);
}

async function update(req, res) {
  const policy = await InsurancePolicy.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!policy) throw AppError.notFound('Policy not found.');

  const oldValues = {
    status: policy.status,
    premium_amount: policy.premium_amount,
    renewal_date: policy.renewal_date,
    assigned_to: policy.assigned_to,
  };

  const patch = {
    insurance_company: req.body.insurance_company || policy.insurance_company,
    policy_type: req.body.policy_type || policy.policy_type,
    product_name: req.body.product_name || policy.product_name,
    sum_assured: req.body.sum_assured !== undefined ? Number(req.body.sum_assured) : policy.sum_assured,
    premium_amount: req.body.premium_amount !== undefined ? Number(req.body.premium_amount) : policy.premium_amount,
    payment_frequency: req.body.payment_frequency || policy.payment_frequency,
    renewal_date: req.body.renewal_date || policy.renewal_date,
    maturity_date: req.body.maturity_date || null,
    assigned_to: req.body.assigned_to || policy.assigned_to,
    status: req.body.status || policy.status,
    nominee_name: req.body.nominee_name !== undefined ? req.body.nominee_name : policy.nominee_name,
    notes: req.body.notes !== undefined ? req.body.notes : policy.notes,
  };

  await policy.update(patch);

  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: 'policy',
    entityId: policy.id,
    action: 'updated',
    description: `Policy "${policy.policy_number}" updated.`,
    oldValues,
    newValues: { status: patch.status, premium_amount: patch.premium_amount, renewal_date: patch.renewal_date, assigned_to: patch.assigned_to },
    ipAddress: req.ip,
  });

  req.session.flash = { type: 'success', message: 'Policy updated successfully.' };
  return res.redirect(`/policies/${policy.id}`);
}

async function destroy(req, res) {
  const policy = await InsurancePolicy.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!policy) throw AppError.notFound('Policy not found.');
  await policy.destroy();
  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: 'policy',
    entityId: policy.id,
    action: 'deleted',
    description: `Policy "${policy.policy_number}" deleted.`,
    oldValues: { policy_number: policy.policy_number, status: policy.status },
    ipAddress: req.ip,
  });
  req.session.flash = { type: 'success', message: 'Policy deleted.' };
  return res.redirect('/policies');
}

async function exportPolicies(req, res) {
  const policies = await InsurancePolicy.findAll({
    where: { organization_id: req.tenantId },
    include: [
      { model: Customer, as: 'customer', attributes: ['full_name'] },
      { model: User, as: 'advisor', attributes: ['full_name'] },
    ],
    order: [['created_at', 'DESC']],
    limit: 5000,
  });
  const cols = [
    { header: 'Policy Number', key: 'policy_number', width: 18 },
    { header: 'Customer', value: (r) => (r.customer ? r.customer.full_name : ''), width: 22 },
    { header: 'Company', key: 'insurance_company', width: 20 },
    { header: 'Type', key: 'policy_type', width: 16 },
    { header: 'Product', key: 'product_name', width: 22 },
    { header: 'Premium', key: 'premium_amount', width: 14 },
    { header: 'Frequency', key: 'payment_frequency', width: 12 },
    { header: 'Start Date', key: 'start_date', width: 14 },
    { header: 'Renewal Date', key: 'renewal_date', width: 14 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Advisor', value: (r) => (r.advisor ? r.advisor.full_name : ''), width: 20 },
  ];
  const fn = `policies-${new Date().toISOString().slice(0, 10)}`;
  if (req.query.format === 'xlsx') return sendExcel(res, fn, 'Policies', cols, policies);
  return sendCsv(res, fn, cols, policies);
}

module.exports = { index, show, store, update, destroy, exportPolicies, advanceDateByFrequency };
