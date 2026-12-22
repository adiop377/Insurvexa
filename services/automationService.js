const { Op } = require('sequelize');
const {
  AutomationRule,
  AutomationExecution,
  User,
  Lead,
  FollowUp,
  Organization,
  Role,
} = require('../models');
const { createNotification, notifyManagersAndAdmins } = require('./notificationService');
const { logActivity } = require('./auditService');
const { sendTemplateEmail } = require('./emailService');
const { sendCloudApiMessage } = require('./whatsappService');
const { interpolateTemplate } = require('../utils/helpers');
const { getQueue } = require('../config/queue');
const logger = require('../config/logger');

function matchesConditions(conditions = {}, context = {}) {
  if (!conditions || typeof conditions !== 'object' || Object.keys(conditions).length === 0) {
    return true;
  }

  for (const [key, expected] of Object.entries(conditions)) {
    if (expected === undefined || expected === null || expected === '') continue;
    const actual = context[key];
    if (Array.isArray(expected)) {
      if (!expected.includes(actual)) return false;
    } else if (String(actual).toLowerCase() !== String(expected).toLowerCase()) {
      return false;
    }
  }
  return true;
}

async function resolveAssigneeForAutoAssign(organizationId, action) {
  if (action.user_id) {
    const u = await User.findOne({ where: { id: action.user_id, organization_id: organizationId, status: 'active' } });
    if (u) return u.id;
  }
  // Default round-robin: employee with fewest open leads
  const agents = await User.findAll({
    where: { organization_id: organizationId, status: 'active' },
    include: [{ model: Role, as: 'role', where: { slug: ['employee', 'manager'] }, attributes: [] }],
    attributes: ['id'],
    raw: true,
  });
  if (!agents.length) return null;

  let bestId = agents[0].id;
  let minCount = Infinity;
  for (const a of agents) {
    const count = await Lead.count({ where: { organization_id: organizationId, assigned_to: a.id, converted_at: null } });
    if (count < minCount) {
      minCount = count;
      bestId = a.id;
    }
  }
  return bestId;
}

async function executeSingleAction(rule, action, context) {
  const orgId = rule.organization_id;
  const org = await Organization.findByPk(orgId, { attributes: ['name', 'timezone'] });
  const vars = {
    organization_name: org ? org.name : 'INSURVEXA',
    ...context,
  };

  switch (action.type) {
    case 'assign_employee': {
      if (!context.lead_id) return { skipped: true, reason: 'No lead_id in context' };
      const assigneeId = await resolveAssigneeForAutoAssign(orgId, action);
      if (!assigneeId) return { skipped: true, reason: 'No active employee found' };
      await Lead.update({ assigned_to: assigneeId }, { where: { id: context.lead_id, organization_id: orgId } });
      await createNotification({
        organizationId: orgId,
        userId: assigneeId,
        type: 'lead_assigned',
        title: 'Lead Auto-Assigned',
        message: interpolateTemplate('Lead {{name}} has been assigned to you by automation.', vars),
        link: `/leads/${context.lead_id}`,
        entityType: 'lead',
        entityId: context.lead_id,
      });
      return { ok: true, assigned_to: assigneeId };
    }

    case 'create_follow_up': {
      const assignedTo = action.user_id || context.assigned_to || context.user_id;
      if (!assignedTo) return { skipped: true, reason: 'No assignee for follow-up' };
      const hoursDelay = Number(action.delay_hours || 24);
      const scheduledAt = new Date(Date.now() + hoursDelay * 60 * 60 * 1000);
      const fu = await FollowUp.create({
        organization_id: orgId,
        lead_id: context.lead_id || null,
        customer_id: context.customer_id || null,
        assigned_to: assignedTo,
        title: interpolateTemplate(action.title || 'Follow up with {{name}}', vars),
        notes: interpolateTemplate(action.notes || 'Created automatically by rule: ' + rule.name, vars),
        scheduled_at: scheduledAt,
        timezone: (org && org.timezone) || 'Asia/Kolkata',
        priority: action.priority || 'medium',
      });
      return { ok: true, follow_up_id: fu.id };
    }

    case 'notify_user': {
      const targetUserId = action.user_id || context.assigned_to || context.user_id;
      if (!targetUserId) return { skipped: true, reason: 'No target user' };
      await createNotification({
        organizationId: orgId,
        userId: targetUserId,
        type: rule.trigger_event,
        title: interpolateTemplate(action.title || rule.name, vars),
        message: interpolateTemplate(action.message || 'Automation triggered for {{name}}', vars),
        link: context.link || (context.lead_id ? `/leads/${context.lead_id}` : '/dashboard'),
        entityType: context.entity_type || null,
        entityId: context.entity_id || null,
      });
      return { ok: true, user_id: targetUserId };
    }

    case 'notify_manager': {
      let managerId = null;
      if (context.assigned_to) {
        const emp = await User.findByPk(context.assigned_to, { attributes: ['manager_id'], raw: true });
        managerId = emp ? emp.manager_id : null;
      }
      await notifyManagersAndAdmins({
        organizationId: orgId,
        managerId,
        type: rule.trigger_event,
        title: interpolateTemplate(action.title || rule.name, vars),
        message: interpolateTemplate(action.message || 'Automation alert triggered.', vars),
        link: context.link || (context.lead_id ? `/leads/${context.lead_id}` : '/dashboard'),
        entityType: context.entity_type || null,
        entityId: context.entity_id || null,
      });
      return { ok: true, manager_id: managerId };
    }

    case 'send_email': {
      if (!context.email) return { skipped: true, reason: 'No recipient email in context' };
      return sendTemplateEmail({
        organizationId: orgId,
        templateSlug: action.template_slug || 'welcome_lead',
        to: context.email,
        variables: vars,
        leadId: context.lead_id || null,
        customerId: context.customer_id || null,
      });
    }

    case 'send_whatsapp': {
      if (!context.phone) return { skipped: true, reason: 'No phone number in context' };
      return sendCloudApiMessage({
        organizationId: orgId,
        phone: context.phone,
        templateSlug: action.template_slug || 'welcome_message',
        variables: vars,
        leadId: context.lead_id || null,
        customerId: context.customer_id || null,
        hasConsent: context.whatsapp_opt_in !== false,
      });
    }

    case 'log_activity': {
      await logActivity({
        organizationId: orgId,
        entityType: context.entity_type || 'automation',
        entityId: context.entity_id || rule.id,
        action: `automation:${rule.trigger_event}`,
        description: interpolateTemplate(action.description || `Automation rule "${rule.name}" executed.`, vars),
        metadata: { rule_id: rule.id, trigger_event: rule.trigger_event },
      });
      return { ok: true };
    }

    case 'update_lead': {
      if (!context.lead_id) return { skipped: true, reason: 'No lead_id' };
      const allowedFields = {};
      if (['low', 'medium', 'high', 'urgent'].includes(action.priority)) allowedFields.priority = action.priority;
      if (action.status_id) allowedFields.status_id = action.status_id;
      if (!Object.keys(allowedFields).length) return { skipped: true, reason: 'No valid update fields' };
      await Lead.update(allowedFields, { where: { id: context.lead_id, organization_id: orgId } });
      return { ok: true, updated: allowedFields };
    }

    default:
      return { skipped: true, reason: `Unknown action type: ${action.type}` };
  }
}

