const { Op } = require('sequelize');
const {
  sequelize,
  InsuranceClaim,
  ClaimStatusHistory,
  InsurancePolicy,
  Customer,
  User,
  Document,
  Note,
} = require('../models');
const { formatCurrency, formatDate, formatDateTime } = require('../utils/dates');
const { codeFromPrefix } = require('../utils/helpers');
const { resolveVisibleUserIds } = require('../middleware/tenantContext');
const { logActivity } = require('../services/auditService');
const { triggerAutomation } = require('../services/automationService');
const { createNotification } = require('../services/notificationService');
const AppError = require('../utils/AppError');

const CLAIM_STATUSES = ['submitted', 'under_review', 'documents_required', 'approved', 'rejected', 'settled'];

async function index(req, res) {
  const visibleUserIds = await resolveVisibleUserIds(req);
  const where = { organization_id: req.tenantId };
  if (visibleUserIds !== null) {
    where.assigned_to = { [Op.in]: visibleUserIds.length ? visibleUserIds : ['00000000-0000-0000-0000-000000000000'] };
  }
  if (req.query.status && CLAIM_STATUSES.includes(req.query.status)) where.status = req.query.status;
  if (req.query.search && req.query.search.trim()) {
    const t = `%${req.query.search.trim()}%`;
    where[Op.or] = [{ claim_ref: { [Op.iLike]: t } }, { claim_type: { [Op.iLike]: t } }];
  }

  const org = req.user.organization;
  const [claims, policies, employees, pendingCount] = await Promise.all([
    InsuranceClaim.findAll({
      where,
      include: [
        { model: Customer, as: 'customer', attributes: ['id', 'full_name', 'phone'] },
        { model: InsurancePolicy, as: 'policy', attributes: ['id', 'policy_number', 'insurance_company'] },
        { model: User, as: 'assignee', attributes: ['id', 'full_name'] },
      ],
      order: [['created_at', 'DESC']],
      limit: 200,
    }),
    InsurancePolicy.findAll({
      where: { organization_id: req.tenantId },
      include: [{ model: Customer, as: 'customer', attributes: ['full_name'] }],
      order: [['created_at', 'DESC']],
      limit: 200,
    }),
    User.findAll({ where: { organization_id: req.tenantId, status: 'active' }, attributes: ['id', 'full_name'] }),
    InsuranceClaim.count({
      where: { organization_id: req.tenantId, status: { [Op.in]: ['submitted', 'under_review', 'documents_required'] } },
    }),
  ]);

  return res.render('claims/index', {
    title: 'Claims Management',
    claims,
    policies,
    employees,
    statuses: CLAIM_STATUSES,
    pendingCount,
    filters: req.query,
    formatDate,
    formatCurrency: (v) => formatCurrency(v, org ? org.currency : 'INR', org ? org.currency_symbol : '₹'),
  });
}

async function show(req, res) {
  const claim = await InsuranceClaim.findOne({
    where: { id: req.params.id, organization_id: req.tenantId },
    include: [
      { model: Customer, as: 'customer' },
      { model: InsurancePolicy, as: 'policy' },
      { model: User, as: 'assignee', attributes: ['id', 'full_name', 'email'] },
    ],
  });
  if (!claim) throw AppError.notFound('Claim not found.');

  const org = req.user.organization;
  const [history, documents, notes] = await Promise.all([
    ClaimStatusHistory.findAll({
      where: { claim_id: claim.id },
      include: [{ model: User, as: 'user', attributes: ['full_name'] }],
      order: [['created_at', 'DESC']],
    }),
    Document.findAll({
      where: { organization_id: req.tenantId, entity_type: 'claim', entity_id: claim.id },
      include: [{ model: User, as: 'uploader', attributes: ['full_name'] }],
      order: [['created_at', 'DESC']],
    }),
    Note.findAll({
      where: { organization_id: req.tenantId, entity_type: 'sale', entity_id: claim.id }, // reuse notes table cleanly
      include: [{ model: User, as: 'author', attributes: ['full_name'] }],
      order: [['created_at', 'DESC']],
    }),
  ]);

  return res.render('claims/show', {
    title: `Claim: ${claim.claim_ref}`,
    claim,
    history,
    documents,
    notes,
    statuses: CLAIM_STATUSES,
    formatDate,
    formatDateTime,
    formatCurrency: (v) => formatCurrency(v, org ? org.currency : 'INR', org ? org.currency_symbol : '₹'),
  });
}

