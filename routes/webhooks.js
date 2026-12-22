const express = require('express');
const router = express.Router();
const asyncHandler = require('../utils/asyncHandler');
const { webhookLimiter } = require('../middleware/rateLimit');
const commsController = require('../controllers/commsController');
const callController = require('../controllers/callController');

router.use(webhookLimiter);

// Official WhatsApp Business Cloud API webhook
router.get('/whatsapp', commsController.verifyWhatsAppWebhook);
router.post('/whatsapp', asyncHandler(commsController.handleWhatsAppWebhook));

// Future Android / Cloud Telephony call sync webhook (HMAC-SHA256 verified)
router.post('/telephony', asyncHandler(callController.telephonyWebhook));

module.exports = router;
