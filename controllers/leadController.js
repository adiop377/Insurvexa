const fs = require('fs');
const { Op } = require('sequelize');
const {
  Lead,
  LeadStatus,
  LeadSource,
  LeadAssignment,
  Product,
  User,
  Customer,
  CallLog,
  FollowUp,
  Note,
  ActivityLog,
  WhatsAppTemplate,
  WhatsAppMessage,
  EmailTemplate,
} = require('../models');
const { createLead, convertLeadToCustomer, assignLeads, findDuplicateLead } = require('../services/leadService');
const { parsePagination } = require('../utils/pagination');
const { normalizePhone, buildTelLink, buildWhatsAppClickToChat } = require('../utils/phone');
const { logActivity } = require('../services/auditService');
const { triggerAutomation } = require('../services/automationService');
const { resolveVisibleUserIds } = require('../middleware/tenantContext');
const { sendCsv, sendExcel, parseImportFile } = require('../services/exportService');
const { formatDateTime, formatDate, parseDateRange } = require('../utils/dates');
const ApiResponse = require('../utils/ApiResponse');
const AppError = require('../utils/AppError');

async function buildLeadFilter(req) {
  const visibleUserIds = await resolveVisibleUserIds(req);
  const where = { organization_id: req.tenantId };
  const q = req.query;

  if (visibleUserIds !== null) {
    where.assigned_to = { [Op.in]: visibleUserIds.length ? visibleUserIds : ['00000000-0000-0000-0000-000000000000'] };
  }
  if (q.status_id) where.status_id = q.status_id;
  if (q.source_id) where.source_id = q.source_id;
  if (q.priority) where.priority = q.priority;
  if (q.assigned_to) {
    where.assigned_to = q.assigned_to === 'unassigned' ? null : q.assigned_to;
  }
  const { start, end } = parseDateRange(q);
  if (start || end) {
    where.created_at = {};
    if (start) where.created_at[Op.gte] = start;
    if (end) where.created_at[Op.lte] = end;
  }
  if (q.search && q.search.trim()) {
    const term = `%${q.search.trim()}%`;
    where[Op.or] = [
      { full_name: { [Op.iLike]: term } },
      { phone: { [Op.iLike]: term } },
      { email: { [Op.iLike]: term } },
      { lead_code: { [Op.iLike]: term } },
      { city: { [Op.iLike]: term } },
    ];
  }
  return where;
}

async function loadLeadMeta(organizationId) {
  const [statuses, sources, products, employees] = await Promise.all([
    LeadStatus.findAll({ where: { organization_id: organizationId, is_active: true }, order: [['sort_order', 'ASC']] }),
    LeadSource.findAll({ where: { organization_id: organizationId, is_active: true }, order: [['name', 'ASC']] }),
    Product.findAll({ where: { organization_id: organizationId, is_active: true }, order: [['name', 'ASC']] }),
    User.findAll({ where: { organization_id: organizationId, status: 'active' }, attributes: ['id', 'full_name'], order: [['full_name', 'ASC']] }),
  ]);
  return { statuses, sources, products, employees };
}

async function index(req, res) {
  const { page, limit, offset } = parsePagination(req.query, { page: 1, limit: 20, maxLimit: 100 });
  const where = await buildLeadFilter(req);
  const [{ rows: leads, count: total }, meta] = await Promise.all([
    Lead.findAndCountAll({
      where,
      include: [
        { model: LeadStatus, as: 'status' },
        { model: LeadSource, as: 'source' },
        { model: User, as: 'assignee', attributes: ['id', 'full_name'] },
        { model: Product, as: 'product', attributes: ['id', 'name'] },
      ],
      order: [['created_at', 'DESC']],
      limit,
      offset,
    }),
    loadLeadMeta(req.tenantId),
  ]);

  return res.render('leads/index', {
    title: 'Leads',
    leads,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    filters: req.query,
    ...meta,
    formatDate,
    buildTelLink,
    buildWhatsAppClickToChat,
  });
}

