const { Organization, LeadStatus, LeadSource, Role, Permission } = require('../models');
const { getIntegration, saveIntegration } = require('../services/integrationService');
const { testSmtpConnection } = require('../services/emailService');
const { testWhatsAppConnection } = require('../services/whatsappService');
const { slugify } = require('../utils/helpers');
const AppError = require('../utils/AppError');

async function index(req, res) {
  const org = await Organization.findByPk(req.tenantId);
  const [statuses, sources, smtp, whatsapp, telephony, roles] = await Promise.all([
    LeadStatus.findAll({ where: { organization_id: req.tenantId }, order: [['sort_order', 'ASC']] }),
    LeadSource.findAll({ where: { organization_id: req.tenantId }, order: [['name', 'ASC']] }),
    getIntegration(req.tenantId, 'smtp'),
    getIntegration(req.tenantId, 'whatsapp_cloud'),
    getIntegration(req.tenantId, 'telephony'),
    Role.findAll({ include: [{ model: Permission, as: 'permissions', through: { attributes: [] } }], order: [['name', 'ASC']] }),
  ]);

  return res.render('settings/index', {
    title: 'Organization Settings',
    org,
    statuses,
    sources,
    smtp,
    whatsapp,
    telephony,
    roles,
    tab: req.query.tab || 'profile',
  });
}

async function updateProfile(req, res) {
  const org = await Organization.findByPk(req.tenantId);
  if (!org) throw AppError.notFound('Organization not found.');
  const currencyMap = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AED: 'د.إ' };
  const currency = req.body.currency || org.currency;

  const patch = {
    name: req.body.name || org.name,
    industry: req.body.industry || org.industry,
    email: req.body.email || null,
    phone: req.body.phone || null,
    website: req.body.website || null,
    address: req.body.address || null,
    city: req.body.city || null,
    state: req.body.state || null,
    country: req.body.country || org.country,
    timezone: req.body.timezone || org.timezone,
    currency,
    currency_symbol: currencyMap[currency] || org.currency_symbol,
  };
  if (req.file) {
    patch.logo_url = `/uploads/logos/${req.file.filename}`;
  }
  await org.update(patch);
  req.session.flash = { type: 'success', message: 'Organization profile updated.' };
  return res.redirect('/settings?tab=profile');
}

async function addStatus(req, res) {
  const { name, color, sort_order, is_won, is_lost } = req.body;
  if (!name) throw AppError.badRequest('Status name is required.');
  await LeadStatus.create({
    organization_id: req.tenantId,
    name: name.trim(),
    slug: slugify(name).replace(/-/g, '_'),
    color: color || '#6366f1',
    sort_order: parseInt(sort_order, 10) || 10,
    is_won: is_won === 'on' || is_won === 'true',
    is_lost: is_lost === 'on' || is_lost === 'true',
  });
  req.session.flash = { type: 'success', message: 'Lead status added.' };
  return res.redirect('/settings?tab=pipeline');
}

async function deleteStatus(req, res) {
  const status = await LeadStatus.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!status) throw AppError.notFound('Status not found.');
  await status.destroy();
  req.session.flash = { type: 'success', message: 'Lead status deleted.' };
  return res.redirect('/settings?tab=pipeline');
}

async function addSource(req, res) {
  const { name } = req.body;
  if (!name) throw AppError.badRequest('Source name is required.');
  await LeadSource.create({
    organization_id: req.tenantId,
    name: name.trim(),
    slug: slugify(name).replace(/-/g, '_'),
  });
  req.session.flash = { type: 'success', message: 'Lead source added.' };
  return res.redirect('/settings?tab=pipeline');
}

async function deleteSource(req, res) {
  const src = await LeadSource.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!src) throw AppError.notFound('Source not found.');
  await src.destroy();
  req.session.flash = { type: 'success', message: 'Lead source deleted.' };
  return res.redirect('/settings?tab=pipeline');
}

async function saveSmtp(req, res) {
  await saveIntegration(req.tenantId, 'smtp', {
    is_enabled: req.body.is_enabled === 'on' || req.body.is_enabled === 'true',
    config: {
      host: req.body.host || '',
      port: Number(req.body.port) || 587,
      secure: req.body.secure === 'on' || req.body.secure === 'true',
      user: req.body.user || '',
      from_name: req.body.from_name || '',
      from_email: req.body.from_email || '',
    },
    secrets: { password: req.body.password || '' },
  });
  req.session.flash = { type: 'success', message: 'SMTP settings saved securely (encrypted).' };
  return res.redirect('/settings?tab=email');
}

async function testSmtp(req, res) {
  const result = await testSmtpConnection(req.tenantId, req.body.test_email || req.user.email);
  req.session.flash = { type: result.ok ? 'success' : 'error', message: result.message };
  return res.redirect('/settings?tab=email');
}

async function saveWhatsApp(req, res) {
  await saveIntegration(req.tenantId, 'whatsapp_cloud', {
    is_enabled: req.body.is_enabled === 'on' || req.body.is_enabled === 'true',
    config: {
      phone_number_id: req.body.phone_number_id || '',
      business_account_id: req.body.business_account_id || '',
      api_version: req.body.api_version || 'v21.0',
    },
    secrets: {
      access_token: req.body.access_token || '',
      verify_token: req.body.verify_token || '',
    },
  });
  req.session.flash = { type: 'success', message: 'WhatsApp Business Cloud API settings saved securely.' };
  return res.redirect('/settings?tab=whatsapp');
}

async function testWhatsApp(req, res) {
  const result = await testWhatsAppConnection(req.tenantId);
  req.session.flash = { type: result.ok ? 'success' : 'error', message: result.message };
  return res.redirect('/settings?tab=whatsapp');
}

async function saveTelephony(req, res) {
  await saveIntegration(req.tenantId, 'telephony', {
    is_enabled: req.body.is_enabled === 'on' || req.body.is_enabled === 'true',
    config: {
      provider_name: req.body.provider_name || 'custom_webhook',
      recording_enabled: req.body.recording_enabled === 'on' || req.body.recording_enabled === 'true',
    },
    secrets: { api_key: req.body.api_key || '' },
  });
  req.session.flash = { type: 'success', message: 'Telephony integration configuration saved.' };
  return res.redirect('/settings?tab=telephony');
}

module.exports = {
  index,
  updateProfile,
  addStatus,
  deleteStatus,
  addSource,
  deleteSource,
  saveSmtp,
  testSmtp,
  saveWhatsApp,
  testWhatsApp,
  saveTelephony,
};
