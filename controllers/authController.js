const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');
const { sequelize, User, Role, Organization, LoginHistory, PasswordResetToken } = require('../models');
const { provisionDefaultOrgData } = require('../services/organizationService');
const { slugify } = require('../utils/helpers');
const env = require('../config/env');
const { generateToken, hashToken } = require('../utils/crypto');
const { logActivity } = require('../services/auditService');
const { sendEmail } = require('../services/emailService');
const ApiResponse = require('../utils/ApiResponse');
const AppError = require('../utils/AppError');

async function showSetup(req, res) {
  const userCount = await User.count({ paranoid: false });
  if (userCount > 0) {
    return res.redirect('/auth/login');
  }
  return res.render('auth/setup', {
    title: 'First-Time Owner Setup',
    layout: 'layouts/auth',
    error: null,
    values: { org_name: 'INSURVEXA' },
  });
}

async function completeSetup(req, res) {
  const existingUsers = await User.count({ paranoid: false });
  if (existingUsers > 0) {
    return res.status(403).redirect('/auth/login');
  }

  const orgName = String(req.body.org_name || 'INSURVEXA').trim();
  const fullName = String(req.body.full_name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const confirmPassword = String(req.body.confirm_password || '');
  const values = { org_name: orgName, full_name: fullName, email };

  if (!orgName || fullName.length < 2 || !email.includes('@')) {
    return res.status(400).render('auth/setup', {
      title: 'First-Time Owner Setup', layout: 'layouts/auth', values,
      error: 'Please fill in company name, full name, and a valid email address.',
    });
  }
  if (password.length < 8) {
    return res.status(400).render('auth/setup', {
      title: 'First-Time Owner Setup', layout: 'layouts/auth', values,
      error: 'Password must be at least 8 characters long.',
    });
  }
  if (password !== confirmPassword) {
    return res.status(400).render('auth/setup', {
      title: 'First-Time Owner Setup', layout: 'layouts/auth', values,
      error: 'Passwords do not match.',
    });
  }

  const orgAdminRole = await Role.findOne({ where: { slug: 'org_admin' } });
  if (!orgAdminRole) {
    throw AppError.badRequest('System roles are not initialized. Run database seeders first.');
  }

  const createdUser = await sequelize.transaction(async (t) => {
    const slug = slugify(orgName) || 'insurvexa';
    const org = await Organization.create(
      {
        name: orgName,
        slug: `${slug}-${Date.now().toString(36).slice(-4)}`,
        industry: 'insurance',
        email,
        timezone: env.defaultTimezone || 'Asia/Kolkata',
        currency: env.defaultCurrency || 'INR',
        currency_symbol: env.defaultCurrencySymbol || '₹',
        status: 'active',
        settings: { stale_lead_days: 3, reminder_minutes_before: 15 },
      },
      { transaction: t }
    );

    await provisionDefaultOrgData(org.id, t);

    return User.create(
      {
        organization_id: org.id,
        role_id: orgAdminRole.id,
        employee_code: 'EMP-001',
        advisor_code: 'ADV-001',
        advisor_status: 'active',
        full_name: fullName,
        email,
        password_hash: await bcrypt.hash(password, env.security.bcryptRounds),
        department: 'Management',
        designation: 'Owner / Administrator',
        joining_date: new Date().toISOString().slice(0, 10),
        status: 'active',
        preferences: { theme: 'light' },
      },
      { transaction: t }
    );
  });

  await new Promise((resolve, reject) => {
    req.session.regenerate((err) => (err ? reject(err) : resolve()));
  });

  req.session.userId = createdUser.id;
  req.session.organizationId = createdUser.organization_id;
  req.session.userRole = 'org_admin';
  req.session.csrfToken = generateToken(24);
  req.session.flash = { type: 'success', message: 'Welcome! Your personal Owner account is ready.' };

  await logActivity({
    organizationId: createdUser.organization_id,
    userId: createdUser.id,
    entityType: 'auth',
    entityId: createdUser.id,
    action: 'owner_setup',
    description: `${createdUser.full_name} completed first-time owner setup.`,
    ipAddress: req.ip,
  });

  return res.redirect(303, '/dashboard');
}

async function showLogin(req, res) {
  if (!env.isTest) {
    const userCount = await User.count({ paranoid: false });
    if (userCount === 0) {
      return res.redirect('/setup');
    }
  }
  return res.render('auth/login', {
    title: 'Sign In',
    layout: 'layouts/auth',
    error: null,
    email: '',
  });
}

async function login(req, res) {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const ip = req.ip;
  const ua = req.get('User-Agent') || '';

  const user = await User.findOne({
    where: { email },
    include: [
      { model: Role, as: 'role' },
      { model: Organization, as: 'organization', required: false },
    ],
  });

  if (!user) {
    await LoginHistory.create({ email, status: 'failed', reason: 'User not found', ip_address: ip, user_agent: ua });
    return res.status(401).render('auth/login', {
      title: 'Sign In', layout: 'layouts/auth', email,
      error: 'Invalid email address or password.',
    });
  }

  // Check lockout
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    const mins = Math.ceil((new Date(user.locked_until).getTime() - Date.now()) / 60000);
    await LoginHistory.create({
      user_id: user.id, organization_id: user.organization_id, email,
      status: 'locked', reason: `Locked for ${mins}m`, ip_address: ip, user_agent: ua,
    });
    return res.status(423).render('auth/login', {
      title: 'Sign In', layout: 'layouts/auth', email,
      error: `Account temporarily locked due to failed attempts. Try again in ${mins} minute(s).`,
    });
  }

  const isMatch = await bcrypt.compare(password, user.password_hash);
  if (!isMatch) {
    const attempts = (user.failed_login_attempts || 0) + 1;
    const lockedUntil = attempts >= env.security.loginMaxAttempts
      ? new Date(Date.now() + env.security.loginLockMinutes * 60 * 1000)
      : null;

    await user.update({ failed_login_attempts: attempts, locked_until: lockedUntil });
    await LoginHistory.create({
      user_id: user.id, organization_id: user.organization_id, email,
      status: lockedUntil ? 'locked' : 'failed',
      reason: lockedUntil ? 'Max failed attempts reached' : 'Invalid password',
      ip_address: ip, user_agent: ua,
    });

    const msg = lockedUntil
      ? `Account locked for ${env.security.loginLockMinutes} minutes after too many failed attempts.`
      : `Invalid email address or password. (${Math.max(0, env.security.loginMaxAttempts - attempts)} attempts remaining)`;
    return res.status(401).render('auth/login', { title: 'Sign In', layout: 'layouts/auth', email, error: msg });
  }

  if (user.status !== 'active') {
    await LoginHistory.create({
      user_id: user.id, organization_id: user.organization_id, email,
      status: 'failed', reason: `Account ${user.status}`, ip_address: ip, user_agent: ua,
    });
    return res.status(403).render('auth/login', {
      title: 'Sign In', layout: 'layouts/auth', email,
      error: 'Your account is inactive or suspended. Please contact your administrator.',
    });
  }

  const isSuperAdmin = user.role && user.role.slug === 'super_admin';
  if (!isSuperAdmin && (!user.organization || user.organization.status !== 'active')) {
    return res.status(403).render('auth/login', {
      title: 'Sign In', layout: 'layouts/auth', email,
      error: 'Your organization account is suspended or inactive. Contact platform support.',
    });
  }

  await user.update({ failed_login_attempts: 0, locked_until: null, last_login_at: new Date() });
  await LoginHistory.create({
    user_id: user.id, organization_id: user.organization_id, email,
    status: 'success', reason: 'Login successful', ip_address: ip, user_agent: ua,
  });

  // Regenerate session ID to prevent session fixation attacks
  await new Promise((resolve, reject) => {
    req.session.regenerate((err) => (err ? reject(err) : resolve()));
  });

  req.session.userId = user.id;
  req.session.organizationId = user.organization_id;
  req.session.userRole = user.role ? user.role.slug : '';
  req.session.csrfToken = generateToken(24);

  await logActivity({
    organizationId: user.organization_id,
    userId: user.id,
    entityType: 'auth',
    entityId: user.id,
    action: 'login',
    description: `${user.full_name} signed in.`,
    ipAddress: ip,
  });

  const redirectTo = (isSuperAdmin && !user.organization_id) ? '/super-admin' : '/dashboard';
  return res.redirect(303, redirectTo);
}