async function kanban(req, res) {
  const where = await buildLeadFilter(req);
  const [leads, meta] = await Promise.all([
    Lead.findAll({
      where,
      include: [
        { model: LeadStatus, as: 'status' },
        { model: User, as: 'assignee', attributes: ['id', 'full_name'] },
        { model: LeadSource, as: 'source', attributes: ['name'] },
      ],
      order: [['updated_at', 'DESC']],
      limit: 300,
    }),
    loadLeadMeta(req.tenantId),
  ]);

  const grouped = {};
  for (const s of meta.statuses) grouped[s.id] = [];
  for (const l of leads) {
    if (grouped[l.status_id]) grouped[l.status_id].push(l);
  }

  return res.render('leads/kanban', {
    title: 'Lead Pipeline (Kanban)',
    grouped,
    filters: req.query,
    ...meta,
    buildTelLink,
  });
}

async function show(req, res) {
  const visibleUserIds = await resolveVisibleUserIds(req);
  const lead = await Lead.findOne({
    where: { id: req.params.id, organization_id: req.tenantId },
    include: [
      { model: LeadStatus, as: 'status' },
      { model: LeadSource, as: 'source' },
      { model: Product, as: 'product' },
      { model: User, as: 'assignee', attributes: ['id', 'full_name', 'email', 'phone'] },
      { model: User, as: 'creator', attributes: ['id', 'full_name'] },
      { model: Customer, as: 'customer' },
    ],
  });

  if (!lead) throw AppError.notFound('Lead not found.');
  if (visibleUserIds !== null && !visibleUserIds.includes(lead.assigned_to)) {
    throw AppError.forbidden('You do not have access to this lead.');
  }

  const [meta, calls, followUps, notes, activities, assignments, waTemplates, waMessages, emailTemplates] = await Promise.all([
    loadLeadMeta(req.tenantId),
    CallLog.findAll({
      where: { organization_id: req.tenantId, lead_id: lead.id },
      include: [{ model: User, as: 'user', attributes: ['full_name'] }],
      order: [['called_at', 'DESC']],
    }),
    FollowUp.findAll({
      where: { organization_id: req.tenantId, lead_id: lead.id },
      include: [{ model: User, as: 'assignee', attributes: ['full_name'] }],
      order: [['scheduled_at', 'ASC']],
    }),
    Note.findAll({
      where: { organization_id: req.tenantId, entity_type: 'lead', entity_id: lead.id },
      include: [{ model: User, as: 'author', attributes: ['full_name'] }],
      order: [['is_pinned', 'DESC'], ['created_at', 'DESC']],
    }),
    ActivityLog.findAll({
      where: { organization_id: req.tenantId, entity_type: 'lead', entity_id: lead.id },
      include: [{ model: User, as: 'user', attributes: ['full_name'] }],
      order: [['created_at', 'DESC']],
      limit: 50,
    }),
    LeadAssignment.findAll({
      where: { organization_id: req.tenantId, lead_id: lead.id },
      include: [
        { model: User, as: 'previousAssignee', attributes: ['full_name'] },
        { model: User, as: 'newAssignee', attributes: ['full_name'] },
        { model: User, as: 'assigner', attributes: ['full_name'] },
      ],
      order: [['created_at', 'DESC']],
    }),
    WhatsAppTemplate.findAll({ where: { organization_id: req.tenantId, is_active: true }, order: [['name', 'ASC']] }),
    WhatsAppMessage.findAll({ where: { organization_id: req.tenantId, lead_id: lead.id }, order: [['created_at', 'DESC']], limit: 20 }),
    EmailTemplate.findAll({ where: { organization_id: req.tenantId, is_active: true }, order: [['name', 'ASC']] }),
  ]);

  return res.render('leads/show', {
    title: `Lead: ${lead.full_name}`,
    lead,
    ...meta,
    calls,
    followUps,
    notes,
    activities,
    assignments,
    waTemplates,
    waMessages,
    emailTemplates,
    telLink: buildTelLink(lead.phone),
    waLink: buildWhatsAppClickToChat(lead.phone, `Hello ${lead.full_name}, thank you for contacting ${req.user.organization ? req.user.organization.name : 'us'}!`),
    formatDateTime,
  });
}

