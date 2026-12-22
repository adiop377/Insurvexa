const { Op } = require('sequelize');
const { Customer, User, Sale, CallLog, FollowUp, Note, Lead, ActivityLog, WhatsAppMessage, Product, InsurancePolicy, Document } = require('../models');
const { parsePagination } = require('../utils/pagination');
const { normalizePhone, buildTelLink, buildWhatsAppClickToChat } = require('../utils/phone');
const { codeFromPrefix } = require('../utils/helpers');
const { logActivity } = require('../services/auditService');
const { resolveVisibleUserIds } = require('../middleware/tenantContext');
const { sendCsv, sendExcel } = require('../services/exportService');
const { formatDate, formatDateTime, formatCurrency } = require('../utils/dates');
const ApiResponse = require('../utils/ApiResponse');
const AppError = require('../utils/AppError');

async function index(req, res) {
  const { page, limit, offset } = parsePagination(req.query);
  const visibleUserIds = await resolveVisibleUserIds(req);
  const where = { organization_id: req.tenantId };
  if (visibleUserIds !== null) {
    where.assigned_to = { [Op.in]: visibleUserIds.length ? visibleUserIds : ['00000000-0000-0000-0000-000000000000'] };
  }
  if (req.query.status) where.status = req.query.status;
  if (req.query.search && req.query.search.trim()) {
    const t = `%${req.query.search.trim()}%`;
    where[Op.or] = [
      { full_name: { [Op.iLike]: t } },
      { phone: { [Op.iLike]: t } },
      { email: { [Op.iLike]: t } },
      { customer_code: { [Op.iLike]: t } },
    ];
  }

  const [{ rows: customers, count: total }, employees] = await Promise.all([
    Customer.findAndCountAll({
      where,
      include: [{ model: User, as: 'assignee', attributes: ['id', 'full_name'] }],
      order: [['created_at', 'DESC']],
      limit,
      offset,
    }),
    User.findAll({ where: { organization_id: req.tenantId, status: 'active' }, attributes: ['id', 'full_name'] }),
  ]);

  return res.render('customers/index', {
    title: 'Customers',
    customers,
    employees,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    filters: req.query,
    formatDate,
    buildTelLink,
    buildWhatsAppClickToChat,
  });
}

async function show(req, res) {
  const customer = await Customer.findOne({
    where: { id: req.params.id, organization_id: req.tenantId },
    include: [{ model: User, as: 'assignee', attributes: ['id', 'full_name', 'email', 'phone'] }],
  });
  if (!customer) throw AppError.notFound('Customer not found.');

  const org = req.user.organization;
  const [sales, calls, followUps, notes, leads, activities, waMessages, products, employees, policies, documents] = await Promise.all([
    Sale.findAll({ where: { organization_id: req.tenantId, customer_id: customer.id }, include: [{ model: Product, as: 'product' }], order: [['created_at', 'DESC']] }),
    CallLog.findAll({ where: { organization_id: req.tenantId, customer_id: customer.id }, include: [{ model: User, as: 'user', attributes: ['full_name'] }], order: [['called_at', 'DESC']] }),
    FollowUp.findAll({ where: { organization_id: req.tenantId, customer_id: customer.id }, include: [{ model: User, as: 'assignee', attributes: ['full_name'] }], order: [['scheduled_at', 'DESC']] }),
    Note.findAll({ where: { organization_id: req.tenantId, entity_type: 'customer', entity_id: customer.id }, include: [{ model: User, as: 'author', attributes: ['full_name'] }], order: [['created_at', 'DESC']] }),
    Lead.findAll({ where: { organization_id: req.tenantId, customer_id: customer.id } }),
    ActivityLog.findAll({ where: { organization_id: req.tenantId, entity_type: 'customer', entity_id: customer.id }, include: [{ model: User, as: 'user', attributes: ['full_name'] }], order: [['created_at', 'DESC']], limit: 30 }),
    WhatsAppMessage.findAll({ where: { organization_id: req.tenantId, customer_id: customer.id }, order: [['created_at', 'DESC']], limit: 20 }),
    Product.findAll({ where: { organization_id: req.tenantId, is_active: true }, order: [['name', 'ASC']] }),
    User.findAll({ where: { organization_id: req.tenantId, status: 'active' }, attributes: ['id', 'full_name'] }),
    InsurancePolicy.findAll({ where: { organization_id: req.tenantId, customer_id: customer.id }, order: [['created_at', 'DESC']] }),
    Document.findAll({ where: { organization_id: req.tenantId, entity_type: 'customer', entity_id: customer.id }, include: [{ model: User, as: 'uploader', attributes: ['full_name'] }], order: [['created_at', 'DESC']] }),
  ]);

  const totalSpent = sales
    .filter((s) => ['paid', 'partial'].includes(s.payment_status))
    .reduce((acc, s) => acc + Number(s.final_amount || 0), 0);

  return res.render('customers/show', {
    title: `Customer: ${customer.full_name}`,
    customer, sales, calls, followUps, notes, leads, activities, waMessages, products, employees, policies, documents,
    totalSpent,
    telLink: buildTelLink(customer.phone),
    waLink: buildWhatsAppClickToChat(customer.phone, `Hello ${customer.full_name},`),
    formatDate, formatDateTime,
    formatCurrency: (v) => formatCurrency(v, org ? org.currency : 'INR', org ? org.currency_symbol : '₹'),
  });
}

