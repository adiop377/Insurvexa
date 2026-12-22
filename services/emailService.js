const nodemailer = require('nodemailer');
const { EmailLog, EmailTemplate } = require('../models');
const { getIntegration, recordTestResult } = require('./integrationService');
const { interpolateTemplate } = require('../utils/helpers');
const env = require('../config/env');
const logger = require('../config/logger');

async function resolveSmtpSettings(organizationId) {
  if (organizationId) {
    const intg = await getIntegration(organizationId, 'smtp', { includeSecrets: true });
    if (intg && intg.record.is_enabled && intg.config.host && intg.secrets.password) {
      return {
        source: 'organization',
        host: intg.config.host,
        port: Number(intg.config.port) || 587,
        secure: Boolean(intg.config.secure),
        user: intg.config.user || '',
        password: intg.secrets.password,
        fromName: intg.config.from_name || 'INSURVEXA',
        fromEmail: intg.config.from_email || intg.config.user,
      };
    }
  }

  if (env.smtp.host && env.smtp.password) {
    return {
      source: 'global',
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      user: env.smtp.user,
      password: env.smtp.password,
      fromName: env.smtp.fromName,
      fromEmail: env.smtp.fromEmail,
    };
  }

  return null;
}

function buildTransporter(smtp) {
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.user ? { user: smtp.user, pass: smtp.password } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}

async function sendEmail({
  organizationId,
  to,
  subject,
  html,
  text,
  templateId = null,
  leadId = null,
  customerId = null,
  sentBy = null,
}) {
  if (!to) return { sent: false, status: 'skipped', reason: 'Recipient email is empty' };

  const smtp = await resolveSmtpSettings(organizationId);
  if (!smtp) {
    const log = organizationId
      ? await EmailLog.create({
          organization_id: organizationId,
          template_id: templateId,
          lead_id: leadId,
          customer_id: customerId,
          sent_by: sentBy,
          to_email: to,
          subject,
          body_preview: (text || html || '').replace(/<[^>]+>/g, '').slice(0, 300),
          status: 'skipped',
          error_message: 'SMTP credentials are not configured for this organization or globally.',
        })
      : null;
    return { sent: false, status: 'skipped', reason: 'SMTP not configured', log };
  }

  const transporter = buildTransporter(smtp);
  try {
    const info = await transporter.sendMail({
      from: `"${smtp.fromName}" <${smtp.fromEmail}>`,
      to,
      subject,
      text: text || (html ? html.replace(/<[^>]+>/g, '') : ''),
      html,
    });

    const log = organizationId
      ? await EmailLog.create({
          organization_id: organizationId,
          template_id: templateId,
          lead_id: leadId,
          customer_id: customerId,
          sent_by: sentBy,
          to_email: to,
          subject,
          body_preview: (text || html || '').replace(/<[^>]+>/g, '').slice(0, 300),
          status: 'sent',
          provider_message_id: info.messageId || null,
          sent_at: new Date(),
        })
      : null;

    return { sent: true, status: 'sent', messageId: info.messageId, log };
  } catch (err) {
    logger.error('Email sending failed', { error: err.message, to, organizationId });
    const log = organizationId
      ? await EmailLog.create({
          organization_id: organizationId,
          template_id: templateId,
          lead_id: leadId,
          customer_id: customerId,
          sent_by: sentBy,
          to_email: to,
          subject,
          body_preview: (text || html || '').replace(/<[^>]+>/g, '').slice(0, 300),
          status: 'failed',
          error_message: err.message,
        })
      : null;
    return { sent: false, status: 'failed', reason: err.message, log };
  }
}

async function sendTemplateEmail({ organizationId, templateSlug, to, variables = {}, leadId = null, customerId = null, sentBy = null }) {
  const tpl = await EmailTemplate.findOne({
    where: { organization_id: organizationId, slug: templateSlug, is_active: true },
  });
  if (!tpl) {
    return { sent: false, status: 'skipped', reason: `Email template "${templateSlug}" not found.` };
  }

  return sendEmail({
    organizationId,
    to,
    subject: interpolateTemplate(tpl.subject, variables),
    html: interpolateTemplate(tpl.body_html, variables),
    text: interpolateTemplate(tpl.body_text || '', variables),
    templateId: tpl.id,
    leadId,
    customerId,
    sentBy,
  });
}

async function testSmtpConnection(organizationId, testToEmail) {
  const smtp = await resolveSmtpSettings(organizationId);
  if (!smtp) {
    await recordTestResult(organizationId, 'smtp', 'failed', 'SMTP credentials are not configured.');
    return { ok: false, message: 'SMTP credentials are not configured. Save host, port, user, and password first.' };
  }

  const transporter = buildTransporter(smtp);
  try {
    await transporter.verify();
    if (testToEmail) {
      await transporter.sendMail({
        from: `"${smtp.fromName}" <${smtp.fromEmail}>`,
        to: testToEmail,
        subject: 'INSURVEXA — SMTP Test Email',
        text: 'This confirms your SMTP email configuration is working properly.',
      });
    }
    const msg = testToEmail ? `SMTP verified and test email sent to ${testToEmail}.` : 'SMTP connection verified.';
    await recordTestResult(organizationId, 'smtp', 'success', msg);
    return { ok: true, message: msg };
  } catch (err) {
    await recordTestResult(organizationId, 'smtp', 'failed', err.message);
    return { ok: false, message: `SMTP test failed: ${err.message}` };
  }
}

module.exports = { resolveSmtpSettings, sendEmail, sendTemplateEmail, testSmtpConnection };