async function store(req, res) {
  const data = { ...req.body };
  if (req.userRole === 'employee' && !data.assigned_to) {
    data.assigned_to = req.user.id;
  }
  const lead = await createLead({
    organizationId: req.tenantId,
    data,
    actorId: req.user.id,
    ipAddress: req.ip,
  });
  if (req.originalUrl.startsWith('/api/')) {
    return ApiResponse.created(res, lead, 'Lead created successfully.');
  }
  req.session.flash = { type: 'success', message: `Lead "${lead.full_name}" (${lead.lead_code}) created.` };
  return res.redirect(`/leads/${lead.id}`);
}

async function update(req, res) {
  const visibleUserIds = await resolveVisibleUserIds(req);
  const lead = await Lead.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!lead) throw AppError.notFound('Lead not found.');
  if (visibleUserIds !== null && !visibleUserIds.includes(lead.assigned_to)) {
    throw AppError.forbidden('You do not have permission to edit this lead.');
  }

  const patch = { ...req.body };
  if (patch.phone) patch.phone = normalizePhone(patch.phone);
  if (patch.alternate_phone) patch.alternate_phone = normalizePhone(patch.alternate_phone);

  const prevStatusId = lead.status_id;
  const prevAssignee = lead.assigned_to;

  await lead.update(patch);

  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: 'lead',
    entityId: lead.id,
    action: 'updated',
    description: `Lead "${lead.full_name}" updated.`,
    ipAddress: req.ip,
  });

  if (patch.status_id && patch.status_id !== prevStatusId) {
    const newStatus = await LeadStatus.findByPk(patch.status_id);
    await triggerAutomation(req.tenantId, 'lead_status_changed', {
      entity_type: 'lead',
      entity_id: lead.id,
      lead_id: lead.id,
      name: lead.full_name,
      phone: lead.phone,
      email: lead.email,
      status: newStatus ? newStatus.slug : '',
      assigned_to: lead.assigned_to,
    });
  }

  if (patch.assigned_to && patch.assigned_to !== prevAssignee) {
    await LeadAssignment.create({
      organization_id: req.tenantId,
      lead_id: lead.id,
      assigned_from: prevAssignee,
      assigned_to: patch.assigned_to,
      assigned_by: req.user.id,
      reason: 'Reassigned via lead update',
    });
  }

  if (req.originalUrl.startsWith('/api/')) {
    return ApiResponse.success(res, lead, 'Lead updated.');
  }
  req.session.flash = { type: 'success', message: 'Lead updated successfully.' };
  return res.redirect(`/leads/${lead.id}`);
}

async function updateStatus(req, res) {
  const lead = await Lead.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!lead) throw AppError.notFound('Lead not found.');
  const visibleUserIds = await resolveVisibleUserIds(req);
  if (visibleUserIds !== null && !visibleUserIds.includes(lead.assigned_to)) {
    throw AppError.forbidden('You do not have access to this lead.');
  }
  const status = await LeadStatus.findOne({ where: { id: req.body.status_id, organization_id: req.tenantId } });
  if (!status) throw AppError.badRequest('Invalid lead status.');

  await lead.update({ status_id: status.id });
  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: 'lead',
    entityId: lead.id,
    action: 'status_changed',
    description: `Lead status changed to "${status.name}".`,
    ipAddress: req.ip,
  });
  await triggerAutomation(req.tenantId, 'lead_status_changed', {
    entity_type: 'lead',
    entity_id: lead.id,
    lead_id: lead.id,
    name: lead.full_name,
    phone: lead.phone,
    email: lead.email,
    status: status.slug,
    assigned_to: lead.assigned_to,
  });

  if (status.is_won) {
    await convertLeadToCustomer({ organizationId: req.tenantId, leadId: lead.id, actorId: req.user.id, ipAddress: req.ip });
  }

  return ApiResponse.success(res, { id: lead.id, status_id: status.id, status_name: status.name }, 'Lead status updated.');
}

