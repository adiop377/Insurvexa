const express = require('express');
const router = express.Router();

const asyncHandler = require('../utils/asyncHandler');
const { requireAuth, redirectIfAuthenticated } = require('../middleware/auth');
const { requirePermission, requireSuperAdmin, requireTenant, requireRole } = require('../middleware/rbac');
const { authLimiter } = require('../middleware/rateLimit');
const { validate } = require('../middleware/validate');
const { uploadImage, uploadImportFile, uploadPrivateDocument } = require('../config/multer');

const { loginSchema, forgotPasswordSchema, resetPasswordSchema, changePasswordSchema, updateProfileSchema } = require('../validators/authValidators');
const { leadCreateSchema, leadUpdateSchema, customerSchema, employeeCreateSchema, employeeUpdateSchema, teamSchema, callLogSchema, followUpSchema, saleSchema, productSchema } = require('../validators/crmValidators');

const authController = require('../controllers/authController');
const superAdminController = require('../controllers/superAdminController');
const dashboardController = require('../controllers/dashboardController');
const leadController = require('../controllers/leadController');
const customerController = require('../controllers/customerController');
const employeeController = require('../controllers/employeeController');
const productController = require('../controllers/productController');
const callController = require('../controllers/callController');
const followUpController = require('../controllers/followUpController');
const saleController = require('../controllers/saleController');
const automationController = require('../controllers/automationController');
const commsController = require('../controllers/commsController');
const reportController = require('../controllers/reportController');
const settingsController = require('../controllers/settingsController');
const notificationController = require('../controllers/notificationController');
const policyController = require('../controllers/policyController');
const renewalController = require('../controllers/renewalController');
const premiumController = require('../controllers/premiumController');
const commissionController = require('../controllers/commissionController');
const claimController = require('../controllers/claimController');
const documentController = require('../controllers/documentController');
const attendanceController = require('../controllers/attendanceController');
const activityLogController = require('../controllers/activityLogController');

// Root redirect
router.get('/', (req, res) => {
  if (!req.user) return res.redirect('/auth/login');
  return res.redirect(req.isSuperAdmin && !req.tenantId ? '/super-admin' : '/dashboard');
});

// One-time First-Time Owner Setup (auto-locks permanently once any user exists)
router.get('/setup', asyncHandler(authController.showSetup));
router.post('/setup', authLimiter, asyncHandler(authController.completeSetup));

// Authentication
router.get('/auth/login', redirectIfAuthenticated, asyncHandler(authController.showLogin));
router.post('/auth/login', authLimiter, validate(loginSchema), asyncHandler(authController.login));
router.post('/auth/logout', asyncHandler(authController.logout));
router.get('/auth/forgot-password', redirectIfAuthenticated, asyncHandler(authController.showForgotPassword));
router.post('/auth/forgot-password', authLimiter, validate(forgotPasswordSchema), asyncHandler(authController.forgotPassword));
router.get('/auth/reset-password', redirectIfAuthenticated, asyncHandler(authController.showResetPassword));
router.post('/auth/reset-password', authLimiter, validate(resetPasswordSchema), asyncHandler(authController.resetPassword));

// Profile (all authenticated users)
router.get('/profile', requireAuth, asyncHandler(authController.showProfile));
router.post('/profile', requireAuth, uploadImage('avatars').single('avatar'), validate(updateProfileSchema), asyncHandler(authController.updateProfile));
router.post('/profile/password', requireAuth, validate(changePasswordSchema), asyncHandler(authController.changePassword));

// Super Admin panel
router.get('/super-admin', requireAuth, requireSuperAdmin, asyncHandler(superAdminController.dashboard));
router.post('/super-admin/organizations', requireAuth, requireSuperAdmin, asyncHandler(superAdminController.createOrganization));
router.post('/super-admin/organizations/:id/status', requireAuth, requireSuperAdmin, asyncHandler(superAdminController.updateOrgStatus));
router.post('/super-admin/organizations/:id/switch', requireAuth, requireSuperAdmin, asyncHandler(superAdminController.switchOrganizationContext));
router.post('/super-admin/settings', requireAuth, requireSuperAdmin, asyncHandler(superAdminController.saveSystemSettings));

// Dashboard
router.get('/dashboard', requireAuth, asyncHandler(dashboardController.index));

// Notifications
router.get('/notifications', requireAuth, asyncHandler(notificationController.index));

