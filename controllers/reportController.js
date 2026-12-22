const { User, Team, LeadStatus, LeadSource } = require('../models');
const { REPORT_TYPES, generateReport } = require('../services/reportService');
const { sendCsv, sendExcel, sendPdfReport } = require('../services/exportService');
const { resolveVisibleUserIds } = require('../middleware/tenantContext');

async function index(req, res) {
  const visibleUserIds = await resolveVisibleUserIds(req);
  const type = req.query.type || 'lead_generation';
  const [report, employees, teams, statuses, sources] = await Promise.all([
    generateReport({ organizationId: req.tenantId, type, filters: req.query, visibleUserIds }),
    User.findAll({ where: { organization_id: req.tenantId, status: 'active' }, attributes: ['id', 'full_name'], order: [['full_name', 'ASC']] }),
    Team.findAll({ where: { organization_id: req.tenantId, is_active: true }, attributes: ['id', 'name'], order: [['name', 'ASC']] }),
    LeadStatus.findAll({ where: { organization_id: req.tenantId }, order: [['sort_order', 'ASC']] }),
    LeadSource.findAll({ where: { organization_id: req.tenantId }, order: [['name', 'ASC']] }),
  ]);

  return res.render('reports/index', {
    title: 'Reports & Analytics',
    reportTypes: REPORT_TYPES,
    selectedType: type,
    report,
    employees,
    teams,
    statuses,
    sources,
    filters: req.query,
  });
}

async function exportReport(req, res) {
  const visibleUserIds = await resolveVisibleUserIds(req);
  const type = req.query.type || 'lead_generation';
  const format = req.query.format || 'csv';
  const report = await generateReport({ organizationId: req.tenantId, type, filters: req.query, visibleUserIds });
  const filename = `${type}-${new Date().toISOString().slice(0, 10)}`;

  if (format === 'xlsx') return sendExcel(res, filename, report.title.slice(0, 30), report.columns, report.rows);
  if (format === 'pdf') {
    const subtitle = `${req.user.organization ? req.user.organization.name : 'INSURVEXA'} — ${report.rows.length} record(s)`;
    return sendPdfReport(res, filename, report.title, subtitle, report.columns, report.rows);
  }
  return sendCsv(res, filename, report.columns, report.rows);
}

module.exports = { index, exportReport };
