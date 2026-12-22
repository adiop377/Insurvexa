const { Op } = require('sequelize');
const { ActivityLog, User } = require('../models');
const { parsePagination } = require('../utils/pagination');
const { formatDateTime, parseDateRange } = require('../utils/dates');

async function index(req, res) {
  const { page, limit, offset } = parsePagination(req.query, { page: 1, limit: 30, maxLimit: 100 });
  const where = { organization_id: req.tenantId };
  if (req.query.entity_type) where.entity_type = req.query.entity_type;
  if (req.query.user_id) where.user_id = req.query.user_id;
  if (req.query.action) where.action = { [Op.iLike]: `%${req.query.action.trim()}%` };
  const { start, end } = parseDateRange(req.query);
  if (start || end) {
    where.created_at = {};
    if (start) where.created_at[Op.gte] = start;
    if (end) where.created_at[Op.lte] = end;
  }

  const [{ rows: logs, count: total }, users] = await Promise.all([
    ActivityLog.findAndCountAll({
      where,
      include: [{ model: User, as: 'user', attributes: ['id', 'full_name', 'email'] }],
      order: [['created_at', 'DESC']],
      limit,
      offset,
    }),
    User.findAll({ where: { organization_id: req.tenantId }, attributes: ['id', 'full_name'], order: [['full_name', 'ASC']] }),
  ]);

  return res.render('activity-logs/index', {
    title: 'Activity & Audit Logs',
    logs,
    users,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    filters: req.query,
    formatDateTime,
  });
}

module.exports = { index };
