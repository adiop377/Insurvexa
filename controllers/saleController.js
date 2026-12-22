const { Op, fn, col } = require('sequelize');
const { Sale, Customer, Product, User } = require('../models');
const { parsePagination } = require('../utils/pagination');
const { codeFromPrefix } = require('../utils/helpers');
const { formatCurrency, formatDate, parseDateRange } = require('../utils/dates');
const { resolveVisibleUserIds } = require('../middleware/tenantContext');
const { logActivity } = require('../services/auditService');
const { triggerAutomation } = require('../services/automationService');
const { broadcastDashboardUpdate } = require('../services/notificationService');
const { sendCsv, sendExcel } = require('../services/exportService');
const ApiResponse = require('../utils/ApiResponse');
const AppError = require('../utils/AppError');

async function index(req, res) {
  const { page, limit, offset } = parsePagination(req.query);
  const visibleUserIds = await resolveVisibleUserIds(req);
  const where = { organization_id: req.tenantId };
  if (visibleUserIds !== null) {
    where.assigned_to = { [Op.in]: visibleUserIds.length ? visibleUserIds : ['00000000-0000-0000-0000-000000000000'] };
  }
  if (req.query.payment_status) where.payment_status = req.query.payment_status;
  if (req.query.assigned_to) where.assigned_to = req.query.assigned_to;
  const { start, end } = parseDateRange(req.query);
  if (start || end) {
    where.created_at = {};
    if (start) where.created_at[Op.gte] = start;
    if (end) where.created_at[Op.lte] = end;
  }

  const org = req.user.organization;
  const [
    { rows: sales, count: total },
    paidRevenueRow,
    pendingRevenueRow,
    customers,
    products,
    employees,
  ] = await Promise.all([
    Sale.findAndCountAll({
      where,
      include: [
        { model: Customer, as: 'customer', attributes: ['id', 'full_name', 'phone'] },
        { model: Product, as: 'product', attributes: ['id', 'name'] },
        { model: User, as: 'assignee', attributes: ['id', 'full_name'] },
      ],
      order: [['created_at', 'DESC']],
      limit,
      offset,
    }),
    Sale.findOne({
      where: { ...where, payment_status: { [Op.in]: ['paid', 'partial'] } },
      attributes: [[fn('COALESCE', fn('SUM', col('final_amount')), 0), 'total']],
      raw: true,
    }),
    Sale.findOne({
      where: { ...where, payment_status: 'pending' },
      attributes: [[fn('COALESCE', fn('SUM', col('final_amount')), 0), 'total']],
      raw: true,
    }),
    Customer.findAll({ where: { organization_id: req.tenantId }, attributes: ['id', 'full_name', 'phone'], order: [['full_name', 'ASC']], limit: 200 }),
    Product.findAll({ where: { organization_id: req.tenantId, is_active: true }, order: [['name', 'ASC']] }),
    User.findAll({ where: { organization_id: req.tenantId, status: 'active' }, attributes: ['id', 'full_name'], order: [['full_name', 'ASC']] }),
  ]);

  return res.render('sales/index', {
    title: 'Sales & Deals',
    sales,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    totals: {
      paidRevenue: Number((paidRevenueRow && paidRevenueRow.total) || 0),
      pendingRevenue: Number((pendingRevenueRow && pendingRevenueRow.total) || 0),
    },
    customers,
    products,
    employees,
    filters: req.query,
    formatDate,
    formatCurrency: (v) => formatCurrency(v, org ? org.currency : 'INR', org ? org.currency_symbol : '₹'),
  });
}

