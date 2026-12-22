const { Op } = require('sequelize');
const {
  sequelize,
  Lead,
  LeadStatus,
  LeadAssignment,
  Customer,
  FollowUp,
  User,
} = require('../models');
const { normalizePhone } = require('../utils/phone');
const { codeFromPrefix } = require('../utils/helpers');
const { logActivity } = require('./auditService');
const { createNotification, broadcastDashboardUpdate } = require('./notificationService');
const { triggerAutomation } = require('./automationService');
const AppError = require('../utils/AppError');

async function findDuplicateLead(organizationId, { phone, email, excludeId = null }) {
  const cleanPhone = normalizePhone(phone);
  const orConditions = [];
  if (cleanPhone) orConditions.push({ phone: cleanPhone });
  if (email) orConditions.push({ email: String(email).toLowerCase().trim() });
  if (!orConditions.length) return null;

  const where = {
    organization_id: organizationId,
    [Op.or]: orConditions,
  };
  if (excludeId) where.id = { [Op.ne]: excludeId };

  return Lead.findOne({ where, include: [{ model: LeadStatus, as: 'status', attributes: ['name'] }] });
}

async function getDefaultStatusId(organizationId) {
  let status = await LeadStatus.findOne({ where: { organization_id: organizationId, is_default: true } });
  if (!status) {
    status = await LeadStatus.findOne({ where: { organization_id: organizationId }, order: [['sort_order', 'ASC']] });
  }
  return status ? status.id : null;
}

async function createLead({ organizationId, data, actorId, ipAddress = null, skipDuplicateCheck = false }) {
  const phone = normalizePhone(data.phone);
  if (!skipDuplicateCheck) {
    const dup = await findDuplicateLead(organizationId, { phone, email: data.email });
    if (dup) {
      throw AppError.conflict(
        `Duplicate lead detected: "${dup.full_name}" (${dup.lead_code}) already uses this phone/email.`,
        'DUPLICATE_LEAD'
      );
    }
  }

  const statusId = data.status_id || (await getDefaultStatusId(organizationId));
  if (!statusId) throw AppError.badRequest('No lead statuses are configured for this organization.');

  const lead = await sequelize.transaction(async (t) => {
    const created = await Lead.create(
      {
        organization_id: organizationId,
        lead_code: codeFromPrefix('LD', `${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`),
        full_name: data.full_name,
        phone,
        alternate_phone: data.alternate_phone ? normalizePhone(data.alternate_phone) : null,
        email: data.email || null,
        address: data.address || null,
        city: data.city || null,
        state: data.state || null,
        source_id: data.source_id || null,
        product_id: data.product_id || null,
        interested_in: data.interested_in || null,
        status_id: statusId,
        assigned_to: data.assigned_to || null,
        created_by: actorId || null,
        priority: data.priority || 'medium',
        estimated_value: Number(data.estimated_value || 0),
        next_follow_up_at: data.next_follow_up_at ? new Date(data.next_follow_up_at) : null,
        notes: data.notes || null,
        whatsapp_opt_in: data.whatsapp_opt_in !== false,
      },
      { transaction: t }
    );

    if (created.assigned_to) {
      await LeadAssignment.create(
        {
          organization_id: organizationId,
          lead_id: created.id,
          assigned_from: null,
          assigned_to: created.assigned_to,
          assigned_by: actorId || null,
          reason: 'Initial assignment',
        },
        { transaction: t }
      );
    }

    if (created.next_follow_up_at && (created.assigned_to || actorId)) {
      await FollowUp.create(
        {
          organization_id: organizationId,
          lead_id: created.id,
          assigned_to: created.assigned_to || actorId,
          created_by: actorId || null,
          title: `Follow up with ${created.full_name}`,
          notes: 'Scheduled during lead creation.',
          scheduled_at: created.next_follow_up_at,
          priority: created.priority,
        },
        { transaction: t }
      );
    }

    await logActivity({
      organizationId,
      userId: actorId,
      entityType: 'lead',
      entityId: created.id,
      action: 'created',
      description: `Lead "${created.full_name}" (${created.lead_code}) created.`,
      ipAddress,
      transaction: t,
    });

    return created;
  });

  // Dispatch automation & notifications outside transaction
  const context = {
    entity_type: 'lead',
    entity_id: lead.id,
    lead_id: lead.id,
    name: lead.full_name,
    phone: lead.phone,
    email: lead.email,
    assigned_to: lead.assigned_to,
    priority: lead.priority,
    whatsapp_opt_in: lead.whatsapp_opt_in,
  };
  await triggerAutomation(organizationId, 'lead_created', context);

  if (lead.assigned_to) {
    if (lead.assigned_to !== actorId) {
      await createNotification({
        organizationId,
        userId: lead.assigned_to,
        type: 'lead_assigned',
        title: 'New Lead Assigned',
        message: `${lead.full_name} (${lead.phone}) has been assigned to you.`,
        link: `/leads/${lead.id}`,
        entityType: 'lead',
        entityId: lead.id,
      });
    }
    await triggerAutomation(organizationId, 'lead_assigned', context);
  }

  broadcastDashboardUpdate(organizationId, { event: 'lead_created' });
  return lead;
}

