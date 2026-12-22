const { Notification, User, Role } = require('../models');
const { emitToUser, emitToOrg } = require('../sockets');
const logger = require('../config/logger');

async function createNotification({
  organizationId = null,
  userId,
  type,
  title,
  message,
  link = null,
  entityType = null,
  entityId = null,
}) {
  if (!userId) return null;
  try {
    const notification = await Notification.create({
      organization_id: organizationId,
      user_id: userId,
      type,
      title,
      message,
      link,
      entity_type: entityType,
      entity_id: entityId,
    });

    emitToUser(userId, 'notification:new', {
      id: notification.id,
      type: notification.type,
      title: notification.title,
      message: notification.message,
      link: notification.link,
      created_at: notification.created_at,
    });

    return notification;
  } catch (err) {
    logger.error('Failed to create notification', { error: err.message, userId, type });
    return null;
  }
}

async function notifyManagersAndAdmins({ organizationId, managerId = null, type, title, message, link = null, entityType = null, entityId = null }) {
  const recipients = new Set();
  if (managerId) recipients.add(managerId);

  if (organizationId) {
    const admins = await User.findAll({
      where: { organization_id: organizationId, status: 'active' },
      include: [{ model: Role, as: 'role', where: { slug: 'org_admin' }, attributes: [] }],
      attributes: ['id'],
      raw: true,
    });
    for (const a of admins) recipients.add(a.id);
  }

  const results = [];
  for (const uid of recipients) {
    results.push(await createNotification({ organizationId, userId: uid, type, title, message, link, entityType, entityId }));
  }
  return results;
}

async function getUnreadCount(userId) {
  return Notification.count({ where: { user_id: userId, is_read: false } });
}

async function getUserNotifications(userId, { limit = 20, offset = 0, unreadOnly = false } = {}) {
  const where = { user_id: userId };
  if (unreadOnly) where.is_read = false;
  return Notification.findAndCountAll({
    where,
    order: [['created_at', 'DESC']],
    limit,
    offset,
  });
}

async function markAsRead(userId, notificationId) {
  const [count] = await Notification.update(
    { is_read: true, read_at: new Date() },
    { where: { id: notificationId, user_id: userId, is_read: false } }
  );
  if (count > 0) {
    const unread = await getUnreadCount(userId);
    emitToUser(userId, 'notification:count', { unread });
  }
  return count;
}

async function markAllAsRead(userId) {
  const [count] = await Notification.update(
    { is_read: true, read_at: new Date() },
    { where: { user_id: userId, is_read: false } }
  );
  emitToUser(userId, 'notification:count', { unread: 0 });
  return count;
}

function broadcastDashboardUpdate(organizationId, payload = {}) {
  if (organizationId) {
    emitToOrg(organizationId, 'dashboard:updated', payload);
  }
}

module.exports = {
  createNotification,
  notifyManagersAndAdmins,
  getUnreadCount,
  getUserNotifications,
  markAsRead,
  markAllAsRead,
  broadcastDashboardUpdate,
};
