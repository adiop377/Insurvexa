const cron = require('node-cron');
const { Op } = require('sequelize');
const {
  FollowUp,
  Lead,
  LeadStatus,
  Sale,
  Organization,
  User,
  ScheduledJobLock,
  PolicyRenewal,
  InsurancePolicy,
  PremiumPayment,
} = require('../models');
const { createNotification, notifyManagersAndAdmins } = require('../services/notificationService');
const { triggerAutomation, runRuleExecution } = require('../services/automationService');
const { getDayBoundsInTimezone, formatCurrency } = require('../utils/dates');
const { getRedisConnection, isBullEnabled } = require('../config/queue');
const env = require('../config/env');
const logger = require('../config/logger');

let scheduledTasks = [];
let bullWorker = null;

async function acquireJobLock(lockKey, jobName, organizationId = null, metadata = {}) {
  try {
    await ScheduledJobLock.create({ lock_key: lockKey, job_name: jobName, organization_id: organizationId, metadata });
    return true;
  } catch (err) {
    // Unique primary key violation means already processed
    if (err.name === 'SequelizeUniqueConstraintError') return false;
    logger.error('Failed to acquire job lock', { lockKey, error: err.message });
    return false;
  }
}

async function processFollowUpReminders() {
  const now = new Date();
  const soon = new Date(now.getTime() + 30 * 60 * 1000); // next 30 minutes

  // 1. Due soon reminders (prevent duplicate via reminder_sent_at + lock)
  const upcoming = await FollowUp.findAll({
    where: {
      status: 'pending',
      reminder_sent_at: null,
      scheduled_at: { [Op.between]: [now, soon] },
    },
    include: [{ model: Lead, as: 'lead', attributes: ['id', 'full_name', 'phone', 'email'] }],
    limit: 200,
  });

  for (const fu of upcoming) {
    const lockKey = `fu_due:${fu.id}:${fu.scheduled_at.toISOString().slice(0, 16)}`;
    if (!(await acquireJobLock(lockKey, 'follow_up_reminder', fu.organization_id))) continue;

    await createNotification({
      organizationId: fu.organization_id,
      userId: fu.assigned_to,
      type: 'follow_up_reminder',
      title: 'Upcoming Follow-up Reminder',
      message: `"${fu.title}" is scheduled soon${fu.lead ? ` for ${fu.lead.full_name}` : ''}.`,
      link: fu.lead_id ? `/leads/${fu.lead_id}` : '/follow-ups',
      entityType: 'follow_up',
      entityId: fu.id,
    });

    await fu.update({ reminder_sent_at: new Date() });

    await triggerAutomation(
      fu.organization_id,
      'follow_up_due',
      {
        entity_type: 'follow_up',
        entity_id: fu.id,
        follow_up_id: fu.id,
        lead_id: fu.lead_id,
        customer_id: fu.customer_id,
        assigned_to: fu.assigned_to,
        title: fu.title,
        name: fu.lead ? fu.lead.full_name : fu.title,
        phone: fu.lead ? fu.lead.phone : null,
        email: fu.lead ? fu.lead.email : null,
      },
      { idempotencySuffix: fu.scheduled_at.toISOString().slice(0, 16) }
    );
  }

  // 2. Mark overdue & notify employee + manager once
  const overdueList = await FollowUp.findAll({
    where: {
      status: { [Op.in]: ['pending', 'overdue'] },
      overdue_notified_at: null,
      scheduled_at: { [Op.lt]: now },
    },
    include: [
      { model: User, as: 'assignee', attributes: ['id', 'full_name', 'manager_id'] },
      { model: Lead, as: 'lead', attributes: ['id', 'full_name'] },
    ],
    limit: 200,
  });

  for (const fu of overdueList) {
    const lockKey = `fu_overdue:${fu.id}:${fu.scheduled_at.toISOString().slice(0, 16)}`;
    if (!(await acquireJobLock(lockKey, 'follow_up_overdue', fu.organization_id))) continue;

    await fu.update({ status: 'overdue', overdue_notified_at: new Date() });

    await createNotification({
      organizationId: fu.organization_id,
      userId: fu.assigned_to,
      type: 'follow_up_overdue',
      title: 'Overdue Follow-up',
      message: `Follow-up "${fu.title}" is now overdue.`,
      link: fu.lead_id ? `/leads/${fu.lead_id}` : '/follow-ups?filter=overdue',
      entityType: 'follow_up',
      entityId: fu.id,
    });

    await notifyManagersAndAdmins({
      organizationId: fu.organization_id,
      managerId: fu.assignee ? fu.assignee.manager_id : null,
      type: 'follow_up_overdue',
      title: 'Team Overdue Follow-up',
      message: `${fu.assignee ? fu.assignee.full_name : 'Employee'} has an overdue follow-up: "${fu.title}".`,
      link: '/follow-ups?filter=overdue',
      entityType: 'follow_up',
      entityId: fu.id,
    });

    await triggerAutomation(
      fu.organization_id,
      'follow_up_overdue',
      {
        entity_type: 'follow_up',
        entity_id: fu.id,
        lead_id: fu.lead_id,
        assigned_to: fu.assigned_to,
        title: fu.title,
        name: fu.lead ? fu.lead.full_name : fu.title,
      },
      { idempotencySuffix: 'overdue' }
    );
  }
}

