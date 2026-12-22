const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const env = require('./env');
const AppError = require('../utils/AppError');

const SUBDIRS = ['logos', 'avatars', 'imports', 'recordings', 'attachments'];

function ensureUploadDirs() {
  try {
    if (!fs.existsSync(env.upload.dir)) {
      fs.mkdirSync(env.upload.dir, { recursive: true });
    }
    for (const sub of SUBDIRS) {
      const dir = path.join(env.upload.dir, sub);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
  } catch (_) {
    // Serverless environments may have restricted filesystem permissions
  }
}

const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

const IMPORT_MIMES = new Set([
  'text/csv',
  'application/csv',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
]);
const IMPORT_EXTS = new Set(['.csv', '.xlsx']);

function createUploader({ subdir, allowedMimes, allowedExts, maxSizeMb = env.upload.maxSizeMb }) {
  ensureUploadDirs();
  const dest = path.join(env.upload.dir, subdir);

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, dest),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      cb(null, `${uuidv4()}${ext}`);
    },
  });

  return multer({
    storage,
    limits: {
      fileSize: maxSizeMb * 1024 * 1024,
      files: 1,
    },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const mime = (file.mimetype || '').toLowerCase();
      if (!allowedExts.has(ext) || !allowedMimes.has(mime)) {
        return cb(
          new AppError(`Invalid file type. Allowed extensions: ${Array.from(allowedExts).join(', ')}`, 400, 'INVALID_FILE_TYPE')
        );
      }
      cb(null, true);
    },
  });
}

const uploadImage = (subdir = 'avatars') =>
  createUploader({ subdir, allowedMimes: IMAGE_MIMES, allowedExts: IMAGE_EXTS, maxSizeMb: 2 });

const uploadImportFile = () =>
  createUploader({ subdir: 'imports', allowedMimes: IMPORT_MIMES, allowedExts: IMPORT_EXTS, maxSizeMb: 10 });

const os = require('os');
const PRIVATE_DOCS_DIR = env.isServerless
  ? path.join(os.tmpdir(), 'insurvexa-private-docs')
  : path.resolve(process.cwd(), 'private_docs');

const DOC_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);
const DOC_EXTS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.doc', '.docx']);

function ensurePrivateDocsDir() {
  try {
    if (!fs.existsSync(PRIVATE_DOCS_DIR)) {
      fs.mkdirSync(PRIVATE_DOCS_DIR, { recursive: true });
    }
  } catch (_) {
    // Ignore on read-only serverless FS
  }
}

function uploadPrivateDocument() {
  ensurePrivateDocsDir();
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, PRIVATE_DOCS_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      cb(null, `${uuidv4()}${ext}`);
    },
  });
  return multer({
    storage,
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const mime = (file.mimetype || '').toLowerCase();
      if (!DOC_EXTS.has(ext) || !DOC_MIMES.has(mime)) {
        return cb(
          new AppError(`Invalid document type. Allowed: ${Array.from(DOC_EXTS).join(', ')}`, 400, 'INVALID_FILE_TYPE')
        );
      }
      cb(null, true);
    },
  });
}

module.exports = { ensureUploadDirs, ensurePrivateDocsDir, PRIVATE_DOCS_DIR, uploadImage, uploadImportFile, uploadPrivateDocument, createUploader };