// Leads
router.get('/leads', requireAuth, requireTenant, requirePermission('leads.view'), asyncHandler(leadController.index));
router.get('/leads/kanban', requireAuth, requireTenant, requirePermission('leads.view'), asyncHandler(leadController.kanban));
router.get('/leads/export', requireAuth, requireTenant, requirePermission('leads.export'), asyncHandler(leadController.exportLeads));
router.post('/leads/import', requireAuth, requireTenant, requirePermission('leads.import'), uploadImportFile().single('file'), asyncHandler(leadController.importLeads));
router.post('/leads/bulk-assign', requireAuth, requireTenant, requirePermission('leads.assign'), asyncHandler(leadController.bulkAssign));
router.get('/leads/:id', requireAuth, requireTenant, requirePermission('leads.view'), asyncHandler(leadController.show));
router.post('/leads', requireAuth, requireTenant, requirePermission('leads.create'), validate(leadCreateSchema), asyncHandler(leadController.store));
router.post('/leads/:id/update', requireAuth, requireTenant, requirePermission('leads.update'), validate(leadUpdateSchema), asyncHandler(leadController.update));
router.post('/leads/:id/delete', requireAuth, requireTenant, requirePermission('leads.delete'), asyncHandler(leadController.destroy));
router.post('/leads/:id/convert', requireAuth, requireTenant, requirePermission('leads.convert'), asyncHandler(leadController.convert));
router.post('/leads/:id/notes', requireAuth, requireTenant, requirePermission('leads.update'), asyncHandler(leadController.addNote));

// Customers
router.get('/customers', requireAuth, requireTenant, requirePermission('customers.view'), asyncHandler(customerController.index));
router.get('/customers/export', requireAuth, requireTenant, requirePermission('customers.export'), asyncHandler(customerController.exportCustomers));
router.get('/customers/:id', requireAuth, requireTenant, requirePermission('customers.view'), asyncHandler(customerController.show));
router.post('/customers', requireAuth, requireTenant, requirePermission('customers.create'), validate(customerSchema), asyncHandler(customerController.store));
router.post('/customers/:id/update', requireAuth, requireTenant, requirePermission('customers.update'), validate(customerSchema.partial()), asyncHandler(customerController.update));
router.post('/customers/:id/notes', requireAuth, requireTenant, requirePermission('customers.update'), asyncHandler(customerController.addNote));

// Employees & Teams
router.get('/employees', requireAuth, requireTenant, requirePermission('employees.view'), asyncHandler(employeeController.index));
router.get('/employees/export', requireAuth, requireTenant, requirePermission('employees.manage'), asyncHandler(employeeController.exportEmployees));
router.get('/employees/:id', requireAuth, requireTenant, requirePermission('employees.view'), asyncHandler(employeeController.show));
router.post('/employees', requireAuth, requireTenant, requireRole('super_admin', 'org_admin', 'manager'), validate(employeeCreateSchema), asyncHandler(employeeController.store));
router.post('/employees/:id/update', requireAuth, requireTenant, requirePermission('employees.manage'), validate(employeeUpdateSchema), asyncHandler(employeeController.update));
router.post('/employees/:id/toggle-status', requireAuth, requireTenant, requirePermission('employees.manage'), asyncHandler(employeeController.toggleStatus));
router.post('/employees/:id/reset-password', requireAuth, requireTenant, requirePermission('employees.manage'), asyncHandler(employeeController.resetPassword));
router.post('/teams', requireAuth, requireTenant, requirePermission('employees.manage'), validate(teamSchema), asyncHandler(employeeController.storeTeam));
router.post('/teams/:id/members', requireAuth, requireTenant, requirePermission('employees.manage'), asyncHandler(employeeController.updateTeamMembers));

// Products
router.get('/products', requireAuth, requireTenant, requirePermission('sales.view'), asyncHandler(productController.index));
router.post('/products', requireAuth, requireTenant, requirePermission('products.manage'), validate(productSchema), asyncHandler(productController.store));
router.post('/products/:id/update', requireAuth, requireTenant, requirePermission('products.manage'), validate(productSchema.partial()), asyncHandler(productController.update));
router.post('/products/:id/delete', requireAuth, requireTenant, requirePermission('products.manage'), asyncHandler(productController.destroy));

// Calls
router.get('/calls', requireAuth, requireTenant, requirePermission('calls.view'), asyncHandler(callController.index));
router.post('/calls', requireAuth, requireTenant, requirePermission('calls.create'), validate(callLogSchema), asyncHandler(callController.store));

