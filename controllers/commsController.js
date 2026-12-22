const {
  WhatsAppTemplate,
  WhatsAppMessage,
  EmailTemplate,
  EmailLog,
  Lead,
  Customer,
} = require('../models');
const {
  logClickToChat,
  sendCloudApiMessage,
  processWebhookStatuses,
  resolveWhatsAppCredentials,
} = require('../services/whatsappService');
const { sendEmail, resolveSmtpSettings } = require('../services/emailService');
const { verifyHmacSha256 } = require('../utils/crypto');
const { interpolateTemplate, slugify } = require('../utils/helpers');
const { formatDateTime } = require('../utils/dates');
const env = require('../config/env');
const ApiResponse = require('../utils/ApiResponse');
const AppError = require('../utils/AppError');

async function index(req, res) {
  const [waTemplates, waMessages, emailTemplates, emailLogs, waCreds, smtpCfg] = await Promise.all([
    WhatsAppTemplate.findAll({ where: { organization_id: req.tenantId }, order: [['name', 'ASC']] }),
    WhatsAppMessage.findAll({
      where: { organization_id: req.tenantId },
      include: [
        { model: Lead, as: 'lead', attributes: ['id', 'full_name'] },
        { model: Customer, as: 'customer', attributes: ['id', 'full_name'] },
      ],
      order: [['created_at', 'DESC']],
      limit: 40,
    }),
    EmailTemplate.findAll({ where: { organization_id: req.tenantId }, order: [['name', 'ASC']] }),
    EmailLog.findAll({ where: { organization_id: req.tenantId }, order: [['created_at', 'DESC']], limit: 40 }),
    resolveWhatsAppCredentials(req.tenantId),
    resolveSmtpSettings(req.tenantId),
  ]);

  return res.render('comms/index', {
    title: 'WhatsApp & Email Communications',
    waTemplates,
    waMessages,
    emailTemplates,
    emailLogs,
    waConfigured: Boolean(waCreds),
    smtpConfigured: Boolean(smtpCfg),
    formatDateTime,
  });
}

async function sendWhatsApp(req, res) {
  const { phone, lead_id, customer_id, template_id, message, mode } = req.body;
  if (!phone) throw AppError.badRequest('Phone number is required.');

  let body = message || '';
  if (!body && template_id) {
    const tpl = await WhatsAppTemplate.findOne({ where: { id: template_id, organization_id: req.tenantId } });
    if (tpl) {
      let name = '';
      if (lead_id) {
        const l = await Lead.findOne({ where: { id: lead_id, organization_id: req.tenantId } });
        if (l) name = l.full_name;
      } else if (customer_id) {
        const c = await Customer.findOne({ where: { id: customer_id, organization_id: req.tenantId } });
        if (c) name = c.full_name;
      }
      body = interpolateTemplate(tpl.body_text, {
        name,
        organization_name: req.user.organization ? req.user.organization.name : 'INSURVEXA',
        employee_name: req.user.full_name,
      });
    }
  }

  if (mode === 'click_to_chat') {
    const result = await logClickToChat({
      organizationId: req.tenantId,
      phone,
      message: body,
      templateId: template_id || null,
      leadId: lead_id || null,
      customerId: customer_id || null,
      sentBy: req.user.id,
    });
    if (req.originalUrl.startsWith('/api/')) {
      return ApiResponse.success(res, result, 'Click-to-chat URL generated.');
    }
    return res.redirect(result.url);
  }

  // Official Cloud API send
  let hasConsent = true;
  if (lead_id) {
    const l = await Lead.findOne({ where: { id: lead_id, organization_id: req.tenantId } });
    if (l) hasConsent = l.whatsapp_opt_in !== false;
  } else if (customer_id) {
    const c = await Customer.findOne({ where: { id: customer_id, organization_id: req.tenantId } });
    if (c) hasConsent = c.whatsapp_opt_in !== false;
  }

  const result = await sendCloudApiMessage({
    organizationId: req.tenantId,
    phone,
    messageBody: body,
    templateId: template_id || null,
    leadId: lead_id || null,
    customerId: customer_id || null,
    sentBy: req.user.id,
    hasConsent,
  });

  if (req.originalUrl.startsWith('/api/')) {
    return ApiResponse.success(res, result, result.sent ? 'WhatsApp message sent.' : result.reason);
  }

  req.session.flash = {
    type: result.sent ? 'success' : 'error',
    message: result.sent ? 'WhatsApp message sent via Cloud API.' : `Not sent: ${result.reason}`,
  };
  return res.redirect(req.get('Referer') || '/comms');
}

async function sendOrgEmail(req, res) {
  const { to, subject, body, lead_id, customer_id, template_id } = req.body;
  if (!to || !subject) throw AppError.badRequest('Recipient email and subject are required.');

  const result = await sendEmail({
    organizationId: req.tenantId,
    to,
    subject,
    html: `<p>${String(body || '').replace(/\n/g, '<br>')}</p>`,
    text: body || '',
    templateId: template_id || null,
    leadId: lead_id || null,
    customerId: customer_id || null,
    sentBy: req.user.id,
  });

  if (req.originalUrl.startsWith('/api/')) {
    return ApiResponse.success(res, result, result.sent ? 'Email sent.' : result.reason);
  }
  req.session.flash = {
    type: result.sent ? 'success' : 'error',
    message: result.sent ? 'Email sent successfully.' : `Email not sent: ${result.reason}`,
  };
  return res.redirect(req.get('Referer') || '/comms');
}

async function storeWaTemplate(req, res) {
  const { name, category, body_text, provider_template_name, language_code, is_approved } = req.body;
  await WhatsAppTemplate.create({
    organization_id: req.tenantId,
    name,
    slug: slugify(name).replace(/-/g, '_') || `tpl_${Date.now()}`,
    category: category || 'custom',
    body_text,
    provider_template_name: provider_template_name || null,
    language_code: language_code || 'en_US',
    is_approved: is_approved === 'on' || is_approved === 'true',
  });
  req.session.flash = { type: 'success', message: 'WhatsApp template created.' };
  return res.redirect('/comms');
}

async function storeEmailTemplate(req, res) {
  const { name, category, subject, body_html } = req.body;
  await EmailTemplate.create({
    organization_id: req.tenantId,
    name,
    slug: slugify(name).replace(/-/g, '_') || `tpl_${Date.now()}`,
    category: category || 'custom',
    subject,
    body_html,
    body_text: String(body_html || '').replace(/<[^>]+>/g, ''),
  });
  req.session.flash = { type: 'success', message: 'Email template created.' };
  return res.redirect('/comms');
}

// Meta WhatsApp Webhook verification (GET)
function verifyWhatsAppWebhook(req, res) {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && env.whatsapp.webhookVerifyToken && token === env.whatsapp.webhookVerifyToken) {
    return res.status(200).send(challenge);
  }
  return res.status(403).send('Forbidden');
}

// Meta WhatsApp Webhook delivery status updates (POST)
async function handleWhatsAppWebhook(req, res) {
  if (env.whatsapp.appSecret) {
    const sig = req.headers['x-hub-signature-256'];
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
    if (!verifyHmacSha256(rawBody, sig, env.whatsapp.appSecret)) {
      return res.status(401).json({ error: 'Invalid webhook signature' });
    }
  }
  const updated = await processWebhookStatuses(req.body || {});
  return res.status(200).json({ received: true, updated });
}

module.exports = {
  index,
  sendWhatsApp,
  sendOrgEmail,
  storeWaTemplate,
  storeEmailTemplate,
  verifyWhatsAppWebhook,
  handleWhatsAppWebhook,
};
