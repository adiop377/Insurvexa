const { Op, fn, col, literal } = require('sequelize');
const {
  Lead,
  LeadStatus,
  LeadSource,
  Sale,
  CallLog,
  FollowUp,
  User,
  Team,
  TeamMember,
  Customer,
  InsurancePolicy,
  PolicyRenewal,
  PremiumPayment,
  Commission,
  InsuranceClaim,
  Attendance,
} = require('../models');
const { parseDateRange, formatDuration } = require('../utils/dates');

const REPORT_TYPES = [
  { key: 'lead_generation', label: 'Lead Generation' },
  { key: 'lead_conversion', label: 'Lead Conversion' },
  { key: 'employee_performance', label: 'Employee Performance' },
  { key: 'team_performance', label: 'Team Performance' },
  { key: 'call_activity', label: 'Call Activity' },
  { key: 'follow_up_performance', label: 'Follow-up Performance' },
  { key: 'sales_report', label: 'Sales Report' },
  { key: 'revenue_report', label: 'Revenue Report' },
  { key: 'lost_leads', label: 'Lost Lead Report' },
  { key: 'lead_sources', label: 'Lead Source Report' },
  { key: 'policy_sales', label: 'Insurance Policy Sales' },
  { key: 'policy_renewals', label: 'Policy Renewal Report' },
  { key: 'premium_collection', label: 'Premium Collection Report' },
  { key: 'pending_payments', label: 'Pending Payments Report' },
  { key: 'commission_report', label: 'Commission Report' },
  { key: 'advisor_recruitment', label: 'Advisor Recruitment Report' },
  { key: 'claims_report', label: 'Claims Report' },
  { key: 'attendance_report', label: 'Attendance Report' },
];