// Follow-ups
router.get('/follow-ups', requireAuth, requireTenant, requirePermission('followups.view'), asyncHandler(followUpController.index));
router.post('/follow-ups', requireAuth, requireTenant, requirePermission('followups.manage'), validate(followUpSchema), asyncHandler(followUpController.store));
router.post('/follow-ups/:id/complete', requireAuth, requireTenant, requirePermission('followups.manage'), asyncHandler(followUpController.complete));
router.post('/follow-ups/:id/reschedule', requireAuth, requireTenant, requirePermission('followups.manage'), asyncHandler(followUpController.reschedule));
router.post('/follow-ups/:id/cancel', requireAuth, requireTenant, requirePermission('followups.manage'), asyncHandler(followUpController.cancel));

// Sales
router.get('/sales', requireAuth, requireTenant, requirePermission('sales.view'), asyncHandler(saleController.index));
router.get('/sales/export', requireAuth, requireTenant, requirePermission('sales.export'), asyncHandler(saleController.exportSales));
router.post('/sales', requireAuth, requireTenant, requirePermission('sales.manage'), validate(saleSchema), asyncHandler(saleController.store));
router.post('/sales/:id/update', requireAuth, requireTenant, requirePermission('sales.manage'), asyncHandler(saleController.update));

// Automation
router.get('/automation', requireAuth, requireTenant, requirePermission('automation.manage'), asyncHandler(automationController.index));
router.post('/automation', requireAuth, requireTenant, requirePermission('automation.manage'), asyncHandler(automationController.store));
router.post('/automation/:id/toggle', requireAuth, requireTenant, requirePermission('automation.manage'), asyncHandler(automationController.toggle));
router.post('/automation/:id/delete', requireAuth, requireTenant, requirePermission('automation.manage'), asyncHandler(automationController.destroy));
router.post('/automation/executions/:id/retry', requireAuth, requireTenant, requirePermission('automation.manage'), asyncHandler(automationController.retry));

// Comms (WhatsApp & Email)
router.get('/comms', requireAuth, requireTenant, requirePermission('comms.send'), asyncHandler(commsController.index));
router.post('/comms/whatsapp/send', requireAuth, requireTenant, requirePermission('comms.send'), asyncHandler(commsController.sendWhatsApp));
router.post('/comms/email/send', requireAuth, requireTenant, requirePermission('comms.send'), asyncHandler(commsController.sendOrgEmail));
router.post('/comms/whatsapp/templates', requireAuth, requireTenant, requirePermission('integrations.manage'), asyncHandler(commsController.storeWaTemplate));
router.post('/comms/email/templates', requireAuth, requireTenant, requirePermission('integrations.manage'), asyncHandler(commsController.storeEmailTemplate));

// Reports
router.get('/reports', requireAuth, requireTenant, requirePermission('reports.view'), asyncHandler(reportController.index));
router.get('/reports/export', requireAuth, requireTenant, requirePermission('reports.export'), asyncHandler(reportController.exportReport));

// Settings
router.get('/settings', requireAuth, requireTenant, requirePermission('settings.manage'), asyncHandler(settingsController.index));
router.post('/settings/profile', requireAuth, requireTenant, requirePermission('settings.manage'), uploadImage('logos').single('logo'), asyncHandler(settingsController.updateProfile));
router.post('/settings/statuses', requireAuth, requireTenant, requirePermission('settings.manage'), asyncHandler(settingsController.addStatus));
router.post('/settings/statuses/:id/delete', requireAuth, requireTenant, requirePermission('settings.manage'), asyncHandler(settingsController.deleteStatus));
router.post('/settings/sources', requireAuth, requireTenant, requirePermission('settings.manage'), asyncHandler(settingsController.addSource));
router.post('/settings/sources/:id/delete', requireAuth, requireTenant, requirePermission('settings.manage'), asyncHandler(settingsController.deleteSource));
router.post('/settings/smtp', requireAuth, requireTenant, requirePermission('integrations.manage'), asyncHandler(settingsController.saveSmtp));
router.post('/settings/smtp/test', requireAuth, requireTenant, requirePermission('integrations.manage'), asyncHandler(settingsController.testSmtp));
router.post('/settings/whatsapp', requireAuth, requireTenant, requirePermission('integrations.manage'), asyncHandler(settingsController.saveWhatsApp));
router.post('/settings/whatsapp/test', requireAuth, requireTenant, requirePermission('integrations.manage'), asyncHandler(settingsController.testWhatsApp));
router.post('/settings/telephony', requireAuth, requireTenant, requirePermission('integrations.manage'), asyncHandler(settingsController.saveTelephony));