async function convertLeadToCustomer({ organizationId, leadId, actorId, ipAddress = null }) {
  const result = await sequelize.transaction(async (t) => {
    const lead = await Lead.findOne({
      where: { id: leadId, organization_id: organizationId },
      include: [{ model: LeadStatus, as: 'status' }],
      transaction: t,
    });
    if (!lead) throw AppError.notFound('Lead not found');

    const wonStatus = await LeadStatus.findOne({
      where: { organization_id: organizationId, is_won: true },
      transaction: t,
    });

    const cleanPhone = normalizePhone(lead.phone);
    // Prevent duplicate customer creation by matching phone within organization
    let customer = lead.customer_id
      ? await Customer.findOne({ where: { id: lead.customer_id, organization_id: organizationId }, transaction: t })
      : null;

    let customerCreated = false;
    if (!customer) {
      customer = await Customer.findOne({
        where: { organization_id: organizationId, phone: cleanPhone },
        transaction: t,
      });
    }

    if (!customer) {
      customer = await Customer.create(
        {
          organization_id: organizationId,
          customer_code: codeFromPrefix('CU', `${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`),
          full_name: lead.full_name,
          phone: cleanPhone,
          alternate_phone: lead.alternate_phone,
          email: lead.email,
          address: lead.address,
          city: lead.city,
          state: lead.state,
          assigned_to: lead.assigned_to || actorId || null,
          status: 'active',
          customer_since: new Date().toISOString().slice(0, 10),
          whatsapp_opt_in: lead.whatsapp_opt_in,
          notes: lead.notes,
        },
        { transaction: t }
      );
      customerCreated = true;
    }

    await lead.update(
      {
        customer_id: customer.id,
        status_id: wonStatus ? wonStatus.id : lead.status_id,
        converted_at: lead.converted_at || new Date(),
      },
      { transaction: t }
    );

    await logActivity({
      organizationId,
      userId: actorId,
      entityType: 'lead',
      entityId: lead.id,
      action: 'converted',
      description: customerCreated
        ? `Lead "${lead.full_name}" converted to new customer ${customer.customer_code}.`
        : `Lead "${lead.full_name}" linked to existing customer ${customer.customer_code}.`,
      ipAddress,
      transaction: t,
    });

    return { lead, customer, customerCreated };
  });

  await triggerAutomation(organizationId, 'lead_converted', {
    entity_type: 'lead',
    entity_id: result.lead.id,
    lead_id: result.lead.id,
    customer_id: result.customer.id,
    assigned_to: result.lead.assigned_to,
    name: result.lead.full_name,
    phone: result.lead.phone,
    email: result.lead.email,
    whatsapp_opt_in: result.lead.whatsapp_opt_in,
  });

  broadcastDashboardUpdate(organizationId, { event: 'lead_converted' });
  return result;
}

async function assignLeads({ organizationId, leadIds, assigneeId, actorId, reason = 'Manual assignment' }) {
  const assignee = await User.findOne({ where: { id: assigneeId, organization_id: organizationId, status: 'active' } });
  if (!assignee) throw AppError.notFound('Target employee not found or inactive.');

  const updated = await sequelize.transaction(async (t) => {
    const leads = await Lead.findAll({
      where: { id: { [Op.in]: leadIds }, organization_id: organizationId },
      transaction: t,
    });
    for (const lead of leads) {
      const prev = lead.assigned_to;
      await lead.update({ assigned_to: assignee.id }, { transaction: t });
      await LeadAssignment.create(
        {
          organization_id: organizationId,
          lead_id: lead.id,
          assigned_from: prev,
          assigned_to: assignee.id,
          assigned_by: actorId,
          reason,
        },
        { transaction: t }
      );
      await logActivity({
        organizationId,
        userId: actorId,
        entityType: 'lead',
        entityId: lead.id,
        action: 'assigned',
        description: `Lead "${lead.full_name}" assigned to ${assignee.full_name}.`,
        transaction: t,
      });
    }
    return leads;
  });

  if (updated.length > 0 && assignee.id !== actorId) {
    await createNotification({
      organizationId,
      userId: assignee.id,
      type: 'lead_assigned',
      title: updated.length === 1 ? 'New Lead Assigned' : `${updated.length} Leads Assigned`,
      message: updated.length === 1
        ? `${updated[0].full_name} has been assigned to you.`
        : `${updated.length} lead(s) have been assigned to you.`,
      link: updated.length === 1 ? `/leads/${updated[0].id}` : '/leads',
    });
  }

  for (const lead of updated) {
    await triggerAutomation(organizationId, 'lead_assigned', {
      entity_type: 'lead',
      entity_id: lead.id,
      lead_id: lead.id,
      name: lead.full_name,
      phone: lead.phone,
      email: lead.email,
      assigned_to: assignee.id,
    });
  }

  return updated.length;
}

module.exports = { findDuplicateLead, getDefaultStatusId, createLead, convertLeadToCustomer, assignLeads };
