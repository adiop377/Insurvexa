async function provisionDefaultOrgData(organizationId, transaction = null) {
  const { LeadStatus, LeadSource, EmailTemplate, WhatsAppTemplate } = require('../models');
  const opts = transaction ? { transaction } : {};

  const statuses = [
    { name: 'New', slug: 'new', color: '#6366f1', sort_order: 1, is_default: true },
    { name: 'Contacted', slug: 'contacted', color: '#0ea5e9', sort_order: 2 },
    { name: 'Interested', slug: 'interested', color: '#8b5cf6', sort_order: 3 },
    { name: 'Follow-up Required', slug: 'follow_up_required', color: '#f59e0b', sort_order: 4 },
    { name: 'Not Interested', slug: 'not_interested', color: '#64748b', sort_order: 5 },
    { name: 'Converted', slug: 'converted', color: '#10b981', sort_order: 6, is_won: true },
    { name: 'Lost', slug: 'lost', color: '#ef4444', sort_order: 7, is_lost: true },
  ];

  const sources = [
    { name: 'Website', slug: 'website' },
    { name: 'Facebook Ads', slug: 'facebook_ads' },
    { name: 'Google Ads', slug: 'google_ads' },
    { name: 'Referral', slug: 'referral' },
    { name: 'Cold Call', slug: 'cold_call' },
    { name: 'WhatsApp', slug: 'whatsapp' },
    { name: 'Walk-in', slug: 'walk_in' },
  ];

  await LeadStatus.bulkCreate(statuses.map((s) => ({ organization_id: organizationId, ...s })), opts);
  await LeadSource.bulkCreate(sources.map((s) => ({ organization_id: organizationId, ...s })), opts);

  await EmailTemplate.bulkCreate([
    {
      organization_id: organizationId, name: 'Welcome Lead', slug: 'welcome_lead',
      subject: 'Welcome to {{organization_name}}, {{name}}!',
      body_html: '<p>Hi {{name}},</p><p>Thank you for contacting {{organization_name}}. Our team will reach out shortly.</p>',
      body_text: 'Hi {{name}}, thank you for contacting {{organization_name}}.',
      category: 'welcome', variables: ['name', 'organization_name'],
    },
    {
      organization_id: organizationId, name: 'Follow-up Reminder', slug: 'follow_up_reminder',
      subject: 'Following up - {{organization_name}}',
      body_html: '<p>Hi {{name}},</p><p>Just following up regarding your inquiry with {{organization_name}}.</p>',
      body_text: 'Hi {{name}}, just following up regarding your inquiry.',
      category: 'follow_up', variables: ['name', 'organization_name'],
    },
    {
      organization_id: organizationId, name: 'Sale Confirmation', slug: 'sale_confirmation',
      subject: 'Order Confirmation - {{sale_code}}',
      body_html: '<p>Hi {{name}},</p><p>Your deal {{sale_code}} for {{amount}} is confirmed. Thank you!</p>',
      body_text: 'Your deal {{sale_code}} for {{amount}} is confirmed.',
      category: 'sale_confirmation', variables: ['name', 'sale_code', 'amount'],
    },
  ], opts);

  await WhatsAppTemplate.bulkCreate([
    { organization_id: organizationId, name: 'Welcome Message', slug: 'welcome_message', category: 'welcome', body_text: 'Hello {{name}}, welcome to {{organization_name}}! How can we help you today?' },
    { organization_id: organizationId, name: 'Follow-up Reminder', slug: 'follow_up_reminder', category: 'follow_up', body_text: 'Hi {{name}}, following up on your inquiry with {{organization_name}}.' },
    { organization_id: organizationId, name: 'Appointment Reminder', slug: 'appointment_reminder', category: 'appointment', body_text: 'Reminder: Your appointment with {{organization_name}} is on {{date_time}}.' },
    { organization_id: organizationId, name: 'Thank You', slug: 'thank_you_message', category: 'thank_you', body_text: 'Thank you for speaking with us, {{name}}!' },
    { organization_id: organizationId, name: 'Sales Confirmation', slug: 'sales_confirmation', category: 'sale_confirmation', body_text: 'Thank you {{name}}! Your order {{sale_code}} ({{amount}}) is confirmed.' },
  ], opts);
}

module.exports = { provisionDefaultOrgData };