async function store(req, res) {
  const customer = await Customer.findOne({ where: { id: req.body.customer_id, organization_id: req.tenantId } });
  if (!customer) throw AppError.notFound('Customer not found.');

  let productName = req.body.product_name || null;
  if (req.body.product_id) {
    const product = await Product.findOne({ where: { id: req.body.product_id, organization_id: req.tenantId } });
    if (product && !productName) productName = product.name;
  }

  const dealValue = Number(req.body.deal_value || 0);
  const discount = Math.min(dealValue, Math.max(0, Number(req.body.discount || 0)));
  const finalAmount = Math.max(0, dealValue - discount);

  const sale = await Sale.create({
    organization_id: req.tenantId,
    sale_code: codeFromPrefix('SL', `${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`),
    customer_id: customer.id,
    lead_id: req.body.lead_id || null,
    assigned_to: req.body.assigned_to || req.user.id,
    product_id: req.body.product_id || null,
    product_name: productName,
    deal_value: dealValue,
    discount,
    final_amount: finalAmount,
    payment_status: req.body.payment_status || 'pending',
    payment_date: req.body.payment_date || null,
    transaction_ref: req.body.transaction_ref || null,
    gateway: 'manual',
    notes: req.body.notes || null,
  });

  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: 'sale',
    entityId: sale.id,
    action: 'created',
    description: `Sale ${sale.sale_code} recorded for ${customer.full_name} (${finalAmount}).`,
    ipAddress: req.ip,
  });

  if (['paid', 'partial'].includes(sale.payment_status)) {
    await triggerAutomation(req.tenantId, 'sale_completed', {
      entity_type: 'sale',
      entity_id: sale.id,
      sale_code: sale.sale_code,
      customer_id: customer.id,
      name: customer.full_name,
      email: customer.email,
      phone: customer.phone,
      product_name: sale.product_name || 'Service',
      amount: finalAmount,
      assigned_to: sale.assigned_to,
    });
  }

  broadcastDashboardUpdate(req.tenantId, { event: 'sale_created' });

  if (req.originalUrl.startsWith('/api/')) return ApiResponse.created(res, sale, 'Sale recorded.');
  req.session.flash = { type: 'success', message: `Sale ${sale.sale_code} recorded successfully.` };
  return res.redirect('/sales');
}

async function update(req, res) {
  const sale = await Sale.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!sale) throw AppError.notFound('Sale not found.');
  const dealValue = req.body.deal_value !== undefined ? Number(req.body.deal_value) : Number(sale.deal_value);
  const discount = req.body.discount !== undefined ? Math.min(dealValue, Math.max(0, Number(req.body.discount))) : Number(sale.discount);
  const finalAmount = Math.max(0, dealValue - discount);

  await sale.update({
    payment_status: req.body.payment_status || sale.payment_status,
    payment_date: req.body.payment_date || sale.payment_date,
    transaction_ref: req.body.transaction_ref !== undefined ? req.body.transaction_ref : sale.transaction_ref,
    deal_value: dealValue,
    discount,
    final_amount: finalAmount,
    notes: req.body.notes !== undefined ? req.body.notes : sale.notes,
  });

  broadcastDashboardUpdate(req.tenantId, { event: 'sale_updated' });
  req.session.flash = { type: 'success', message: `Sale ${sale.sale_code} updated.` };
  return res.redirect('/sales');
}

async function exportSales(req, res) {
  const sales = await Sale.findAll({
    where: { organization_id: req.tenantId },
    include: [
      { model: Customer, as: 'customer', attributes: ['full_name'] },
      { model: User, as: 'assignee', attributes: ['full_name'] },
    ],
    order: [['created_at', 'DESC']],
    limit: 5000,
  });
  const cols = [
    { header: 'Sale ID', key: 'sale_code', width: 14 },
    { header: 'Customer', value: (r) => (r.customer ? r.customer.full_name : ''), width: 22 },
    { header: 'Product', key: 'product_name', width: 20 },
    { header: 'Employee', value: (r) => (r.assignee ? r.assignee.full_name : ''), width: 20 },
    { header: 'Deal Value', key: 'deal_value', width: 14 },
    { header: 'Discount', key: 'discount', width: 12 },
    { header: 'Final Amount', key: 'final_amount', width: 14 },
    { header: 'Payment Status', key: 'payment_status', width: 14 },
    { header: 'Transaction Ref', key: 'transaction_ref', width: 18 },
    { header: 'Payment Date', key: 'payment_date', width: 14 },
  ];
  const fn = `sales-${new Date().toISOString().slice(0, 10)}`;
  if (req.query.format === 'xlsx') return sendExcel(res, fn, 'Sales', cols, sales);
  return sendCsv(res, fn, cols, sales);
}

module.exports = { index, store, update, exportSales };
