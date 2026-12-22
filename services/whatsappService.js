const { WhatsAppMessage, WhatsAppTemplate } = require('../models');
const { getIntegration, recordTestResult } = require('./integrationService');
const { toWhatsAppPhone, buildWhatsAppClickToChat } = require('../utils/phone');
const { interpolateTemplate } = require('../utils/helpers');
const env = require('../config/env');
const logger = require('../config/logger');

async function resolveWhatsAppCredentials(organizationId) {
  const intg = await getIntegration(organizationId, 'whatsapp_cloud', { includeSecrets: true });
  if (!intg || !intg.record.is_enabled) return null;
  const phoneNumberId = intg.config.phone_number_id;
  const accessToken = intg.secrets.access_token;
  if (!phoneNumberId || !accessToken) return null;
  return {
    phoneNumberId,
    businessAccountId: intg.config.business_account_id || '',
    apiVersion: intg.config.api_version || env.whatsapp.apiVersion || 'v21.0',
    accessToken,
    verifyToken: intg.secrets.verify_token || env.whatsapp.webhookVerifyToken || '',
  };
}

async function logClickToChat({ organizationId, phone, message, templateId = null, leadId = null, customerId = null, sentBy = null }) {
  const waUrl = buildWhatsAppClickToChat(phone, message);
  const record = await WhatsAppMessage.create({
    organization_id: organizationId,
    template_id: templateId,
    lead_id: leadId,
    customer_id: customerId,
    sent_by: sentBy,
    phone_number: toWhatsAppPhone(phone),
    direction: 'outbound',
    channel: 'click_to_chat',
    message_body: message,
    status: 'opened',
    sent_at: new Date(),
  });
  return { url: waUrl, record };
}

async function sendCloudApiMessage({
  organizationId,
  phone,
  messageBody = '',
  templateSlug = null,
  templateId = null,
  variables = {},
  leadId = null,
  customerId = null,
  sentBy = null,
  hasConsent = true,
}) {
  const waPhone = toWhatsAppPhone(phone);
  if (!waPhone) return { sent: false, status: 'skipped', reason: 'Invalid phone number' };

  if (!hasConsent) {
    const record = await WhatsAppMessage.create({
      organization_id: organizationId,
      template_id: templateId,
      lead_id: leadId,
      customer_id: customerId,
      sent_by: sentBy,
      phone_number: waPhone,
      direction: 'outbound',
      channel: 'cloud_api',
      message_body: messageBody || templateSlug || 'Template message',
      status: 'skipped',
      error_message: 'Customer has not opted in to WhatsApp messages.',
    });
    return { sent: false, status: 'skipped', reason: 'Recipient has opted out of WhatsApp.', record };
  }

  let tpl = null;
  if (templateSlug || templateId) {
    tpl = await WhatsAppTemplate.findOne({
      where: {
        organization_id: organizationId,
        ...(templateId ? { id: templateId } : { slug: templateSlug }),
        is_active: true,
      },
    });
  }

  const finalBody = messageBody || (tpl ? interpolateTemplate(tpl.body_text, variables) : '');
  const creds = await resolveWhatsAppCredentials(organizationId);

  if (!creds) {
    const record = await WhatsAppMessage.create({
      organization_id: organizationId,
      template_id: tpl ? tpl.id : templateId,
      lead_id: leadId,
      customer_id: customerId,
      sent_by: sentBy,
      phone_number: waPhone,
      direction: 'outbound',
      channel: 'cloud_api',
      message_body: finalBody,
      status: 'skipped',
      error_message: 'WhatsApp Business Cloud API credentials are not configured. Use Click-to-Chat instead.',
    });
    return {
      sent: false,
      status: 'skipped',
      reason: 'WhatsApp Business Cloud API credentials not configured.',
      clickToChatUrl: buildWhatsAppClickToChat(phone, finalBody),
      record,
    };
  }

  const endpoint = `https://graph.facebook.com/${creds.apiVersion}/${creds.phoneNumberId}/messages`;
  const payload = tpl && tpl.provider_template_name && tpl.is_approved
    ? {
        messaging_product: 'whatsapp',
        to: waPhone,
        type: 'template',
        template: {
          name: tpl.provider_template_name,
          language: { code: tpl.language_code || 'en_US' },
          components: Object.keys(variables).length
            ? [{ type: 'body', parameters: Object.values(variables).map((v) => ({ type: 'text', text: String(v) })) }]
            : undefined,
        },
      }
    : {
        messaging_product: 'whatsapp',
        to: waPhone,
        type: 'text',
        text: { preview_url: false, body: finalBody },
      };

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = (data.error && data.error.message) || `WhatsApp API returned HTTP ${res.status}`;
      const record = await WhatsAppMessage.create({
        organization_id: organizationId,
        template_id: tpl ? tpl.id : null,
        lead_id: leadId,
        customer_id: customerId,
        sent_by: sentBy,
        phone_number: waPhone,
        direction: 'outbound',
        channel: 'cloud_api',
        message_body: finalBody,
        status: 'failed',
        error_message: errMsg,
      });
      return { sent: false, status: 'failed', reason: errMsg, record };
    }

    const msgId = data.messages && data.messages[0] ? data.messages[0].id : null;
    const record = await WhatsAppMessage.create({
      organization_id: organizationId,
      template_id: tpl ? tpl.id : null,
      lead_id: leadId,
      customer_id: customerId,
      sent_by: sentBy,
      phone_number: waPhone,
      direction: 'outbound',
      channel: 'cloud_api',
      message_body: finalBody,
      status: 'sent',
      provider_message_id: msgId,
      sent_at: new Date(),
    });
    return { sent: true, status: 'sent', messageId: msgId, record };
  } catch (err) {
    logger.error('WhatsApp Cloud API call failed', { error: err.message, organizationId });
    const record = await WhatsAppMessage.create({
      organization_id: organizationId,
      template_id: tpl ? tpl.id : null,
      lead_id: leadId,
      customer_id: customerId,
      sent_by: sentBy,
      phone_number: waPhone,
      direction: 'outbound',
      channel: 'cloud_api',
      message_body: finalBody,
      status: 'failed',
      error_message: err.message,
    });
    return { sent: false, status: 'failed', reason: err.message, record };
  }
}