async function store(req, res) {
  const phone = normalizePhone(req.body.phone);
  const existing = await Customer.findOne({ where: { organization_id: req.tenantId, phone } });
  if (existing) throw AppError.conflict(`A customer with phone ${phone} already exists (${existing.customer_code}).`);

  const customer = await Customer.create({
    ...req.body,
    phone,
    alternate_phone: req.body.alternate_phone ? normalizePhone(req.body.alternate_phone) : null,
    organization_id: req.tenantId,
    customer_code: codeFromPrefix('CU', `${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`),
    assigned_to: req.body.assigned_to || req.user.id,
    customer_since: req.body.customer_since || new Date().toISOString().slice(0, 10),
  });

  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: 'customer',
    entityId: customer.id,
    action: 'created',
    description: `Customer "${customer.full_name}" (${customer.customer_code}) added.`,
    ipAddress: req.ip,
  });

  if (req.originalUrl.startsWith('/api/')) return ApiResponse.created(res, customer, 'Customer created.');
  req.session.flash = { type: 'success', message: `Customer "${customer.full_name}" created.` };
  return res.redirect(`/customers/${customer.id}`);
}

async function update(req, res) {
  const customer = await Customer.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!customer) throw AppError.notFound('Customer not found.');
  const patch = { ...req.body };
  if (patch.phone) patch.phone = normalizePhone(patch.phone);
  await customer.update(patch);

  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: 'customer',
    entityId: customer.id,
    action: 'updated',
    description: `Customer "${customer.full_name}" updated.`,
    ipAddress: req.ip,
  });

  if (req.originalUrl.startsWith('/api/')) return ApiResponse.success(res, customer, 'Customer updated.');
  req.session.flash = { type: 'success', message: 'Customer updated.' };
  return res.redirect(`/customers/${customer.id}`);
}

async function addNote(req, res) {
  const customer = await Customer.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!customer) throw AppError.notFound('Customer not found.');
  await Note.create({
    organization_id: req.tenantId,
    entity_type: 'customer',
    entity_id: customer.id,
    user_id: req.user.id,
    content: req.body.content.trim(),
  });
  req.session.flash = { type: 'success', message: 'Note added.' };
  return res.redirect(`/customers/${customer.id}`);
}

async function exportCustomers(req, res) {
  const customers = await Customer.findAll({
    where: { organization_id: req.tenantId },
    include: [{ model: User, as: 'assignee', attributes: ['full_name'] }],
    order: [['created_at', 'DESC']],
    limit: 5000,
  });
  const cols = [
    { header: 'Customer ID', key: 'customer_code', width: 14 },
    { header: 'Full Name', key: 'full_name', width: 22 },
    { header: 'Phone', key: 'phone', width: 16 },
    { header: 'Email', key: 'email', width: 24 },
    { header: 'City', key: 'city', width: 14 },
    { header: 'State', key: 'state', width: 14 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Assigned To', value: (r) => (r.assignee ? r.assignee.full_name : ''), width: 20 },
    { header: 'Customer Since', key: 'customer_since', width: 14 },
  ];
  const fn = `customers-${new Date().toISOString().slice(0, 10)}`;
  if (req.query.format === 'xlsx') return sendExcel(res, fn, 'Customers', cols, customers);
  return sendCsv(res, fn, cols, customers);
}

module.exports = { index, show, store, update, addNote, exportCustomers };
