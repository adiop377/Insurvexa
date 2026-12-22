const { ActivityLog } = require('../models');
const logger = require('../config/logger');

async function logActivity({
  organizationId = null,
  userId = null,
  entityType,
  entityId = null,
  action,
  description,
  metadata = {},
  oldValues = null,
  newValues = null,
  ipAddress = null,
  transaction = null,
}) {
  try {
    return await ActivityLog.create(
      {
        organization_id: organizationId,
        user_id: userId,
        entity_type: entityType,
        entity_id: entityId,
        action,
        description,
        metadata,
        old_values: oldValues,
        new_values: newValues,
        ip_address: ipAddress,
      },
      transaction ? { transaction } : undefined
    );
  } catch (err) {
    logger.error('Failed to write activity log', { error: err.message, action, entityType });
    return null;
  }
}

module.exports = { logActivity };