async function processStaleLeads() {
  const days = env.jobs.staleLeadDays || 3;
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const dateKey = new Date().toISOString().slice(0, 10);

  const orgs = await Organization.findAll({ where: { status: 'active' }, attributes: ['id', 'settings'], raw: true });
  for (const org of orgs) {
    const lockKey = `stale_leads:${org.id}:${dateKey}`;
    if (!(await acquireJobLock(lockKey, 'stale_leads', org.id))) continue;

    const closedStatuses = await LeadStatus.findAll({
      where: { organization_id: org.id, [Op.or]: [{ is_won: true }, { is_lost: true }] },
      attributes: ['id'],
      raw: true,
    });
    const closedIds = closedStatuses.map((s) => s.id);

    const staleCount = await Lead.count({
      where: {
        organization_id: org.id,
        ...(closedIds.length ? { status_id: { [Op.notIn]: closedIds } } : {}),
        [Op.or]: [
          { last_contacted_at: null, created_at: { [Op.lt]: cutoff } },
          { last_contacted_at: { [Op.lt]: cutoff } },
        ],
      },
    });

    if (staleCount > 0) {
      await notifyManagersAndAdmins({
        organizationId: org.id,
        type: 'stale_leads_alert',
        title: 'Untouched Leads Alert',
        message: `${staleCount} active lead(s) have not been contacted in over ${days} days.`,
        link: '/leads',
      });
    }
  }
}

async function processDailySalesSummaries() {
  const orgs = await Organization.findAll({ where: { status: 'active' }, raw: true });
  for (const org of orgs) {
    const tz = org.timezone || env.defaultTimezone;
    const { dateStr, start, end } = getDayBoundsInTimezone(new Date(), tz);
    const lockKey = `daily_summary:${org.id}:${dateStr}`;
    if (!(await acquireJobLock(lockKey, 'daily_sales_summary', org.id))) continue;

    const [salesCount, newLeads, revenueRow] = await Promise.all([
      Sale.count({ where: { organization_id: org.id, created_at: { [Op.between]: [start, end] } } }),
      Lead.count({ where: { organization_id: org.id, created_at: { [Op.between]: [start, end] } } }),
      Sale.findOne({
        where: { organization_id: org.id, payment_status: { [Op.in]: ['paid', 'partial'] }, created_at: { [Op.between]: [start, end] } },
        attributes: [[Sale.sequelize.fn('COALESCE', Sale.sequelize.fn('SUM', Sale.sequelize.col('final_amount')), 0), 'total']],
        raw: true,
      }),
    ]);

    const rev = formatCurrency((revenueRow && revenueRow.total) || 0, org.currency, org.currency_symbol);
    await notifyManagersAndAdmins({
      organizationId: org.id,
      type: 'daily_summary',
      title: `Daily Summary (${dateStr})`,
      message: `${newLeads} new lead(s), ${salesCount} sale(s), ${rev} revenue recorded today.`,
      link: '/reports?type=sales_report',
    });
  }
}