async function testWhatsAppConnection(organizationId) {
  const creds = await resolveWhatsAppCredentials(organizationId);
  if (!creds) {
    await recordTestResult(organizationId, 'whatsapp_cloud', 'failed', 'WhatsApp API credentials not configured.');
    return { ok: false, message: 'Save Phone Number ID, Access Token, and enable the integration first.' };
  }

  try {
    const url = `https://graph.facebook.com/${creds.apiVersion}/${creds.phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${creds.accessToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = (data.error && data.error.message) || `HTTP ${res.status}`;
      await recordTestResult(organizationId, 'whatsapp_cloud', 'failed', msg);
      return { ok: false, message: `WhatsApp API test failed: ${msg}` };
    }
    const msg = `Connected to ${data.verified_name || 'WhatsApp Business'} (${data.display_phone_number || creds.phoneNumberId}).`;
    await recordTestResult(organizationId, 'whatsapp_cloud', 'success', msg);
    return { ok: true, message: msg, meta: data };
  } catch (err) {
    await recordTestResult(organizationId, 'whatsapp_cloud', 'failed', err.message);
    return { ok: false, message: `Connection error: ${err.message}` };
  }
}

async function processWebhookStatuses(payload = {}) {
  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  let updated = 0;
  for (const entry of entries) {
    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    for (const change of changes) {
      const statuses = change.value && Array.isArray(change.value.statuses) ? change.value.statuses : [];
      for (const s of statuses) {
        if (!s.id || !s.status) continue;
        const allowed = new Set(['sent', 'delivered', 'read', 'failed']);
        if (!allowed.has(s.status)) continue;
        const patch = { status: s.status };
        if (s.status === 'delivered') patch.delivered_at = new Date();
        if (s.status === 'read') patch.read_at = new Date();
        if (s.status === 'failed' && s.errors && s.errors[0]) {
          patch.error_message = s.errors[0].title || s.errors[0].message || 'Delivery failed';
        }
        const [count] = await WhatsAppMessage.update(patch, { where: { provider_message_id: s.id } });
        updated += count;
      }
    }
  }
  return updated;
}

module.exports = {
  resolveWhatsAppCredentials,
  logClickToChat,
  sendCloudApiMessage,
  testWhatsAppConnection,
  processWebhookStatuses,
};
