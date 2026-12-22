const { User, Role, Permission, Organization } = require('../models');
const ApiResponse = require('../utils/ApiResponse');
const { isApiRequest } = require('./errorHandler');

async function loadCurrentUser(req, res, next) {
  res.locals.currentUser = null;
  res.locals.currentOrg = null;
  res.locals.userPermissions = [];
  res.locals.flash = null;
  res.locals.currentPath = req.path;

  if (req.session && req.session.flash) {
    res.locals.flash = req.session.flash;
    delete req.session.flash;
  }

  if (!req.session || !req.session.userId) {
    return next();
  }

  try {
    const user = await User.findByPk(req.session.userId, {
      attributes: { exclude: ['password_hash'] },
      include: [
        {
          model: Role,
          as: 'role',
          include: [{ model: Permission, as: 'permissions', through: { attributes: [] } }],
        },
        {
          model: Organization,
          as: 'organization',
          required: false,
        },
      ],
    });

    if (!user || user.status !== 'active') {
      req.session.destroy(() => {});
      return next();
    }

    // Block suspended/inactive organization users (except Super Admin)
    const isSuperAdmin = user.role && user.role.slug === 'super_admin';
    if (!isSuperAdmin && (!user.organization || user.organization.status !== 'active')) {
      req.session.destroy(() => {});
      return next();
    }

    const permissionKeys = user.role && user.role.permissions
      ? user.role.permissions.map((p) => p.key)
      : [];

    req.user = user;
    req.userRole = user.role ? user.role.slug : '';
    req.isSuperAdmin = isSuperAdmin;
    req.permissions = new Set(permissionKeys);
    req.tenantId = isSuperAdmin ? (req.session.impersonateOrgId || user.organization_id || null) : user.organization_id;

    res.locals.currentUser = user;
    res.locals.currentOrg = user.organization || null;
    res.locals.userRole = req.userRole;
    res.locals.isSuperAdmin = isSuperAdmin;
    res.locals.userPermissions = permissionKeys;
    res.locals.hasPermission = (perm) => isSuperAdmin || req.permissions.has(perm);
    return next();
  } catch (err) {
    return next(err);
  }
}

function requireAuth(req, res, next) {
  if (!req.user) {
    if (isApiRequest(req)) {
      return ApiResponse.error(res, 'Authentication required', 401, 'UNAUTHORIZED');
    }
    if (req.session && req.method === 'GET' && !req.originalUrl.startsWith('/auth/')) {
      req.session.returnTo = req.originalUrl;
    }
    return res.redirect('/auth/login');
  }
  return next();
}

function redirectIfAuthenticated(req, res, next) {
  if (req.user) {
    return res.redirect(req.isSuperAdmin ? '/super-admin' : '/dashboard');
  }
  return next();
}

module.exports = { loadCurrentUser, requireAuth, redirectIfAuthenticated };