// Insurance Policies
router.get('/policies', requireAuth, requireTenant, requirePermission('policies.view'), asyncHandler(policyController.index));
router.get('/policies/export', requireAuth, requireTenant, requirePermission('policies.view'), asyncHandler(policyController.exportPolicies));
router.get('/policies/:id', requireAuth, requireTenant, requirePermission('policies.view'), asyncHandler(policyController.show));
router.post('/policies', requireAuth, requireTenant, requirePermission('policies.manage'), asyncHandler(policyController.store));
router.post('/policies/:id/update', requireAuth, requireTenant, requirePermission('policies.manage'), asyncHandler(policyController.update));
router.post('/policies/:id/delete', requireAuth, requireTenant, requirePermission('policies.manage'), asyncHandler(policyController.destroy));

// Policy Renewals
router.get('/renewals', requireAuth, requireTenant, requirePermission('renewals.view'), asyncHandler(renewalController.index));
router.post('/renewals/:id/complete', requireAuth, requireTenant, requirePermission('renewals.manage'), asyncHandler(renewalController.markRenewed));
router.post('/renewals/:id/status', requireAuth, requireTenant, requirePermission('renewals.manage'), asyncHandler(renewalController.updateStatus));

// Premium Management
router.get('/premiums', requireAuth, requireTenant, requirePermission('premiums.view'), asyncHandler(premiumController.index));
router.get('/premiums/export', requireAuth, requireTenant, requirePermission('premiums.view'), asyncHandler(premiumController.exportPremiums));
router.post('/premiums', requireAuth, requireTenant, requirePermission('premiums.manage'), asyncHandler(premiumController.store));
router.post('/premiums/:id/confirm', requireAuth, requireTenant, requirePermission('premiums.manage'), asyncHandler(premiumController.confirmPayment));

// Commission Management
router.get('/commissions', requireAuth, requireTenant, requirePermission('commissions.view'), asyncHandler(commissionController.index));
router.get('/commissions/export', requireAuth, requireTenant, requirePermission('commissions.view'), asyncHandler(commissionController.exportCommissions));
router.post('/commissions', requireAuth, requireTenant, requirePermission('commissions.manage'), asyncHandler(commissionController.store));
router.post('/commissions/:id/status', requireAuth, requireTenant, requirePermission('commissions.approve'), asyncHandler(commissionController.updateStatus));

// Claims Management
router.get('/claims', requireAuth, requireTenant, requirePermission('claims.view'), asyncHandler(claimController.index));
router.get('/claims/:id', requireAuth, requireTenant, requirePermission('claims.view'), asyncHandler(claimController.show));
router.post('/claims', requireAuth, requireTenant, requirePermission('claims.manage'), asyncHandler(claimController.store));
router.post('/claims/:id/status', requireAuth, requireTenant, requirePermission('claims.manage'), asyncHandler(claimController.updateStatus));
router.post('/claims/:id/notes', requireAuth, requireTenant, requirePermission('claims.manage'), asyncHandler(claimController.addNote));

// Private Document Management (never exposed via public static URLs)
router.post('/documents', requireAuth, requireTenant, requirePermission('documents.upload'), uploadPrivateDocument().single('file'), asyncHandler(documentController.upload));
router.get('/documents/:id/download', requireAuth, requireTenant, requirePermission('documents.view'), asyncHandler(documentController.download));
router.get('/documents/:id/view', requireAuth, requireTenant, requirePermission('documents.view'), asyncHandler(documentController.view));
router.post('/documents/:id/verify', requireAuth, requireTenant, requirePermission('documents.verify'), asyncHandler(documentController.verify));
router.post('/documents/:id/delete', requireAuth, requireTenant, requirePermission('documents.delete'), asyncHandler(documentController.destroy));

// Attendance & Daily Work Summary
router.get('/attendance', requireAuth, requireTenant, requirePermission('attendance.view'), asyncHandler(attendanceController.index));
router.post('/attendance/check-in', requireAuth, requireTenant, requirePermission('attendance.manage'), asyncHandler(attendanceController.checkIn));
router.post('/attendance/check-out', requireAuth, requireTenant, requirePermission('attendance.manage'), asyncHandler(attendanceController.checkOut));
router.post('/attendance/manual', requireAuth, requireTenant, requirePermission('attendance.manage'), asyncHandler(attendanceController.markManual));

// Activity & Audit Logs (read-only)
router.get('/activity-logs', requireAuth, requireTenant, requirePermission('audit.view'), asyncHandler(activityLogController.index));

module.exports = router;
