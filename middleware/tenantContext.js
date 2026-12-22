const { Team, TeamMember } = require('../models');
const { ROLES } = require('./rbac');

/**
 * Resolves visible assignee user IDs for data-access scoping:
 * - org_admin / super_admin: null (all users within tenant)
 * - manager: self + members of managed teams + direct reports
 * - employee: [self]
 */
async function resolveVisibleUserIds(req) {
  if (!req.user) return [];
  if (req.isSuperAdmin || req.userRole === ROLES.ORG_ADMIN) {
    return null; // unrestricted within req.tenantId
  }

  if (req.userRole === ROLES.MANAGER) {
    const ids = new Set([req.user.id]);

    const managedTeams = await Team.findAll({
      where: { organization_id: req.tenantId, manager_id: req.user.id },
      attributes: ['id'],
      raw: true,
    });

    if (managedTeams.length > 0) {
      const teamIds = managedTeams.map((t) => t.id);
      const members = await TeamMember.findAll({
        where: { team_id: teamIds },
        attributes: ['user_id'],
        raw: true,
      });
      for (const m of members) ids.add(m.user_id);
    }

    const { User } = require('../models');
    const directReports = await User.findAll({
      where: { organization_id: req.tenantId, manager_id: req.user.id },
      attributes: ['id'],
      raw: true,
    });
    for (const r of directReports) ids.add(r.id);

    return Array.from(ids);
  }

  return [req.user.id];
}

function attachTenantScope(where, tenantId) {
  return { ...where, organization_id: tenantId };
}

module.exports = { resolveVisibleUserIds, attachTenantScope };