async function destroy(req, res) {
  const lead = await Lead.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!lead) throw AppError.notFound('Lead not found.');
  await lead.destroy();
  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: 'lead',
    entityId: lead.id,
    action: 'deleted',
    description: `Lead "${lead.full_name}" (${lead.lead_code}) deleted.`,
    ipAddress: req.ip,
  });
  if (req.originalUrl.startsWith('/api/')) {
    return ApiResponse.success(res, null, 'Lead deleted.');
  }
  req.session.flash = { type: 'success', message: 'Lead deleted successfully.' };
  return res.redirect('/leads');
}

async function convert(req, res) {
  const result = await convertLeadToCustomer({
    organizationId: req.tenantId,
    leadId: req.params.id,
    actorId: req.user.id,
    ipAddress: req.ip,
  });
  if (req.originalUrl.startsWith('/api/')) {
    return ApiResponse.success(res, result, result.customerCreated ? 'Lead converted to new customer.' : 'Lead linked to existing customer.');
  }
  req.session.flash = {
    type: 'success',
    message: result.customerCreated
      ? `Converted to new customer (${result.customer.customer_code}).`
      : `Linked to existing customer (${result.customer.customer_code}) without creating duplicate.`,
  };
  return res.redirect(`/customers/${result.customer.id}`);
}

async function bulkAssign(req, res) {
  const rawIds = req.body.lead_ids;
  const leadIds = Array.isArray(rawIds) ? rawIds : String(rawIds || '').split(',').filter(Boolean);
  const assigneeId = req.body.assigned_to;
  if (!leadIds.length || !assigneeId) {
    throw AppError.badRequest('Select at least one lead and an employee to assign.');
  }
  const count = await assignLeads({
    organizationId: req.tenantId,
    leadIds,
    assigneeId,
    actorId: req.user.id,
    reason: req.body.reason || 'Bulk assignment',
  });
  if (req.originalUrl.startsWith('/api/')) {
    return ApiResponse.success(res, { count }, `${count} lead(s) assigned.`);
  }
  req.session.flash = { type: 'success', message: `${count} lead(s) assigned successfully.` };
  return res.redirect('/leads');
}

async function addNote(req, res) {
  const lead = await Lead.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!lead) throw AppError.notFound('Lead not found.');
  const note = await Note.create({
    organization_id: req.tenantId,
    entity_type: 'lead',
    entity_id: lead.id,
    user_id: req.user.id,
    content: req.body.content.trim(),
    is_pinned: Boolean(req.body.is_pinned),
  });
  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: 'lead',
    entityId: lead.id,
    action: 'note_added',
    description: 'Added a note to lead.',
  });
  if (req.originalUrl.startsWith('/api/')) return ApiResponse.created(res, note, 'Note added.');
  req.session.flash = { type: 'success', message: 'Note added.' };
  return res.redirect(`/leads/${lead.id}`);
}

