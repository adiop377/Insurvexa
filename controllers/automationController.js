const { AutomationRule, AutomationExecution, User, EmailTemplate, WhatsAppTemplate } = require('../models');
const { retryExecution } = require('../services/automationService');
const { isBullEnabled } = require('../config/queue');
const { formatDateTime } = require('../utils/dates');
const AppError = require('../utils/AppError');

const TRIGGERS = [
  { key: 'lead_created', label: 'Lead Created' },
  { key: 'lead_assigned', label: 'Lead Assigned' },
  { key: 'lead_status_changed', label: 'Lead Status Changed' },
  { key: 'follow_up_due', label: 'Follow-up Due' },
  { key: 'follow_up_overdue', label: 'Follow-up Overdue' },
  { key: 'lead_converted', label: 'Lead Converted' },
  { key: 'employee_created', label: 'Employee Created' },
  { key: 'sale_completed', label: 'Sale Completed' },
  { key: 'policy_renewal_due', label: 'Policy Renewal Approaching' },
  { key: 'premium_overdue', label: 'Premium Payment Overdue' },
  { key: 'commission_approved', label: 'Commission Approved' },
  { key: 'claim_status_changed', label: 'Claim Status Changed' },
];

const ACTIONS = [
  { key: 'assign_employee', label: 'Auto-assign Employee (Round-robin or specific)' },
  { key: 'create_follow_up', label: 'Create Follow-up' },
  { key: 'notify_user', label: 'Send In-app Notification (Assignee)' },
  { key: 'notify_manager', label: 'Notify Manager / Admin' },
  { key: 'send_email', label: 'Send Email Template (Requires SMTP)' },
  { key: 'send_whatsapp', label: 'Send WhatsApp Template (Requires Cloud API)' },
  { key: 'log_activity', label: 'Generate Activity Log' },
  { key: 'update_lead', label: 'Update Lead Priority' },
];

async function index(req, res) {
  const [rules, executions, employees, emailTemplates, waTemplates] = await Promise.all([
    AutomationRule.findAll({ where: { organization_id: req.tenantId }, order: [['created_at', 'DESC']] }),
    AutomationExecution.findAll({
      where: { organization_id: req.tenantId },
      include: [{ model: AutomationRule, as: 'rule', attributes: ['name'] }],
      order: [['created_at', 'DESC']],
      limit: 40,
    }),
    User.findAll({ where: { organization_id: req.tenantId, status: 'active' }, attributes: ['id', 'full_name'] }),
    EmailTemplate.findAll({ where: { organization_id: req.tenantId, is_active: true }, attributes: ['slug', 'name'] }),
    WhatsAppTemplate.findAll({ where: { organization_id: req.tenantId, is_active: true }, attributes: ['slug', 'name'] }),
  ]);

  return res.render('automation/index', {
    title: 'Automation Engine',
    rules,
    executions,
    triggers: TRIGGERS,
    actions: ACTIONS,
    employees,
    emailTemplates,
    waTemplates,
    queueMode: isBullEnabled() ? 'BullMQ + Redis' : 'Node-Cron + PostgreSQL Fallback',
    formatDateTime,
  });
}

async function store(req, res) {
  const { name, description, trigger_event, action_type, action_title, action_message, action_template, action_priority, action_delay_hours, action_user_id, cond_priority, cond_status } = req.body;
  if (!name || !trigger_event || !action_type) {
    throw AppError.badRequest('Rule name, trigger event, and action type are required.');
  }

  const conditions = {};
  if (cond_priority) conditions.priority = cond_priority;
  if (cond_status) conditions.status = cond_status;

  const action = { type: action_type };
  if (action_title) action.title = action_title;
  if (action_message) action.message = action_message;
  if (action_template) action.template_slug = action_template;
  if (action_priority) action.priority = action_priority;
  if (action_delay_hours) action.delay_hours = Number(action_delay_hours);
  if (action_user_id) action.user_id = action_user_id;
  if (action_type === 'log_activity') action.description = action_message || `Rule "${name}" executed.`;

  await AutomationRule.create({
    organization_id: req.tenantId,
    name: name.trim(),
    description: description || null,
    trigger_event,
    conditions,
    actions: [action],
    is_enabled: true,
    created_by: req.user.id,
  });

  req.session.flash = { type: 'success', message: `Automation rule "${name}" created.` };
  return res.redirect('/automation');
}

async function toggle(req, res) {
  const rule = await AutomationRule.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!rule) throw AppError.notFound('Rule not found.');
  await rule.update({ is_enabled: !rule.is_enabled });
  req.session.flash = { type: 'success', message: `Rule "${rule.name}" ${rule.is_enabled ? 'enabled' : 'disabled'}.` };
  return res.redirect('/automation');
}

async function destroy(req, res) {
  const rule = await AutomationRule.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!rule) throw AppError.notFound('Rule not found.');
  await rule.destroy();
  req.session.flash = { type: 'success', message: 'Automation rule deleted.' };
  return res.redirect('/automation');
}

async function retry(req, res) {
  const exec = await retryExecution(req.tenantId, req.params.id);
  if (!exec) throw AppError.notFound('Execution not found or not retryable.');
  req.session.flash = { type: 'success', message: `Execution retried — status: ${exec.status}.` };
  return res.redirect('/automation#history');
}

module.exports = { index, store, toggle, destroy, retry };
