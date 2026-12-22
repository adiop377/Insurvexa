const { Op, fn, col, literal } = require('sequelize');
const {
  Lead,
  LeadStatus,
  LeadSource,
  Customer,
  User,
  Sale,
  CallLog,
  FollowUp,
  ActivityLog,
  TeamMember,
  InsurancePolicy,
  PolicyRenewal,
  PremiumPayment,
  Commission,
  InsuranceClaim,
} = require('../models');
const { getDayBoundsInTimezone, parseDateRange } = require('../utils/dates');

async function getTeamUserIds(teamId) {
  if (!teamId) return null;
  const members = await TeamMember.findAll({ where: { team_id: teamId }, attributes: ['user_id'], raw: true });
  return members.map((m) => m.user_id);
}

async function getDashboardData({ organizationId, timeZone = 'Asia/Kolkata', query = {}, visibleUserIds = null }) {
  const { start, end } = parseDateRange(query);
  const filterEmployee = query.employee_id || null;
  const filterTeam = query.team_id || null;

  let scopedUserIds = visibleUserIds;
  if (filterTeam) {
    const teamIds = await getTeamUserIds(filterTeam);
    scopedUserIds = scopedUserIds ? scopedUserIds.filter((id) => teamIds.includes(id)) : teamIds;
  }
  if (filterEmployee) {
    scopedUserIds = scopedUserIds ? (scopedUserIds.includes(filterEmployee) ? [filterEmployee] : []) : [filterEmployee];
  }

  const impossible = ['00000000-0000-0000-0000-000000000000'];
  const assigneeFilter = scopedUserIds !== null ? { assigned_to: { [Op.in]: scopedUserIds.length ? scopedUserIds : impossible } } : {};
  const userFilter = scopedUserIds !== null ? { user_id: { [Op.in]: scopedUserIds.length ? scopedUserIds : impossible } } : {};
  const advisorFilter = scopedUserIds !== null ? { advisor_id: { [Op.in]: scopedUserIds.length ? scopedUserIds : impossible } } : {};
  const dateFilter = (field) => {
    const cond = {};
    if (start) cond[Op.gte] = start;
    if (end) cond[Op.lte] = end;
    return Object.keys(cond).length ? { [field]: cond } : {};
  };

  const leadWhere = { organization_id: organizationId, ...assigneeFilter, ...dateFilter('created_at') };
  const saleWhere = { organization_id: organizationId, ...assigneeFilter, ...dateFilter('created_at') };
  const callWhere = { organization_id: organizationId, ...userFilter };
  const fuWhere = { organization_id: organizationId, ...assigneeFilter };

  const { start: todayStart, end: todayEnd, dateStr: todayStr } = getDayBoundsInTimezone(new Date(), timeZone);
  const now = new Date();
  const addDaysStr = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  const statuses = await LeadStatus.findAll({ where: { organization_id: organizationId }, raw: true });
  const newStatusIds = statuses.filter((s) => s.slug === 'new').map((s) => s.id);
  const wonStatusIds = statuses.filter((s) => s.is_won).map((s) => s.id);
  const lostStatusIds = statuses.filter((s) => s.is_lost).map((s) => s.id);
  const closedIds = [...wonStatusIds, ...lostStatusIds];

  const [
    totalLeads, newLeads, convertedLeads, lostLeads, activeLeads,
    totalCustomers, totalEmployees, totalSales, revenueRow,
    pendingFollowUps, overdueFollowUps, todayCalls, connectedCalls,
    recentActivities, upcomingFollowUps, todaysFollowUps, overdueFollowUpsList,
    latestLeads, recentSales,
    activePoliciesCount, pendingClaimsCount,
    upcomingRenewals7, upcomingRenewals15, upcomingRenewals30,
    pendingPremiumsList, commissionRows,
    allEmployees,
  ] = await Promise.all([
    Lead.count({ where: leadWhere }),
    newStatusIds.length ? Lead.count({ where: { ...leadWhere, status_id: { [Op.in]: newStatusIds } } }) : 0,
    wonStatusIds.length ? Lead.count({ where: { ...leadWhere, status_id: { [Op.in]: wonStatusIds } } }) : 0,
    lostStatusIds.length ? Lead.count({ where: { ...leadWhere, status_id: { [Op.in]: lostStatusIds } } }) : 0,
    closedIds.length ? Lead.count({ where: { ...leadWhere, status_id: { [Op.notIn]: closedIds } } }) : Lead.count({ where: leadWhere }),
    Customer.count({ where: { organization_id: organizationId, ...assigneeFilter } }),
    User.count({ where: { organization_id: organizationId, status: 'active' } }),
    Sale.count({ where: { ...saleWhere, payment_status: { [Op.notIn]: ['failed', 'refunded'] } } }),
    Sale.findOne({
      where: { ...saleWhere, payment_status: { [Op.in]: ['paid', 'partial'] } },
      attributes: [[fn('COALESCE', fn('SUM', col('final_amount')), 0), 'total']],
      raw: true,
    }),
    FollowUp.count({ where: { ...fuWhere, status: 'pending' } }),
    FollowUp.count({
      where: { ...fuWhere, [Op.or]: [{ status: 'overdue' }, { status: 'pending', scheduled_at: { [Op.lt]: now } }] },
    }),
    CallLog.count({ where: { ...callWhere, called_at: { [Op.between]: [todayStart, todayEnd] } } }),
    CallLog.count({ where: { ...callWhere, called_at: { [Op.between]: [todayStart, todayEnd] }, call_status: { [Op.in]: ['connected', 'completed'] } } }),
    ActivityLog.findAll({
      where: { organization_id: organizationId },
      include: [{ model: User, as: 'user', attributes: ['id', 'full_name'] }],
      order: [['created_at', 'DESC']],
      limit: 10,
    }),
    FollowUp.findAll({
      where: { ...fuWhere, status: { [Op.in]: ['pending', 'overdue'] } },
      include: [
        { model: Lead, as: 'lead', attributes: ['id', 'full_name', 'phone'] },
        { model: Customer, as: 'customer', attributes: ['id', 'full_name', 'phone'] },
        { model: User, as: 'assignee', attributes: ['id', 'full_name'] },
      ],
      order: [['scheduled_at', 'ASC']],
      limit: 6,
    }),
    FollowUp.findAll({
      where: { ...fuWhere, scheduled_at: { [Op.between]: [todayStart, todayEnd] } },
      include: [
        { model: Lead, as: 'lead', attributes: ['id', 'full_name', 'phone'] },
        { model: Customer, as: 'customer', attributes: ['id', 'full_name', 'phone'] },
        { model: User, as: 'assignee', attributes: ['id', 'full_name'] },
      ],
      order: [['scheduled_at', 'ASC']],
      limit: 10,
    }),
    FollowUp.findAll({
      where: { ...fuWhere, [Op.or]: [{ status: 'overdue' }, { status: 'pending', scheduled_at: { [Op.lt]: now } }] },
      include: [
        { model: Lead, as: 'lead', attributes: ['id', 'full_name', 'phone'] },
        { model: Customer, as: 'customer', attributes: ['id', 'full_name', 'phone'] },
        { model: User, as: 'assignee', attributes: ['id', 'full_name'] },
      ],
      order: [['scheduled_at', 'ASC']],
      limit: 10,
    }),
    Lead.findAll({
      where: leadWhere,
      include: [
        { model: LeadStatus, as: 'status', attributes: ['name', 'color'] },
        { model: User, as: 'assignee', attributes: ['full_name'] },
      ],
      order: [['created_at', 'DESC']],
      limit: 6,
    }),
    Sale.findAll({
      where: saleWhere,
      include: [
        { model: Customer, as: 'customer', attributes: ['full_name'] },
        { model: User, as: 'assignee', attributes: ['full_name'] },
      ],
      order: [['created_at', 'DESC']],
      limit: 6,
    }),
    InsurancePolicy.count({ where: { organization_id: organizationId, ...assigneeFilter, status: 'active' } }),
    InsuranceClaim.count({ where: { organization_id: organizationId, ...assigneeFilter, status: { [Op.in]: ['submitted', 'under_review', 'documents_required'] } } }),
    PolicyRenewal.findAll({
      where: { organization_id: organizationId, ...assigneeFilter, status: 'pending', due_date: { [Op.between]: [todayStr, addDaysStr(7)] } },
      include: [{ model: InsurancePolicy, as: 'policy', include: [{ model: Customer, as: 'customer', attributes: ['full_name', 'phone'] }] }, { model: User, as: 'advisor', attributes: ['full_name'] }],
      order: [['due_date', 'ASC']],
      limit: 8,
    }),
    PolicyRenewal.count({ where: { organization_id: organizationId, ...assigneeFilter, status: 'pending', due_date: { [Op.between]: [todayStr, addDaysStr(15)] } } }),
    PolicyRenewal.findAll({
      where: { organization_id: organizationId, ...assigneeFilter, status: 'pending', due_date: { [Op.between]: [todayStr, addDaysStr(30)] } },
      include: [{ model: InsurancePolicy, as: 'policy', include: [{ model: Customer, as: 'customer', attributes: ['full_name', 'phone'] }] }, { model: User, as: 'advisor', attributes: ['full_name'] }],
      order: [['due_date', 'ASC']],
      limit: 10,
    }),
    PremiumPayment.findAll({
      where: { organization_id: organizationId, status: { [Op.in]: ['pending', 'partially_paid', 'overdue'] } },
      include: [
        { model: InsurancePolicy, as: 'policy', attributes: ['id', 'policy_number', 'insurance_company'] },
        { model: Customer, as: 'customer', attributes: ['id', 'full_name', 'phone'] },
      ],
      order: [['due_date', 'ASC']],
      limit: 8,
    }),
    Commission.findAll({
      where: { organization_id: organizationId, ...advisorFilter },
      attributes: ['status', [fn('COALESCE', fn('SUM', col('commission_amount')), 0), 'total']],
      group: ['status'],
      raw: true,
    }),
    User.findAll({
      where: {
        organization_id: organizationId,
        status: 'active',
        ...(scopedUserIds !== null ? { id: { [Op.in]: scopedUserIds.length ? scopedUserIds : impossible } } : {}),
      },
      attributes: ['id', 'full_name', 'advisor_code', 'monthly_sales_target', 'monthly_premium_target', 'monthly_calls_target'],
      order: [['full_name', 'ASC']],
      limit: 12,
    }),
  ]);

  // Commission totals
  const commissionSummary = { earned: 0, pending: 0, paid: 0, approved: 0 };
  for (const r of commissionRows) {
    commissionSummary[r.status] = Number(r.total || 0);
  }
  commissionSummary.earned = commissionSummary.approved + commissionSummary.paid;

  // Leaderboard & Monthly Target Achievement (real DB queries!)
  const leaderboard = [];
  const targets = [];
  for (const emp of allEmployees) {
    const [calls, leads, conv, saleSumRow, monthSalesRow, monthPremRow, monthCalls] = await Promise.all([
      CallLog.count({ where: { organization_id: organizationId, user_id: emp.id, ...dateFilter('called_at') } }),
      Lead.count({ where: { organization_id: organizationId, assigned_to: emp.id, ...dateFilter('created_at') } }),
      Lead.count({ where: { organization_id: organizationId, assigned_to: emp.id, converted_at: { [Op.ne]: null }, ...dateFilter('created_at') } }),
      Sale.findOne({ where: { organization_id: organizationId, assigned_to: emp.id, payment_status: { [Op.in]: ['paid', 'partial'] }, ...dateFilter('created_at') }, attributes: [[fn('COALESCE', fn('SUM', col('final_amount')), 0), 'total']], raw: true }),
      Sale.findOne({ where: { organization_id: organizationId, assigned_to: emp.id, payment_status: { [Op.in]: ['paid', 'partial'] }, created_at: { [Op.gte]: monthStart } }, attributes: [[fn('COALESCE', fn('SUM', col('final_amount')), 0), 'total']], raw: true }),
      InsurancePolicy.findOne({ where: { organization_id: organizationId, assigned_to: emp.id, start_date: { [Op.gte]: monthStart.toISOString().slice(0, 10) } }, attributes: [[fn('COALESCE', fn('SUM', col('premium_amount')), 0), 'total']], raw: true }),
      CallLog.count({ where: { organization_id: organizationId, user_id: emp.id, called_at: { [Op.gte]: monthStart } } }),
    ]);

    const salesAmt = Number((saleSumRow && saleSumRow.total) || 0);
    leaderboard.push({
      id: emp.id,
      name: emp.full_name,
      calls,
      leads,
      converted: conv,
      sales: salesAmt,
      score: salesAmt + conv * 1000 + calls * 25 + leads * 10,
    });

    const salesTarget = Number(emp.monthly_sales_target || 0);
    const salesActual = Number((monthSalesRow && monthSalesRow.total) || 0);
    const premTarget = Number(emp.monthly_premium_target || 0);
    const premActual = Number((monthPremRow && monthPremRow.total) || 0);
    targets.push({
      id: emp.id,
      name: emp.full_name,
      salesTarget,
      salesActual,
      salesPct: salesTarget > 0 ? Math.min(100, Math.round((salesActual / salesTarget) * 100)) : 0,
      premTarget,
      premActual,
      premPct: premTarget > 0 ? Math.min(100, Math.round((premActual / premTarget) * 100)) : 0,
      callsTarget: Number(emp.monthly_calls_target || 0),
      callsActual: monthCalls,
    });
  }
  leaderboard.sort((a, b) => b.score - a.score);

  const totalRevenue = Number((revenueRow && revenueRow.total) || 0);
  const conversionRate = totalLeads > 0 ? Number(((convertedLeads / totalLeads) * 100).toFixed(1)) : 0;

  // Existing 7 charts
  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
  sixMonthsAgo.setDate(1);
  sixMonthsAgo.setHours(0, 0, 0, 0);

  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
  sevenDaysAgo.setHours(0, 0, 0, 0);

  const [monthlyRevRows, weeklySalesRows, leadStatusRows, leadSourceRows, empPerfRows, dailyCallsRows, followUpRows] = await Promise.all([
    Sale.findAll({
      where: { organization_id: organizationId, ...assigneeFilter, payment_status: { [Op.in]: ['paid', 'partial'] }, created_at: { [Op.gte]: sixMonthsAgo } },
      attributes: [[fn('TO_CHAR', col('created_at'), 'YYYY-MM'), 'month'], [fn('COALESCE', fn('SUM', col('final_amount')), 0), 'revenue']],
      group: [literal("TO_CHAR(\"Sale\".\"created_at\", 'YYYY-MM')")],
      order: [[literal('month'), 'ASC']],
      raw: true,
    }),
    Sale.findAll({
      where: { organization_id: organizationId, ...assigneeFilter, payment_status: { [Op.notIn]: ['failed', 'refunded'] }, created_at: { [Op.gte]: sevenDaysAgo } },
      attributes: [[fn('TO_CHAR', col('created_at'), 'YYYY-MM-DD'), 'day'], [fn('COUNT', col('id')), 'count']],
      group: [literal("TO_CHAR(\"Sale\".\"created_at\", 'YYYY-MM-DD')")],
      order: [[literal('day'), 'ASC']],
      raw: true,
    }),
    Lead.findAll({
      where: leadWhere,
      include: [{ model: LeadStatus, as: 'status', attributes: ['name', 'color'] }],
      attributes: ['status_id', [fn('COUNT', col('Lead.id')), 'count']],
      group: ['Lead.status_id', 'status.id', 'status.name', 'status.color'],
      raw: true, nest: true,
    }),
    Lead.findAll({
      where: leadWhere,
      include: [{ model: LeadSource, as: 'source', attributes: ['name'] }],
      attributes: ['source_id', [fn('COUNT', col('Lead.id')), 'count']],
      group: ['Lead.source_id', 'source.id', 'source.name'],
      raw: true, nest: true,
    }),
    Lead.findAll({
      where: { ...leadWhere, assigned_to: { [Op.ne]: null } },
      include: [{ model: User, as: 'assignee', attributes: ['full_name'] }],
      attributes: ['assigned_to', [fn('COUNT', col('Lead.id')), 'total_leads'], [fn('SUM', literal(`CASE WHEN "Lead"."converted_at" IS NOT NULL THEN 1 ELSE 0 END`)), 'converted']],
      group: ['Lead.assigned_to', 'assignee.id', 'assignee.full_name'],
      order: [[literal('converted'), 'DESC']],
      limit: 8, raw: true, nest: true,
    }),
    CallLog.findAll({
      where: { ...callWhere, called_at: { [Op.gte]: sevenDaysAgo } },
      attributes: [[fn('TO_CHAR', col('called_at'), 'YYYY-MM-DD'), 'day'], [fn('COUNT', col('id')), 'total'], [fn('SUM', literal(`CASE WHEN "call_status" IN ('connected','completed') THEN 1 ELSE 0 END`)), 'connected']],
      group: [literal("TO_CHAR(\"CallLog\".\"called_at\", 'YYYY-MM-DD')")],
      order: [[literal('day'), 'ASC']],
      raw: true,
    }),
    FollowUp.findAll({
      where: fuWhere,
      attributes: ['status', [fn('COUNT', col('id')), 'count']],
      group: ['status'],
      raw: true,
    }),
  ]);

  const monthLabels = [];
  const monthlyMap = Object.fromEntries(monthlyRevRows.map((r) => [r.month, Number(r.revenue)]));
  for (let i = 5; i >= 0; i--) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    monthLabels.push({ label: d.toLocaleString('en-IN', { month: 'short', year: '2-digit' }), value: monthlyMap[key] || 0 });
  }
  const salesMap = Object.fromEntries(weeklySalesRows.map((r) => [r.day, Number(r.count)]));
  const callsMap = Object.fromEntries(dailyCallsRows.map((r) => [r.day, { total: Number(r.total), connected: Number(r.connected) }]));
  const dayLabels = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    dayLabels.push({
      label: d.toLocaleString('en-IN', { weekday: 'short', day: 'numeric' }),
      sales: salesMap[key] || 0,
      callsTotal: callsMap[key] ? callsMap[key].total : 0,
      callsConnected: callsMap[key] ? callsMap[key].connected : 0,
    });
  }

  return {
    kpis: {
      totalLeads, newLeads, activeLeads, convertedLeads, lostLeads,
      totalCustomers, totalEmployees, totalSales, totalRevenue,
      pendingFollowUps, overdueFollowUps, todayCalls, connectedCalls, conversionRate,
      activePoliciesCount, pendingClaimsCount,
      renewalsDue7: upcomingRenewals7.length,
      renewalsDue15: upcomingRenewals15,
      renewalsDue30: upcomingRenewals30.length,
    },
    commissionSummary,
    charts: {
      monthlyRevenue: { labels: monthLabels.map((m) => m.label), data: monthLabels.map((m) => m.value) },
      weeklySales: { labels: dayLabels.map((d) => d.label), data: dayLabels.map((d) => d.sales) },
      leadConversion: { labels: leadStatusRows.map((r) => (r.status && r.status.name) || 'Unknown'), data: leadStatusRows.map((r) => Number(r.count)), colors: leadStatusRows.map((r) => (r.status && r.status.color) || '#6366f1') },
      leadSources: { labels: leadSourceRows.map((r) => (r.source && r.source.name) || 'Direct'), data: leadSourceRows.map((r) => Number(r.count)) },
      employeePerformance: { labels: empPerfRows.map((r) => (r.assignee && r.assignee.full_name) || 'Unassigned'), leads: empPerfRows.map((r) => Number(r.total_leads)), converted: empPerfRows.map((r) => Number(r.converted)) },
      dailyCalls: { labels: dayLabels.map((d) => d.label), total: dayLabels.map((d) => d.callsTotal), connected: dayLabels.map((d) => d.callsConnected) },
      followUpCompletion: { labels: followUpRows.map((r) => r.status), data: followUpRows.map((r) => Number(r.count)) },
    },
    recentActivities,
    upcomingFollowUps,
    todaysFollowUps,
    overdueFollowUpsList,
    latestLeads,
    recentSales,
    upcomingRenewals7,
    upcomingRenewals30,
    pendingPremiumsList,
    leaderboard,
    targets,
  };
}

module.exports = { getDashboardData };