async function logout(req, res) {
  if (req.user) {
    await logActivity({
      organizationId: req.user.organization_id,
      userId: req.user.id,
      entityType: 'auth',
      entityId: req.user.id,
      action: 'logout',
      description: `${req.user.full_name} signed out.`,
      ipAddress: req.ip,
    });
  }
  req.session.destroy(() => {
    res.clearCookie('aradhya.sid');
    return res.redirect(303, '/auth/login');
  });
}

async function showForgotPassword(_req, res) {
  return res.render('auth/forgot-password', { title: 'Forgot Password', layout: 'layouts/auth', message: null, error: null, resetLinkDev: null });
}

async function forgotPassword(req, res) {
  const email = String(req.body.email || '').trim().toLowerCase();
  const user = await User.findOne({ where: { email, status: 'active' } });
  let resetLinkDev = null;

  if (user) {
    const rawToken = generateToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await PasswordResetToken.create({ user_id: user.id, token_hash: tokenHash, expires_at: expiresAt });
    const resetUrl = `${env.appUrl}/auth/reset-password?token=${rawToken}`;

    const mailRes = await sendEmail({
      organizationId: user.organization_id,
      to: user.email,
      subject: 'Password Reset Request — INSURVEXA',
      html: `<p>Hi ${user.full_name},</p><p>Click the link below to reset your password (valid for 1 hour):</p><p><a href="${resetUrl}">${resetUrl}</a></p>`,
      text: `Reset your password: ${resetUrl}`,
    });

    if (!env.isProd && !mailRes.sent) {
      resetLinkDev = resetUrl;
    }
  }

  return res.render('auth/forgot-password', {
    title: 'Forgot Password',
    layout: 'layouts/auth',
    error: null,
    resetLinkDev,
    message: 'If an active account matches that email, a password reset link has been sent.',
  });
}

