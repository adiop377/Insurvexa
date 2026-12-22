const { z } = require('zod');

const uuid = z.string().uuid('Invalid identifier');
const optionalUuid = z.preprocess((v) => (v === '' || v === undefined ? null : v), z.string().uuid().nullable().optional());
const optionalStr = (max = 255) => z.preprocess((v) => (v === '' || v === undefined ? null : String(v).trim()), z.string().max(max).nullable().optional());
const optionalEmail = z.preprocess((v) => (v === '' || v === undefined ? null : String(v).trim().toLowerCase()), z.string().email('Invalid email address').max(150).nullable().optional());
const optionalDate = z.preprocess((v) => (v === '' || v === undefined ? null : v), z.string().nullable().optional());
const optionalNum = (fallback = 0) => z.preprocess((v) => (v === '' || v === undefined || v === null ? fallback : Number(v)), z.number().finite().min(0));
const boolFromForm = (fallback = false) =>
  z.preprocess((v) => {
    if (v === undefined || v === null || v === '') return fallback;
    if (typeof v === 'boolean') return v;
    return ['true', '1', 'on', 'yes'].includes(String(v).toLowerCase());
  }, z.boolean());

module.exports = { uuid, optionalUuid, optionalStr, optionalEmail, optionalDate, optionalNum, boolFromForm };
