const AppError = require('../utils/AppError');

const ROLES = {
  SUPER_ADMIN: 'super_admin',
  ORG_ADMIN: 'org_admin',
  MANAGER: 'manager',
  EMPLOYEE: 'employee',
};

function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) return next(AppError.unauthorized());
    if (req.isSuperAdmin && allowedRoles.includes(ROLES.SUPER_ADMIN)) return next();
    if (allowedRoles.includes(req.userRole)) return next();
    return next(AppError.forbidden('Your role does not have access to this resource.'));
  };
}

function requirePermission(...requiredPermissions) {
  return (req, _res, next) => {
    if (!req.user) return next(AppError.unauthorized());
    if (req.isSuperAdmin) return next();
    const ok = requiredPermissions.every((perm) => req.permissions && req.permissions.has(perm));
    if (!ok) {
      return next(AppError.forbidden('You lack the required permission for this action.'));
    }
    return next();
  };
}

function requireAnyPermission(...permissions) {
  return (req, _res, next) => {
    if (!req.user) return next(AppError.unauthorized());
    if (req.isSuperAdmin) return next();
    const ok = permissions.some((perm) => req.permissions && req.permissions.has(perm));
    if (!ok) {
      return next(AppError.forbidden('You lack the required permission for this action.'));
    }
    return next();
  };
}

function requireTenant(req, _res, next) {
  if (!req.user) return next(AppError.unauthorized());
  if (!req.tenantId) {
    return next(AppError.forbidden('Organization context is required. Select an organization first.'));
  }
  return next();
}

function requireSuperAdmin(req, _res, next) {
  if (!req.user) return next(AppError.unauthorized());
  if (!req.isSuperAdmin) {
    return next(AppError.forbidden('Super Admin privileges required.'));
  }
  return next();
}

module.exports = {
  ROLES,
  requireRole,
  requirePermission,
  requireAnyPermission,
  requireTenant,
  requireSuperAdmin,
};
