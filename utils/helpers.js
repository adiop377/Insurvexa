function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function codeFromPrefix(prefix, seqOrRandom) {
  const suffix = seqOrRandom || Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${suffix}`;
}

function interpolateTemplate(template, vars = {}) {
  if (!template) return '';
  return String(template).replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key) => {
    return vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : '';
  });
}

function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  // Protect against CSV formula injection (Excel/Sheets)
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

module.exports = { slugify, codeFromPrefix, interpolateTemplate, escapeCsvCell };