async function store(req, res) {
  const { policy_id, claim_ref, claim_type, claim_amount, submitted_date, assigned_to, description } = req.body;
  const policy = await InsurancePolicy.findOne({ where: { id: policy_id, organization_id: req.tenantId } });
  if (!policy) throw AppError.notFound('Policy not found.');

  const ref = (claim_ref && claim_ref.trim()) || codeFromPrefix('CLM', `${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`);

  const claim = await sequelize.transaction(async (t) => {
    const created = await InsuranceClaim.create(
      {
        organization_id: req.tenantId,
        claim_ref: ref,
        customer_id: policy.customer_id,
        policy_id: policy.id,
        assigned_to: assigned_to || policy.assigned_to || req.user.id,
        claim_type: claim_type || 'General',
        claim_amount: Number(claim_amount || 0),
        submitted_date: submitted_date || new Date().toISOString().slice(0, 10),
        status: 'submitted',
        description: description || null,
      },
      { transaction: t }
    );

    await ClaimStatusHistory.create(
      { claim_id: created.id, changed_by: req.user.id, from_status: null, to_status: 'submitted', remarks: 'Claim registered.' },
      { transaction: t }
    );

    await logActivity({
      organizationId: req.tenantId,
      userId: req.user.id,
      entityType: 'claim',
      entityId: created.id,
      action: 'created',
      description: `Claim ${created.claim_ref} registered against policy ${policy.policy_number}.`,
      newValues: { claim_ref: created.claim_ref, claim_amount: created.claim_amount, status: 'submitted' },
      ipAddress: req.ip,
      transaction: t,
    });

    return created;
  });

  req.session.flash = { type: 'success', message: `Claim ${claim.claim_ref} registered.` };
  return res.redirect(`/claims/${claim.id}`);
}

async function updateStatus(req, res) {
  const claim = await InsuranceClaim.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!claim) throw AppError.notFound('Claim not found.');

  const { status, approved_amount, settled_date, remarks } = req.body;
  if (!CLAIM_STATUSES.includes(status)) throw AppError.badRequest('Invalid claim status.');

  const fromStatus = claim.status;
  await sequelize.transaction(async (t) => {
    const patch = { status };
    if (approved_amount !== undefined && approved_amount !== '') patch.approved_amount = Number(approved_amount);
    if (status === 'settled') patch.settled_date = settled_date || new Date().toISOString().slice(0, 10);
    await claim.update(patch, { transaction: t });

    await ClaimStatusHistory.create(
      { claim_id: claim.id, changed_by: req.user.id, from_status: fromStatus, to_status: status, remarks: remarks || null },
      { transaction: t }
    );

    await logActivity({
      organizationId: req.tenantId,
      userId: req.user.id,
      entityType: 'claim',
      entityId: claim.id,
      action: 'status_changed',
      description: `Claim ${claim.claim_ref} status changed from ${fromStatus} to ${status}.`,
      oldValues: { status: fromStatus },
      newValues: { status, approved_amount: patch.approved_amount },
      ipAddress: req.ip,
      transaction: t,
    });
  });

  if (claim.assigned_to && claim.assigned_to !== req.user.id) {
    await createNotification({
      organizationId: req.tenantId,
      userId: claim.assigned_to,
      type: 'claim_status_changed',
      title: `Claim ${claim.claim_ref} Updated`,
      message: `Status changed to ${status.replace(/_/g, ' ')}.`,
      link: `/claims/${claim.id}`,
      entityType: 'claim',
      entityId: claim.id,
    });
  }

  await triggerAutomation(req.tenantId, 'claim_status_changed', {
    entity_type: 'claim',
    entity_id: claim.id,
    assigned_to: claim.assigned_to,
    claim_ref: claim.claim_ref,
    status,
  });

  req.session.flash = { type: 'success', message: `Claim status updated to ${status.replace(/_/g, ' ')}.` };
  return res.redirect(`/claims/${claim.id}`);
}

async function addNote(req, res) {
  const claim = await InsuranceClaim.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!claim) throw AppError.notFound('Claim not found.');
  await ClaimStatusHistory.create({
    claim_id: claim.id,
    changed_by: req.user.id,
    from_status: claim.status,
    to_status: claim.status,
    remarks: req.body.remarks || req.body.content,
  });
  req.session.flash = { type: 'success', message: 'Claim follow-up note added.' };
  return res.redirect(`/claims/${claim.id}`);
}

module.exports = { index, show, store, updateStatus, addNote, CLAIM_STATUSES };
