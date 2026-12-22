const fs = require('fs');
const path = require('path');
const { Document } = require('../models');
const { PRIVATE_DOCS_DIR } = require('../config/multer');
const { logActivity } = require('../services/auditService');
const AppError = require('../utils/AppError');

async function upload(req, res) {
  if (!req.file) throw AppError.badRequest('Please select a valid document file (PDF, JPG, PNG, WebP, DOC/DOCX, max 10MB).');

  const { entity_type, entity_id, doc_type, title } = req.body;
  if (!['customer', 'policy', 'claim'].includes(entity_type) || !entity_id) {
    fs.unlink(req.file.path, () => {});
    throw AppError.badRequest('Invalid entity target for document.');
  }

  const allowedTypes = ['pan', 'aadhaar', 'address_proof', 'photo', 'policy_doc', 'receipt', 'claim_doc', 'other'];
  const finalType = allowedTypes.includes(doc_type) ? doc_type : 'other';

  const doc = await Document.create({
    organization_id: req.tenantId,
    entity_type,
    entity_id,
    doc_type: finalType,
    title: (title && title.trim()) || req.file.originalname,
    original_name: path.basename(req.file.originalname),
    stored_name: req.file.filename,
    mime_type: req.file.mimetype,
    size_bytes: req.file.size,
    verification_status: 'pending',
    uploaded_by: req.user.id,
  });

  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: entity_type,
    entityId: entity_id,
    action: 'document_uploaded',
    description: `Document "${doc.title}" (${finalType}) uploaded.`,
    newValues: { doc_type: finalType, original_name: doc.original_name },
    ipAddress: req.ip,
  });

  req.session.flash = { type: 'success', message: `Document "${doc.title}" uploaded securely.` };
  return res.redirect(req.get('Referer') || '/dashboard');
}

function resolveSafeDocPath(storedName) {
  const safeName = path.basename(storedName);
  const fullPath = path.resolve(PRIVATE_DOCS_DIR, safeName);
  if (!fullPath.startsWith(PRIVATE_DOCS_DIR + path.sep)) {
    throw AppError.forbidden('Invalid file path.');
  }
  return fullPath;
}

async function streamDocument(req, res, asAttachment = true) {
  const doc = await Document.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!doc) throw AppError.notFound('Document not found.');

  const fullPath = resolveSafeDocPath(doc.stored_name);
  if (!fs.existsSync(fullPath)) throw AppError.notFound('Document file missing on server.');

  res.setHeader('Content-Type', doc.mime_type || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  const safeOrig = doc.original_name.replace(/[\r\n"]/g, '_');
  res.setHeader('Content-Disposition', `${asAttachment ? 'attachment' : 'inline'}; filename="${safeOrig}"`);

  return fs.createReadStream(fullPath).pipe(res);
}

const download = (req, res) => streamDocument(req, res, true);
const view = (req, res) => streamDocument(req, res, false);

async function verify(req, res) {
  const doc = await Document.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!doc) throw AppError.notFound('Document not found.');
  const { verification_status, verification_remarks } = req.body;
  if (!['verified', 'rejected', 'pending'].includes(verification_status)) {
    throw AppError.badRequest('Invalid verification status.');
  }
  const oldStatus = doc.verification_status;
  await doc.update({
    verification_status,
    verification_remarks: verification_remarks || null,
    verified_by: req.user.id,
    verified_at: new Date(),
  });

  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: doc.entity_type,
    entityId: doc.entity_id,
    action: 'document_verified',
    description: `Document "${doc.title}" marked ${verification_status}.`,
    oldValues: { verification_status: oldStatus },
    newValues: { verification_status },
    ipAddress: req.ip,
  });

  req.session.flash = { type: 'success', message: `Document marked ${verification_status}.` };
  return res.redirect(req.get('Referer') || '/dashboard');
}

async function destroy(req, res) {
  const doc = await Document.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!doc) throw AppError.notFound('Document not found.');
  await doc.destroy();
  const fullPath = resolveSafeDocPath(doc.stored_name);
  fs.unlink(fullPath, () => {});
  await logActivity({
    organizationId: req.tenantId,
    userId: req.user.id,
    entityType: doc.entity_type,
    entityId: doc.entity_id,
    action: 'document_deleted',
    description: `Document "${doc.title}" deleted.`,
    ipAddress: req.ip,
  });
  req.session.flash = { type: 'success', message: 'Document deleted.' };
  return res.redirect(req.get('Referer') || '/dashboard');
}

module.exports = { upload, download, view, verify, destroy };