async function runRuleExecution(executionId) {
  const exec = await AutomationExecution.findByPk(executionId, {
    include: [{ model: AutomationRule, as: 'rule' }],
  });
  if (!exec || !exec.rule || !exec.rule.is_enabled) {
    if (exec) await exec.update({ status: 'skipped', executed_at: new Date() });
    return;
  }

  const rule = exec.rule;
  const context = (exec.result && exec.result.context) || {};
  await exec.update({ status: 'running', attempts: exec.attempts + 1 });

  const actionResults = [];
  let hasError = false;
  let lastError = null;

  for (const action of Array.isArray(rule.actions) ? rule.actions : []) {
    try {
      const res = await executeSingleAction(rule, action, context);
      actionResults.push({ type: action.type, ...res });
    } catch (err) {
      hasError = true;
      lastError = err.message;
      actionResults.push({ type: action.type, ok: false, error: err.message });
      logger.error('Automation action error', { ruleId: rule.id, action: action.type, error: err.message });
    }
  }

  await exec.update({
    status: hasError ? 'failed' : 'completed',
    result: { context, actions: actionResults },
    error_message: lastError,
    executed_at: new Date(),
  });

  await rule.update({
    execution_count: (rule.execution_count || 0) + 1,
    last_executed_at: new Date(),
  });

  if (hasError) {
    await notifyManagersAndAdmins({
      organizationId: rule.organization_id,
      type: 'automation_failed',
      title: 'Automation Execution Failed',
      message: `Rule "${rule.name}" failed: ${lastError}`,
      link: '/automation',
      entityType: 'automation_rule',
      entityId: rule.id,
    });
  }
}

async function triggerAutomation(organizationId, triggerEvent, context = {}, { idempotencySuffix = null } = {}) {
  if (!organizationId || !triggerEvent) return [];

  const rules = await AutomationRule.findAll({
    where: {
      organization_id: organizationId,
      trigger_event: triggerEvent,
      is_enabled: true,
    },
  });

  if (!rules.length) return [];

  const queue = getQueue();
  const created = [];

  for (const rule of rules) {
    if (!matchesConditions(rule.conditions, context)) continue;

    const idempotencyKey = idempotencySuffix
      ? `${rule.id}:${triggerEvent}:${context.entity_id || 'na'}:${idempotencySuffix}`
      : null;

    if (idempotencyKey) {
      const existing = await AutomationExecution.findOne({ where: { idempotency_key: idempotencyKey } });
      if (existing) continue;
    }

    const exec = await AutomationExecution.create({
      organization_id: organizationId,
      rule_id: rule.id,
      trigger_event: triggerEvent,
      entity_type: context.entity_type || null,
      entity_id: context.entity_id || null,
      idempotency_key: idempotencyKey,
      status: 'pending',
      result: { context },
    });
    created.push(exec);

    if (queue) {
      await queue.add(
        'automation:execute',
        { executionId: exec.id },
        { attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: 200 }
      );
    } else {
      // Execute asynchronously inside current Node process when Redis is not configured
      setImmediate(() => {
        runRuleExecution(exec.id).catch((err) => {
          logger.error('Async automation execution failed', { executionId: exec.id, error: err.message });
        });
      });
    }
  }

  return created;
}

async function retryExecution(organizationId, executionId) {
  const exec = await AutomationExecution.findOne({
    where: { id: executionId, organization_id: organizationId, status: { [Op.in]: ['failed', 'skipped'] } },
  });
  if (!exec) return null;
  await runRuleExecution(exec.id);
  return exec.reload();
}

module.exports = {
  matchesConditions,
  executeSingleAction,
  runRuleExecution,
  triggerAutomation,
  retryExecution,
};