async function importLeads(req, res) {
  if (!req.file) throw AppError.badRequest('Please upload a CSV or Excel (.xlsx) file.');
  const filePath = req.file.path;
  let imported = 0;
  let skippedDuplicates = 0;
  let errors = 0;

  try {
    const records = await parseImportFile(filePath);
    const sources = await LeadSource.findAll({ where: { organization_id: req.tenantId }, raw: true });
    const sourceByName = Object.fromEntries(sources.map((s) => [s.name.toLowerCase(), s.id]));

    for (const row of records) {
      const full_name = row.name || row.full_name || row.customer_name;
      const phone = row.phone || row.mobile || row.mobile_number;
      if (!full_name || !phone) {
        errors++;
        continue;
      }
      const dup = await findDuplicateLead(req.tenantId, { phone, email: row.email });
      if (dup) {
        skippedDuplicates++;
        continue;
      }
      try {
        await createLead({
          organizationId: req.tenantId,
          actorId: req.user.id,
          skipDuplicateCheck: true,
          data: {
            full_name,
            phone,
            alternate_phone: row.alternate_phone || row.alt_phone || null,
            email: row.email || null,
            address: row.address || null,
            city: row.city || null,
            state: row.state || null,
            interested_in: row.product || row.interested_in || null,
            source_id: row.source ? (sourceByName[row.source.toLowerCase()] || null) : null,
            priority: ['low', 'medium', 'high', 'urgent'].includes((row.priority || '').toLowerCase())
              ? row.priority.toLowerCase()
              : 'medium',
            notes: row.notes || null,
            assigned_to: req.body.assigned_to || null,
          },
        });
        imported++;
      } catch (_) {
        errors++;
      }
    }
  } finally {
    fs.unlink(filePath, () => {});
  }

  req.session.flash = {
    type: 'success',
    message: `Import complete: ${imported} imported, ${skippedDuplicates} duplicate(s) skipped, ${errors} error(s).`,
  };
  return res.redirect('/leads');
}

async function exportLeads(req, res) {
  const where = await buildLeadFilter(req);
  const leads = await Lead.findAll({
    where,
    include: [
      { model: LeadStatus, as: 'status', attributes: ['name'] },
      { model: LeadSource, as: 'source', attributes: ['name'] },
      { model: User, as: 'assignee', attributes: ['full_name'] },
    ],
    order: [['created_at', 'DESC']],
    limit: 5000,
  });

  const columns = [
    { header: 'Lead ID', key: 'lead_code', width: 14 },
    { header: 'Name', key: 'full_name', width: 24 },
    { header: 'Phone', key: 'phone', width: 16 },
    { header: 'Alternate Phone', key: 'alternate_phone', width: 16 },
    { header: 'Email', key: 'email', width: 24 },
    { header: 'City', key: 'city', width: 14 },
    { header: 'State', key: 'state', width: 14 },
    { header: 'Source', value: (r) => (r.source ? r.source.name : ''), width: 16 },
    { header: 'Status', value: (r) => (r.status ? r.status.name : ''), width: 16 },
    { header: 'Priority', key: 'priority', width: 12 },
    { header: 'Assigned To', value: (r) => (r.assignee ? r.assignee.full_name : ''), width: 20 },
    { header: 'Created', value: (r) => (r.created_at ? new Date(r.created_at).toISOString().slice(0, 10) : ''), width: 14 },
  ];

  const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';
  const filename = `leads-export-${new Date().toISOString().slice(0, 10)}`;
  if (format === 'xlsx') return sendExcel(res, filename, 'Leads', columns, leads);
  return sendCsv(res, filename, columns, leads);
}

async function apiList(req, res) {
  const { page, limit } = parsePagination(req.query);
  const where = await buildLeadFilter(req);
  const { rows, count } = await Lead.findAndCountAll({
    where,
    include: [
      { model: LeadStatus, as: 'status', attributes: ['id', 'name', 'color'] },
      { model: LeadSource, as: 'source', attributes: ['id', 'name'] },
      { model: User, as: 'assignee', attributes: ['id', 'full_name'] },
    ],
    order: [['created_at', 'DESC']],
    limit,
    offset: (page - 1) * limit,
  });
  return ApiResponse.paginated(res, { items: rows, total: count, page, limit });
}

module.exports = {
  index, kanban, show, store, update, updateStatus, destroy, convert,
  bulkAssign, addNote, importLeads, exportLeads, apiList,
};