async function showResetPassword(req, res) {
  const token = String(req.query.token || '');
  return res.render('auth/reset-password', { title: 'Reset Password', layout: 'layouts/auth', token, error: null });
}

async function resetPassword(req, res) {
  const { token, password } = req.body;
  const tokenHash = hashToken(token);
  const record = await PasswordResetToken.findOne({
    where: { token_hash: tokenHash, used_at: null, expires_at: { [Op.gt]: new Date() } },
  });

  if (!record) {
    return res.status(400).render('auth/reset-password', {
      title: 'Reset Password', layout: 'layouts/auth', token,
      error: 'This password reset link is invalid or has expired.',
    });
  }

  const user = await User.findByPk(record.user_id);
  if (!user) {
    return res.status(400).render('auth/reset-password', {
      title: 'Reset Password', layout: 'layouts/auth', token,
      error: 'Account not found.',
    });
  }

  await user.update({
    password_hash: await bcrypt.hash(password, env.security.bcryptRounds),
    failed_login_attempts: 0,
    locked_until: null,
  });
  await record.update({ used_at: new Date() });

  req.session.flash = { type: 'success', message: 'Password updated successfully. You may now sign in.' };
  return res.redirect('/auth/login');
}

async function showProfile(req, res) {
  const history = await LoginHistory.findAll({
    where: { user_id: req.user.id },
    order: [['created_at', 'DESC']],
    limit: 15,
  });
  return res.render('auth/profile', { title: 'My Profile', history });
}

async function updateProfile(req, res) {
  const { full_name, phone, address, theme } = req.body;
  const prefs = { ...(req.user.preferences || {}) };
  if (theme) prefs.theme = theme;
  const updateData = { full_name, phone, address, preferences: prefs };
  if (req.file) {
    updateData.avatar_url = `/uploads/avatars/${req.file.filename}`;
  }
  await req.user.update(updateData);
  req.session.flash = { type: 'success', message: 'Profile updated successfully.' };
  return res.redirect('/profile');
}

async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findByPk(req.user.id);
  const ok = await bcrypt.compare(currentPassword, user.password_hash);
  if (!ok) throw AppError.badRequest('Current password is incorrect.');

  await user.update({ password_hash: await bcrypt.hash(newPassword, env.security.bcryptRounds) });
  await logActivity({
    organizationId: user.organization_id,
    userId: user.id,
    entityType: 'auth',
    entityId: user.id,
    action: 'password_changed',
    description: `${user.full_name} changed their password.`,
    ipAddress: req.ip,
  });

  if (req.originalUrl.startsWith('/api/')) {
    return ApiResponse.success(res, null, 'Password updated successfully.');
  }
  req.session.flash = { type: 'success', message: 'Password updated successfully.' };
  return res.redirect('/profile');
}

async function toggleTheme(req, res) {
  const theme = req.body.theme === 'dark' ? 'dark' : 'light';
  const prefs = { ...(req.user.preferences || {}), theme };
  await req.user.update({ preferences: prefs });
  return ApiResponse.success(res, { theme }, 'Theme preference saved.');
}

module.exports = {
  showSetup,
  completeSetup,
  showLogin,
  login,
  logout,
  showForgotPassword,
  forgotPassword,
  showResetPassword,
  resetPassword,
  showProfile,
  updateProfile,
  changePassword,
  toggleTheme,
};