async function processPolicyRenewalsAndPremiums() {
  const today = new Date().toISOString().slice(0, 10);
  const addDays = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
  };

  // 30 / 15 / 7-day renewal alerts with duplicate prevention
  const windows = [
    { days: 30, col: 'reminder_30_sent_at' },
    { days: 15, col: 'reminder_15_sent_at' },
    { days: 7, col: 'reminder_7_sent_at' },
  ];

  for (const w of windows) {
    const targetDate = addDays(w.days);
    const dueRenewals = await PolicyRenewal.findAll({
      where: {
        status: 'pending',
        [w.col]: null,
        due_date: { [Op.between]: [today, targetDate] },
      },
      include: [{ model: InsurancePolicy, as: 'policy', attributes: ['id', 'policy_number', 'customer_id', 'assigned_to'] }],
      limit: 150,
    });

    for (const r of dueRenewals) {
      const lockKey = `renewal_${w.days}d:${r.id}:${r.due_date}`;
      if (!(await acquireJobLock(lockKey, 'policy_renewal_reminder', r.organization_id))) continue;

      const assigneeId = r.assigned_to || (r.policy && r.policy.assigned_to);
      if (assigneeId) {
        await createNotification({
          organizationId: r.organization_id,
          userId: assigneeId,
          type: 'policy_renewal_due',
          title: `Policy Renewal Due (${w.days}d window)`,
          message: `Policy ${r.policy ? r.policy.policy_number : ''} is due for renewal on ${r.due_date}.`,
          link: `/policies/${r.policy_id}`,
          entityType: 'policy',
          entityId: r.policy_id,
        });

        await FollowUp.create({
          organization_id: r.organization_id,
          customer_id: r.policy ? r.policy.customer_id : null,
          assigned_to: assigneeId,
          title: `Renewal follow-up: ${r.policy ? r.policy.policy_number : 'Policy'} (${r.due_date})`,
          notes: `Auto-created for ${w.days}-day renewal reminder.`,
          scheduled_at: new Date(),
          priority: w.days <= 7 ? 'urgent' : w.days <= 15 ? 'high' : 'medium',
        });
      }

      await r.update({ [w.col]: new Date() });

      await triggerAutomation(
        r.organization_id,
        'policy_renewal_due',
        {
          entity_type: 'policy',
          entity_id: r.policy_id,
          assigned_to: assigneeId,
          policy_number: r.policy ? r.policy.policy_number : '',
          due_date: r.due_date,
        },
        { idempotencySuffix: `${w.days}d:${r.due_date}` }
      );
    }
  }

  // Mark overdue pending premiums & notify once
  const overduePremiums = await PremiumPayment.findAll({
    where: {
      status: { [Op.in]: ['pending', 'partially_paid'] },
      due_date: { [Op.lt]: today },
    },
    include: [{ model: InsurancePolicy, as: 'policy', attributes: ['id', 'policy_number', 'assigned_to'] }],
    limit: 150,
  });

  for (const pm of overduePremiums) {
    if (pm.status !== 'overdue') await pm.update({ status: 'overdue' });
    if (pm.overdue_notified_at) continue;
    const lockKey = `premium_overdue:${pm.id}:${pm.due_date}`;
    if (!(await acquireJobLock(lockKey, 'premium_overdue', pm.organization_id))) continue;

    await pm.update({ overdue_notified_at: new Date() });
    const assigneeId = pm.policy ? pm.policy.assigned_to : null;
    if (assigneeId) {
      await createNotification({
        organizationId: pm.organization_id,
        userId: assigneeId,
        type: 'premium_overdue',
        title: 'Overdue Premium Alert',
        message: `Premium ${pm.payment_code} for policy ${pm.policy ? pm.policy.policy_number : ''} is overdue (due ${pm.due_date}).`,
        link: `/premiums?status=overdue`,
        entityType: 'policy',
        entityId: pm.policy_id,
      });
    }
    await triggerAutomation(
      pm.organization_id,
      'premium_overdue',
      { entity_type: 'policy', entity_id: pm.policy_id, assigned_to: assigneeId, payment_code: pm.payment_code, due_date: pm.due_date },
      { idempotencySuffix: 'overdue' }
    );
  }
}

function startScheduler() {
  if (!env.jobs.enabled) {
    logger.info('Scheduler disabled by environment configuration');
    return;
  }

  // Optional BullMQ worker when Redis is active
  if (isBullEnabled()) {
    try {
      const { Worker } = require('bullmq');
      bullWorker = new Worker(
        'aradhya-crm-jobs',
        async (job) => {
          if (job.name === 'automation:execute') {
            await runRuleExecution(job.data.executionId);
          }
        },
        { connection: getRedisConnection(), concurrency: 5 }
      );
      bullWorker.on('failed', (job, err) => {
        logger.error('BullMQ job failed', { jobId: job && job.id, name: job && job.name, error: err.message });
      });
    } catch (err) {
      logger.warn('Could not start BullMQ worker', { error: err.message });
    }
  }

  scheduledTasks.push(
    cron.schedule(env.jobs.reminderCron, () => {
      processFollowUpReminders().catch((err) => logger.error('Follow-up reminder cron error', { error: err.message }));
    })
  );

  scheduledTasks.push(
    cron.schedule(env.jobs.staleLeadCron, () => {
      processStaleLeads().catch((err) => logger.error('Stale lead cron error', { error: err.message }));
    })
  );

  scheduledTasks.push(
    cron.schedule(env.jobs.dailySummaryCron, () => {
      processDailySalesSummaries().catch((err) => logger.error('Daily summary cron error', { error: err.message }));
    })
  );

  scheduledTasks.push(
    cron.schedule('0 8 * * *', () => {
      processPolicyRenewalsAndPremiums().catch((err) => logger.error('Renewal/premium cron error', { error: err.message }));
    })
  );

  logger.info('Background cron scheduler started', {
    reminderCron: env.jobs.reminderCron,
    staleLeadCron: env.jobs.staleLeadCron,
    dailySummaryCron: env.jobs.dailySummaryCron,
    queueMode: isBullEnabled() ? 'bullmq' : 'cron-db',
  });
}

async function stopScheduler() {
  for (const t of scheduledTasks) {
    t.stop();
  }
  scheduledTasks = [];
  if (bullWorker) {
    await bullWorker.close().catch(() => {});
    bullWorker = null;
  }
}

module.exports = {
  startScheduler,
  stopScheduler,
  processFollowUpReminders,
  processStaleLeads,
  processDailySalesSummaries,
  processPolicyRenewalsAndPremiums,
  acquireJobLock,
};
