const { User, Team } = require('../models');
const { getDashboardData } = require('../services/dashboardService');
const { resolveVisibleUserIds } = require('../middleware/tenantContext');
const { formatCurrency, formatDateTime } = require('../utils/dates');
const ApiResponse = require('../utils/ApiResponse');

async function index(req, res) {
  if (req.isSuperAdmin && !req.tenantId) {
    return res.redirect('/super-admin');
  }

  const visibleUserIds = await resolveVisibleUserIds(req);
  const timeZone = (req.user.organization && req.user.organization.timezone) || 'Asia/Kolkata';
  const currency = (req.user.organization && req.user.organization.currency) || 'INR';
  const currencySymbol = (req.user.organization && req.user.organization.currency_symbol) || '₹';

  const [data, employees, teams] = await Promise.all([
    getDashboardData({ organizationId: req.tenantId, timeZone, query: req.query, visibleUserIds }),
    User.findAll({ where: { organization_id: req.tenantId, status: 'active' }, attributes: ['id', 'full_name'], order: [['full_name', 'ASC']] }),
    Team.findAll({ where: { organization_id: req.tenantId, is_active: true }, attributes: ['id', 'name'], order: [['name', 'ASC']] }),
  ]);

  return res.render('dashboard/index', {
    title: 'Dashboard',
    ...data,
    employees,
    teams,
    filters: req.query,
    currency,
    currencySymbol,
    timeZone,
    formatCurrency: (val) => formatCurrency(val, currency, currencySymbol),
    formatDateTime: (val) => formatDateTime(val, timeZone),
  });
}

async function apiMetrics(req, res) {
  const visibleUserIds = await resolveVisibleUserIds(req);
  const timeZone = (req.user.organization && req.user.organization.timezone) || 'Asia/Kolkata';
  const data = await getDashboardData({ organizationId: req.tenantId, timeZone, query: req.query, visibleUserIds });
  return ApiResponse.success(res, data, 'Dashboard metrics loaded');
}

module.exports = { index, apiMetrics };
