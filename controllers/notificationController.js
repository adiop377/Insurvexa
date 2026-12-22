const { getUserNotifications, getUnreadCount, markAsRead, markAllAsRead } = require('../services/notificationService');
const { parsePagination } = require('../utils/pagination');
const ApiResponse = require('../utils/ApiResponse');

async function index(req, res) {
  const { page, limit, offset } = parsePagination(req.query, { page: 1, limit: 25, maxLimit: 100 });
  const { rows, count } = await getUserNotifications(req.user.id, {
    limit,
    offset,
    unreadOnly: req.query.filter === 'unread',
  });
  return res.render('notifications/index', {
    title: 'Notifications',
    notifications: rows,
    total: count,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(count / limit)),
    filter: req.query.filter || 'all',
  });
}

async function apiList(req, res) {
  const { page, limit, offset } = parsePagination(req.query, { page: 1, limit: 15, maxLimit: 50 });
  const [{ rows, count }, unread] = await Promise.all([
    getUserNotifications(req.user.id, { limit, offset, unreadOnly: req.query.unread === '1' }),
    getUnreadCount(req.user.id),
  ]);
  return ApiResponse.success(res, { items: rows, total: count, unread, page, limit });
}

async function apiMarkRead(req, res) {
  await markAsRead(req.user.id, req.params.id);
  const unread = await getUnreadCount(req.user.id);
  return ApiResponse.success(res, { unread }, 'Notification marked as read.');
}

async function apiMarkAllRead(req, res) {
  await markAllAsRead(req.user.id);
  return ApiResponse.success(res, { unread: 0 }, 'All notifications marked as read.');
}

module.exports = { index, apiList, apiMarkRead, apiMarkAllRead };
