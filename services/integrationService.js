const { Integration } = require('../models');
const { encrypt, decrypt, maskSecret } = require('../utils/crypto');

async function getIntegration(organizationId, provider, { includeSecrets = false } = {}) {
  const record = await Integration.findOne({
    where: { organization_id: organizationId, provider },
  });
  if (!record) return null;

  let secrets = {};
  if (record.secrets_encrypted) {
    try {
      const decrypted = decrypt(record.secrets_encrypted);
      secrets = decrypted ? JSON.parse(decrypted) : {};
    } catch (_) {
      secrets = {};
    }
  }

  if (includeSecrets) {
    return { record, config: record.config || {}, secrets };
  }

  const maskedSecrets = {};
  for (const [k, v] of Object.entries(secrets)) {
    maskedSecrets[k] = v ? maskSecret(v) : '';
  }
  return {
    id: record.id,
    provider: record.provider,
    is_enabled: record.is_enabled,
    config: record.config || {},
    maskedSecrets,
    hasSecrets: Object.values(secrets).some(Boolean),
    last_tested_at: record.last_tested_at,
    last_test_status: record.last_test_status,
    last_test_message: record.last_test_message,
  };
}

async function saveIntegration(organizationId, provider, { is_enabled, config = {}, secrets = {} }) {
  const existing = await Integration.findOne({
    where: { organization_id: organizationId, provider },
  });

  let mergedSecrets = {};
  if (existing && existing.secrets_encrypted) {
    try {
      const dec = decrypt(existing.secrets_encrypted);
      mergedSecrets = dec ? JSON.parse(dec) : {};
    } catch (_) {
      mergedSecrets = {};
    }
  }

  // Only overwrite secret keys that were explicitly supplied (non-empty)
  for (const [key, val] of Object.entries(secrets)) {
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      mergedSecrets[key] = String(val).trim();
    }
  }

  const encrypted = Object.keys(mergedSecrets).length
    ? encrypt(JSON.stringify(mergedSecrets))
    : null;

  if (existing) {
    await existing.update({
      is_enabled: is_enabled !== undefined ? Boolean(is_enabled) : existing.is_enabled,
      config: { ...(existing.config || {}), ...config },
      secrets_encrypted: encrypted,
    });
    return existing;
  }

  return Integration.create({
    organization_id: organizationId,
    provider,
    is_enabled: Boolean(is_enabled),
    config,
    secrets_encrypted: encrypted,
  });
}

async function recordTestResult(organizationId, provider, status, message) {
  await Integration.update(
    {
      last_tested_at: new Date(),
      last_test_status: status,
      last_test_message: message,
    },
    { where: { organization_id: organizationId, provider } }
  );
}

module.exports = { getIntegration, saveIntegration, recordTestResult };
