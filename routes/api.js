const express = require('express');
const router = express.Router();

const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const { requireAuth } = require('../middleware/auth');
const { requirePermission, requireTenant } = require('../middleware/rbac');
const { validate } = require('../middleware/validate');
const { apiLimiter } = require('../middleware/rateLimit');

const { leadCreateSchema, leadUpdateSchema, customerSchema, callLogSchema, followUpSchema, saleSchema } = require('../validators/crmValidators');

const authController = require('../controllers/authController');
const dashboardController = require('../controllers/dashboardController');
const leadController = require('../controllers/leadController');
const customerController = require('../controllers/customerController');
const callController = require('../controllers/callController');
const followUpController = require('../controllers/followUpController');
const saleController = require('../controllers/saleController');
const notificationController = require('../controllers/notificationController');
const commsController = require('../controllers/commsController');

router.use(apiLimiter);

// Health check (unauthenticated, no sensitive data)
router.get('/health', (_req, res) => ApiResponse.success(res, { status: 'ok', uptime: process.uptime() }, 'INSURVEXA API healthy'));

// User preferences
router.post('/me/theme', requireAuth, asyncHandler(authController.toggleTheme));

// Notifications
router.get('/notifications', requireAuth, asyncHandler(notificationController.apiList));
router.post('/notifications/:id/read', requireAuth, asyncHandler(notificationController.apiMarkRead));
router.post('/notifications/read-all', requireAuth, asyncHandler(notificationController.apiMarkAllRead));

// Dashboard metrics
router.get('/dashboard', requireAuth, requireTenant, asyncHandler(dashboardController.apiMetrics));

// Leads REST API
router.get('/leads', requireAuth, requireTenant, requirePermission('leads.view'), asyncHandler(leadController.apiList));
router.post('/leads', requireAuth, requireTenant, requirePermission('leads.create'), validate(leadCreateSchema), asyncHandler(leadController.store));
router.patch('/leads/:id', requireAuth, requireTenant, requirePermission('leads.update'), validate(leadUpdateSchema), asyncHandler(leadController.update));
router.patch('/leads/:id/status', requireAuth, requireTenant, requirePermission('leads.update'), asyncHandler(leadController.updateStatus));
router.post('/leads/:id/convert', requireAuth, requireTenant, requirePermission('leads.convert'), asyncHandler(leadController.convert));
router.delete('/leads/:id', requireAuth, requireTenant, requirePermission('leads.delete'), asyncHandler(leadController.destroy));
router.post('/leads/bulk-assign', requireAuth, requireTenant, requirePermission('leads.assign'), asyncHandler(leadController.bulkAssign));

// Customers REST API
router.post('/customers', requireAuth, requireTenant, requirePermission('customers.create'), validate(customerSchema), asyncHandler(customerController.store));
router.patch('/customers/:id', requireAuth, requireTenant, requirePermission('customers.update'), validate(customerSchema.partial()), asyncHandler(customerController.update));

// Calls REST API
router.post('/calls', requireAuth, requireTenant, requirePermission('calls.create'), validate(callLogSchema), asyncHandler(callController.store));

// Follow-ups REST API
router.post('/follow-ups', requireAuth, requireTenant, requirePermission('followups.manage'), validate(followUpSchema), asyncHandler(followUpController.store));
router.post('/follow-ups/:id/complete', requireAuth, requireTenant, requirePermission('followups.manage'), asyncHandler(followUpController.complete));

// Sales REST API
router.post('/sales', requireAuth, requireTenant, requirePermission('sales.manage'), validate(saleSchema), asyncHandler(saleController.store));

// Communications REST API
router.post('/comms/whatsapp/send', requireAuth, requireTenant, requirePermission('comms.send'), asyncHandler(commsController.sendWhatsApp));
router.post('/comms/email/send', requireAuth, requireTenant, requirePermission('comms.send'), asyncHandler(commsController.sendOrgEmail));

module.exports = router;