async function generateReport({ organizationId, type = 'lead_generation', filters = {}, visibleUserIds = null }) {
  const { start, end } = parseDateRange(filters);
  let scopedUserIds = visibleUserIds;

  if (filters.team_id) {
    const members = await TeamMember.findAll({ where: { team_id: filters.team_id }, attributes: ['user_id'], raw: true });
    const teamIds = members.map((m) => m.user_id);
    scopedUserIds = scopedUserIds ? scopedUserIds.filter((id) => teamIds.includes(id)) : teamIds;
  }
  if (filters.employee_id) {
    scopedUserIds = scopedUserIds
      ? (scopedUserIds.includes(filters.employee_id) ? [filters.employee_id] : [])
      : [filters.employee_id];
  }

  const impossibleId = ['00000000-0000-0000-0000-000000000000'];
  const assignedScope = scopedUserIds !== null ? { assigned_to: { [Op.in]: scopedUserIds.length ? scopedUserIds : impossibleId } } : {};
  const userScope = scopedUserIds !== null ? { user_id: { [Op.in]: scopedUserIds.length ? scopedUserIds : impossibleId } } : {};

  const dateCond = (field) => {
    const c = {};
    if (start) c[Op.gte] = start;
    if (end) c[Op.lte] = end;
    return Object.keys(c).length ? { [field]: c } : {};
  };

  const baseLeadWhere = {
    organization_id: organizationId,
    ...assignedScope,
    ...dateCond('created_at'),
    ...(filters.source_id ? { source_id: filters.source_id } : {}),
    ...(filters.status_id ? { status_id: filters.status_id } : {}),
  };

  switch (type) {
    case 'lead_generation': {
      const leads = await Lead.findAll({
        where: baseLeadWhere,
        include: [
          { model: LeadStatus, as: 'status', attributes: ['name'] },
          { model: LeadSource, as: 'source', attributes: ['name'] },
          { model: User, as: 'assignee', attributes: ['full_name'] },
        ],
        order: [['created_at', 'DESC']],
        limit: 500,
      });
      const rows = leads.map((l) => ({
        lead_code: l.lead_code,
        full_name: l.full_name,
        phone: l.phone,
        source: l.source ? l.source.name : '-',
        status: l.status ? l.status.name : '-',
        assignee: l.assignee ? l.assignee.full_name : 'Unassigned',
        priority: l.priority,
        created_at: l.created_at ? new Date(l.created_at).toISOString().slice(0, 10) : '',
      }));
      return {
        title: 'Lead Generation Report',
        columns: [
          { header: 'Lead ID', key: 'lead_code', width: 14 },
          { header: 'Name', key: 'full_name', width: 22 },
          { header: 'Phone', key: 'phone', width: 16 },
          { header: 'Source', key: 'source', width: 16 },
          { header: 'Status', key: 'status', width: 16 },
          { header: 'Assigned To', key: 'assignee', width: 20 },
          { header: 'Priority', key: 'priority', width: 12 },
          { header: 'Created', key: 'created_at', width: 14 },
        ],
        rows,
        chart: {
          type: 'bar',
          labels: [...new Set(rows.map((r) => r.status))],
          data: [...new Set(rows.map((r) => r.status))].map((s) => rows.filter((r) => r.status === s).length),
          label: 'Leads by Status',
        },
      };
    }

    case 'lead_conversion':
    case 'lead_sources': {
      const groupByStatus = type === 'lead_conversion';
      const data = await Lead.findAll({
        where: baseLeadWhere,
        include: [
          groupByStatus
            ? { model: LeadStatus, as: 'status', attributes: ['name'] }
            : { model: LeadSource, as: 'source', attributes: ['name'] },
        ],
        attributes: [
          groupByStatus ? 'status_id' : 'source_id',
          [fn('COUNT', col('Lead.id')), 'total'],
          [fn('SUM', literal(`CASE WHEN "Lead"."converted_at" IS NOT NULL THEN 1 ELSE 0 END`)), 'converted'],
        ],
        group: groupByStatus ? ['Lead.status_id', 'status.id', 'status.name'] : ['Lead.source_id', 'source.id', 'source.name'],
        raw: true,
        nest: true,
      });
      const rows = data.map((d) => {
        const total = Number(d.total || 0);
        const converted = Number(d.converted || 0);
        return {
          group: groupByStatus ? (d.status && d.status.name) || 'Unknown' : (d.source && d.source.name) || 'Direct',
          total,
          converted,
          rate: total > 0 ? `${((converted / total) * 100).toFixed(1)}%` : '0%',
        };
      });
      return {
        title: groupByStatus ? 'Lead Conversion Report' : 'Lead Source Report',
        columns: [
          { header: groupByStatus ? 'Status' : 'Source', key: 'group', width: 24 },
          { header: 'Total Leads', key: 'total', width: 14 },
          { header: 'Converted', key: 'converted', width: 14 },
          { header: 'Conversion %', key: 'rate', width: 16 },
        ],
        rows,
        chart: {
          type: groupByStatus ? 'doughnut' : 'bar',
          labels: rows.map((r) => r.group),
          data: rows.map((r) => r.total),
          label: 'Leads',
        },
      };
    }

    case 'employee_performance': {
      const users = await User.findAll({
        where: {
          organization_id: organizationId,
          ...(scopedUserIds !== null ? { id: { [Op.in]: scopedUserIds.length ? scopedUserIds : impossibleId } } : {}),
        },
        attributes: ['id', 'full_name', 'employee_code', 'department'],
        raw: true,
      });
      const rows = [];
      for (const u of users) {
        const [totalLeads, converted, calls, connected, revenueRow] = await Promise.all([
          Lead.count({ where: { organization_id: organizationId, assigned_to: u.id, ...dateCond('created_at') } }),
          Lead.count({ where: { organization_id: organizationId, assigned_to: u.id, converted_at: { [Op.ne]: null }, ...dateCond('created_at') } }),
          CallLog.count({ where: { organization_id: organizationId, user_id: u.id, ...dateCond('called_at') } }),
          CallLog.count({ where: { organization_id: organizationId, user_id: u.id, call_status: { [Op.in]: ['connected', 'completed'] }, ...dateCond('called_at') } }),
          Sale.findOne({
            where: { organization_id: organizationId, assigned_to: u.id, payment_status: { [Op.in]: ['paid', 'partial'] }, ...dateCond('created_at') },
            attributes: [[fn('COALESCE', fn('SUM', col('final_amount')), 0), 'total']],
            raw: true,
          }),
        ]);
        rows.push({
          employee: u.full_name,
          code: u.employee_code || '-',
          totalLeads,
          converted,
          rate: totalLeads > 0 ? `${((converted / totalLeads) * 100).toFixed(1)}%` : '0%',
          calls,
          connected,
          revenue: Number((revenueRow && revenueRow.total) || 0).toFixed(2),
        });
      }
      return {
        title: 'Employee Performance Report',
        columns: [
          { header: 'Employee', key: 'employee', width: 22 },
          { header: 'Code', key: 'code', width: 12 },
          { header: 'Leads', key: 'totalLeads', width: 10 },
          { header: 'Converted', key: 'converted', width: 12 },
          { header: 'Conv %', key: 'rate', width: 10 },
          { header: 'Calls', key: 'calls', width: 10 },
          { header: 'Connected', key: 'connected', width: 12 },
          { header: 'Revenue', key: 'revenue', width: 16 },
        ],
        rows,
        chart: {
          type: 'bar',
          labels: rows.map((r) => r.employee),
          data: rows.map((r) => Number(r.revenue)),
          label: 'Revenue',
        },
      };
    }

    case 'team_performance': {
      const teams = await Team.findAll({
        where: { organization_id: organizationId },
        include: [{ model: User, as: 'members', attributes: ['id'], through: { attributes: [] } }],
      });
      const rows = [];
      for (const t of teams) {
        const memberIds = t.members.map((m) => m.id);
        if (!memberIds.length) {
          rows.push({ team: t.name, members: 0, leads: 0, converted: 0, revenue: '0.00' });
          continue;
        }
        const [leads, converted, rev] = await Promise.all([
          Lead.count({ where: { organization_id: organizationId, assigned_to: { [Op.in]: memberIds }, ...dateCond('created_at') } }),
          Lead.count({ where: { organization_id: organizationId, assigned_to: { [Op.in]: memberIds }, converted_at: { [Op.ne]: null }, ...dateCond('created_at') } }),
          Sale.findOne({
            where: { organization_id: organizationId, assigned_to: { [Op.in]: memberIds }, payment_status: { [Op.in]: ['paid', 'partial'] }, ...dateCond('created_at') },
            attributes: [[fn('COALESCE', fn('SUM', col('final_amount')), 0), 'total']],
            raw: true,
          }),
        ]);
        rows.push({
          team: t.name,
          members: memberIds.length,
          leads,
          converted,
          revenue: Number((rev && rev.total) || 0).toFixed(2),
        });
      }
      return {
        title: 'Team Performance Report',
        columns: [
          { header: 'Team', key: 'team', width: 24 },
          { header: 'Members', key: 'members', width: 12 },
          { header: 'Leads', key: 'leads', width: 12 },
          { header: 'Converted', key: 'converted', width: 12 },
          { header: 'Revenue', key: 'revenue', width: 16 },
        ],
        rows,
        chart: {
          type: 'bar',
          labels: rows.map((r) => r.team),
          data: rows.map((r) => Number(r.revenue)),
          label: 'Team Revenue',
        },
      };
    }

    case 'call_activity': {
      const logs = await CallLog.findAll({
        where: { organization_id: organizationId, ...userScope, ...dateCond('called_at') },
        include: [
          { model: User, as: 'user', attributes: ['full_name'] },
          { model: Lead, as: 'lead', attributes: ['full_name'] },
        ],
        order: [['called_at', 'DESC']],
        limit: 500,
      });
      const rows = logs.map((c) => ({
        call_code: c.call_code,
        employee: c.user ? c.user.full_name : '-',
        lead: c.lead ? c.lead.full_name : '-',
        phone: c.phone_number,
        type: c.call_type,
        status: c.call_status,
        duration: formatDuration(c.duration_seconds),
        called_at: new Date(c.called_at).toLocaleString('en-IN'),
      }));
      const statusCounts = {};
      rows.forEach((r) => { statusCounts[r.status] = (statusCounts[r.status] || 0) + 1; });
      return {
        title: 'Call Activity Report',
        columns: [
          { header: 'Call ID', key: 'call_code', width: 14 },
          { header: 'Employee', key: 'employee', width: 20 },
          { header: 'Lead', key: 'lead', width: 20 },
          { header: 'Phone', key: 'phone', width: 16 },
          { header: 'Type', key: 'type', width: 12 },
          { header: 'Status', key: 'status', width: 14 },
          { header: 'Duration', key: 'duration', width: 12 },
          { header: 'Date/Time', key: 'called_at', width: 20 },
        ],
        rows,
        chart: { type: 'doughnut', labels: Object.keys(statusCounts), data: Object.values(statusCounts), label: 'Calls' },
      };
    }

    case 'follow_up_performance': {
      const fus = await FollowUp.findAll({
        where: { organization_id: organizationId, ...assignedScope, ...dateCond('scheduled_at') },
        include: [
          { model: User, as: 'assignee', attributes: ['full_name'] },
          { model: Lead, as: 'lead', attributes: ['full_name'] },
        ],
        order: [['scheduled_at', 'DESC']],
        limit: 500,
      });
      const rows = fus.map((f) => ({
        title: f.title,
        lead: f.lead ? f.lead.full_name : '-',
        assignee: f.assignee ? f.assignee.full_name : '-',
        priority: f.priority,
        status: f.status,
        scheduled_at: new Date(f.scheduled_at).toLocaleString('en-IN'),
      }));
      const statusCounts = {};
      rows.forEach((r) => { statusCounts[r.status] = (statusCounts[r.status] || 0) + 1; });
      return {
        title: 'Follow-up Performance Report',
        columns: [
          { header: 'Title', key: 'title', width: 26 },
          { header: 'Lead', key: 'lead', width: 20 },
          { header: 'Assigned To', key: 'assignee', width: 20 },
          { header: 'Priority', key: 'priority', width: 12 },
          { header: 'Status', key: 'status', width: 14 },
          { header: 'Scheduled', key: 'scheduled_at', width: 20 },
        ],
        rows,
        chart: { type: 'pie', labels: Object.keys(statusCounts), data: Object.values(statusCounts), label: 'Follow-ups' },
      };
    }

    case 'sales_report':
    case 'revenue_report': {
      const where = {
        organization_id: organizationId,
        ...assignedScope,
        ...dateCond('created_at'),
        ...(filters.payment_status ? { payment_status: filters.payment_status } : {}),
        ...(type === 'revenue_report' ? { payment_status: { [Op.in]: ['paid', 'partial'] } } : {}),
      };
      const sales = await Sale.findAll({
        where,
        include: [
          { model: Customer, as: 'customer', attributes: ['full_name'] },
          { model: User, as: 'assignee', attributes: ['full_name'] },
        ],
        order: [['created_at', 'DESC']],
        limit: 500,
      });
      const rows = sales.map((s) => ({
        sale_code: s.sale_code,
        customer: s.customer ? s.customer.full_name : '-',
        product: s.product_name || '-',
        assignee: s.assignee ? s.assignee.full_name : '-',
        deal_value: Number(s.deal_value).toFixed(2),
        discount: Number(s.discount).toFixed(2),
        final_amount: Number(s.final_amount).toFixed(2),
        payment_status: s.payment_status,
        date: new Date(s.created_at).toISOString().slice(0, 10),
      }));
      const byMonth = {};
      rows.forEach((r) => {
        const m = r.date.slice(0, 7);
        byMonth[m] = (byMonth[m] || 0) + Number(r.final_amount);
      });
      return {
        title: type === 'revenue_report' ? 'Revenue Report' : 'Sales Report',
        columns: [
          { header: 'Sale ID', key: 'sale_code', width: 14 },
          { header: 'Customer', key: 'customer', width: 20 },
          { header: 'Product', key: 'product', width: 20 },
          { header: 'Employee', key: 'assignee', width: 18 },
          { header: 'Deal Value', key: 'deal_value', width: 14 },
          { header: 'Discount', key: 'discount', width: 12 },
          { header: 'Final Amount', key: 'final_amount', width: 14 },
          { header: 'Status', key: 'payment_status', width: 12 },
          { header: 'Date', key: 'date', width: 12 },
        ],
        rows,
        chart: { type: 'line', labels: Object.keys(byMonth).sort(), data: Object.keys(byMonth).sort().map((k) => byMonth[k]), label: 'Amount' },
      };
    }

    case 'lost_leads': {
      const lostStatuses = await LeadStatus.findAll({
        where: { organization_id: organizationId, is_lost: true },
        attributes: ['id'],
        raw: true,
      });
      const lostIds = lostStatuses.map((s) => s.id);
      const leads = lostIds.length
        ? await Lead.findAll({
            where: { ...baseLeadWhere, status_id: { [Op.in]: lostIds } },
            include: [
              { model: LeadSource, as: 'source', attributes: ['name'] },
              { model: User, as: 'assignee', attributes: ['full_name'] },
            ],
            order: [['updated_at', 'DESC']],
            limit: 500,
          })
        : [];
      const rows = leads.map((l) => ({
        lead_code: l.lead_code,
        full_name: l.full_name,
        phone: l.phone,
        source: l.source ? l.source.name : '-',
        assignee: l.assignee ? l.assignee.full_name : 'Unassigned',
        notes: (l.notes || '').slice(0, 80),
        updated_at: new Date(l.updated_at).toISOString().slice(0, 10),
      }));
      const bySource = {};
      rows.forEach((r) => { bySource[r.source] = (bySource[r.source] || 0) + 1; });
      return {
        title: 'Lost Lead Report',
        columns: [
          { header: 'Lead ID', key: 'lead_code', width: 14 },
          { header: 'Name', key: 'full_name', width: 22 },
          { header: 'Phone', key: 'phone', width: 16 },
          { header: 'Source', key: 'source', width: 16 },
          { header: 'Assigned To', key: 'assignee', width: 20 },
          { header: 'Notes', key: 'notes', width: 30 },
          { header: 'Updated', key: 'updated_at', width: 14 },
        ],
        rows,
        chart: { type: 'bar', labels: Object.keys(bySource), data: Object.values(bySource), label: 'Lost Leads' },
      };
    }

    case 'policy_sales': {
      const policies = await InsurancePolicy.findAll({
        where: { organization_id: organizationId, ...assignedScope, ...dateCond('start_date') },
        include: [{ model: Customer, as: 'customer', attributes: ['full_name'] }, { model: User, as: 'advisor', attributes: ['full_name'] }],
        order: [['start_date', 'DESC']],
        limit: 500,
      });
      const rows = policies.map((p) => ({
        policy_number: p.policy_number,
        customer: p.customer ? p.customer.full_name : '-',
        company: p.insurance_company,
        type: p.policy_type,
        premium: Number(p.premium_amount).toFixed(2),
        advisor: p.advisor ? p.advisor.full_name : '-',
        status: p.status,
        start_date: p.start_date,
      }));
      const byCompany = {};
      rows.forEach((r) => { byCompany[r.company] = (byCompany[r.company] || 0) + Number(r.premium); });
      return {
        title: 'Insurance Policy Sales Report',
        columns: [
          { header: 'Policy #', key: 'policy_number', width: 18 },
          { header: 'Customer', key: 'customer', width: 20 },
          { header: 'Company', key: 'company', width: 18 },
          { header: 'Type', key: 'type', width: 14 },
          { header: 'Premium', key: 'premium', width: 14 },
          { header: 'Advisor', key: 'advisor', width: 18 },
          { header: 'Status', key: 'status', width: 12 },
          { header: 'Start Date', key: 'start_date', width: 12 },
        ],
        rows,
        chart: { type: 'bar', labels: Object.keys(byCompany), data: Object.values(byCompany), label: 'Premium by Insurer' },
      };
    }

    case 'policy_renewals': {
      const renewals = await PolicyRenewal.findAll({
        where: { organization_id: organizationId, ...assignedScope, ...dateCond('due_date') },
        include: [{ model: InsurancePolicy, as: 'policy', include: [{ model: Customer, as: 'customer', attributes: ['full_name'] }] }, { model: User, as: 'advisor', attributes: ['full_name'] }],
        order: [['due_date', 'ASC']],
        limit: 500,
      });
      const rows = renewals.map((r) => ({
        policy: r.policy ? r.policy.policy_number : '-',
        customer: r.policy && r.policy.customer ? r.policy.customer.full_name : '-',
        due_date: r.due_date,
        amount: Number(r.renewal_amount).toFixed(2),
        advisor: r.advisor ? r.advisor.full_name : '-',
        status: r.status,
      }));
      const byStatus = {};
      rows.forEach((r) => { byStatus[r.status] = (byStatus[r.status] || 0) + 1; });
      return {
        title: 'Policy Renewal Report',
        columns: [
          { header: 'Policy #', key: 'policy', width: 18 },
          { header: 'Customer', key: 'customer', width: 22 },
          { header: 'Due Date', key: 'due_date', width: 14 },
          { header: 'Amount', key: 'amount', width: 14 },
          { header: 'Advisor', key: 'advisor', width: 18 },
          { header: 'Status', key: 'status', width: 12 },
        ],
        rows,
        chart: { type: 'doughnut', labels: Object.keys(byStatus), data: Object.values(byStatus), label: 'Renewals' },
      };
    }

    case 'premium_collection':
    case 'pending_payments': {
      const isPending = type === 'pending_payments';
      const pms = await PremiumPayment.findAll({
        where: {
          organization_id: organizationId,
          ...dateCond('due_date'),
          status: isPending ? { [Op.in]: ['pending', 'partially_paid', 'overdue'] } : { [Op.in]: ['paid', 'partially_paid'] },
        },
        include: [{ model: InsurancePolicy, as: 'policy', attributes: ['policy_number'] }, { model: Customer, as: 'customer', attributes: ['full_name'] }],
        order: [['due_date', 'DESC']],
        limit: 500,
      });
      const rows = pms.map((p) => ({
        code: p.payment_code,
        policy: p.policy ? p.policy.policy_number : '-',
        customer: p.customer ? p.customer.full_name : '-',
        amount: Number(p.amount).toFixed(2),
        paid: Number(p.paid_amount).toFixed(2),
        due_date: p.due_date,
        status: p.status,
      }));
      const byStatus = {};
      rows.forEach((r) => { byStatus[r.status] = (byStatus[r.status] || 0) + Number(isPending ? r.amount : r.paid); });
      return {
        title: isPending ? 'Pending Premium Payments Report' : 'Premium Collection Report',
        columns: [
          { header: 'Code', key: 'code', width: 14 },
          { header: 'Policy #', key: 'policy', width: 18 },
          { header: 'Customer', key: 'customer', width: 22 },
          { header: 'Amount', key: 'amount', width: 14 },
          { header: 'Paid', key: 'paid', width: 14 },
          { header: 'Due Date', key: 'due_date', width: 14 },
          { header: 'Status', key: 'status', width: 14 },
        ],
        rows,
        chart: { type: 'bar', labels: Object.keys(byStatus), data: Object.values(byStatus), label: 'Amount' },
      };
    }

    case 'commission_report': {
      const comms = await Commission.findAll({
        where: {
          organization_id: organizationId,
          ...(scopedUserIds !== null ? { advisor_id: { [Op.in]: scopedUserIds.length ? scopedUserIds : impossibleId } } : {}),
          ...dateCond('created_at'),
        },
        include: [{ model: User, as: 'advisor', attributes: ['full_name'] }, { model: InsurancePolicy, as: 'policy', attributes: ['policy_number'] }],
        order: [['created_at', 'DESC']],
        limit: 500,
      });
      const rows = comms.map((c) => ({
        code: c.commission_code,
        advisor: c.advisor ? c.advisor.full_name : '-',
        policy: c.policy ? c.policy.policy_number : '-',
        base: Number(c.base_amount).toFixed(2),
        rate: `${c.commission_rate}%`,
        amount: Number(c.commission_amount).toFixed(2),
        status: c.status,
      }));
      const byAdv = {};
      rows.forEach((r) => { byAdv[r.advisor] = (byAdv[r.advisor] || 0) + Number(r.amount); });
      return {
        title: 'Commission Report',
        columns: [
          { header: 'Code', key: 'code', width: 14 },
          { header: 'Advisor', key: 'advisor', width: 20 },
          { header: 'Policy #', key: 'policy', width: 18 },
          { header: 'Base', key: 'base', width: 12 },
          { header: 'Rate', key: 'rate', width: 10 },
          { header: 'Commission', key: 'amount', width: 14 },
          { header: 'Status', key: 'status', width: 12 },
        ],
        rows,
        chart: { type: 'bar', labels: Object.keys(byAdv), data: Object.values(byAdv), label: 'Commission by Advisor' },
      };
    }

    case 'advisor_recruitment': {
      const users = await User.findAll({
        where: { organization_id: organizationId, ...dateCond('joining_date') },
        include: [{ model: User, as: 'recruiter', attributes: ['full_name'] }],
        order: [['joining_date', 'DESC']],
        limit: 500,
      });
      const rows = users.map((u) => ({
        code: u.advisor_code || u.employee_code || '-',
        name: u.full_name,
        status: u.advisor_status || u.status,
        recruited_by: u.recruiter ? u.recruiter.full_name : 'Direct',
        joining_date: u.joining_date || '-',
      }));
      const byStatus = {};
      rows.forEach((r) => { byStatus[r.status] = (byStatus[r.status] || 0) + 1; });
      return {
        title: 'Advisor Recruitment Report',
        columns: [
          { header: 'Advisor Code', key: 'code', width: 14 },
          { header: 'Name', key: 'name', width: 22 },
          { header: 'Advisor Status', key: 'status', width: 14 },
          { header: 'Recruited By', key: 'recruited_by', width: 20 },
          { header: 'Joining Date', key: 'joining_date', width: 14 },
        ],
        rows,
        chart: { type: 'pie', labels: Object.keys(byStatus), data: Object.values(byStatus), label: 'Advisors' },
      };
    }

    case 'claims_report': {
      const claims = await InsuranceClaim.findAll({
        where: { organization_id: organizationId, ...assignedScope, ...dateCond('submitted_date') },
        include: [{ model: Customer, as: 'customer', attributes: ['full_name'] }, { model: InsurancePolicy, as: 'policy', attributes: ['policy_number'] }],
        order: [['submitted_date', 'DESC']],
        limit: 500,
      });
      const rows = claims.map((c) => ({
        ref: c.claim_ref,
        customer: c.customer ? c.customer.full_name : '-',
        policy: c.policy ? c.policy.policy_number : '-',
        type: c.claim_type,
        amount: Number(c.claim_amount).toFixed(2),
        status: c.status,
        submitted: c.submitted_date,
      }));
      const byStatus = {};
      rows.forEach((r) => { byStatus[r.status] = (byStatus[r.status] || 0) + 1; });
      return {
        title: 'Claims Report',
        columns: [
          { header: 'Claim Ref', key: 'ref', width: 16 },
          { header: 'Customer', key: 'customer', width: 20 },
          { header: 'Policy #', key: 'policy', width: 18 },
          { header: 'Type', key: 'type', width: 14 },
          { header: 'Claim Amt', key: 'amount', width: 14 },
          { header: 'Status', key: 'status', width: 16 },
          { header: 'Submitted', key: 'submitted', width: 12 },
        ],
        rows,
        chart: { type: 'doughnut', labels: Object.keys(byStatus), data: Object.values(byStatus), label: 'Claims' },
      };
    }

    case 'attendance_report': {
      const att = await Attendance.findAll({
        where: { organization_id: organizationId, ...userScope, ...dateCond('attendance_date') },
        include: [{ model: User, as: 'user', attributes: ['full_name'] }],
        order: [['attendance_date', 'DESC']],
        limit: 500,
      });
      const rows = att.map((a) => ({
        employee: a.user ? a.user.full_name : '-',
        date: a.attendance_date,
        status: a.status,
        duration: `${Math.floor((a.duration_minutes || 0) / 60)}h ${(a.duration_minutes || 0) % 60}m`,
      }));
      const byStatus = {};
      rows.forEach((r) => { byStatus[r.status] = (byStatus[r.status] || 0) + 1; });
      return {
        title: 'Attendance Report',
        columns: [
          { header: 'Employee', key: 'employee', width: 22 },
          { header: 'Date', key: 'date', width: 14 },
          { header: 'Status', key: 'status', width: 14 },
          { header: 'Duration', key: 'duration', width: 14 },
        ],
        rows,
        chart: { type: 'doughnut', labels: Object.keys(byStatus), data: Object.values(byStatus), label: 'Days' },
      };
    }

    default:
      return generateReport({ organizationId, type: 'lead_generation', filters, visibleUserIds });
  }
}

module.exports = { REPORT_TYPES, generateReport };
