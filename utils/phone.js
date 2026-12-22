function normalizePhone(phone) {
  if (!phone) return '';
  const cleaned = String(phone).trim();
  const hasPlus = cleaned.startsWith('+');
  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return '';
  return hasPlus ? `+${digits}` : digits;
}

function toWhatsAppPhone(phone, defaultCountryCode = '91') {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `${defaultCountryCode}${digits}`;
  return digits;
}

function buildWhatsAppClickToChat(phone, message = '', defaultCountryCode = '91') {
  const waPhone = toWhatsAppPhone(phone, defaultCountryCode);
  if (!waPhone) return null;
  const text = encodeURIComponent(message || '');
  return `https://wa.me/${waPhone}${text ? `?text=${text}` : ''}`;
}

function buildTelLink(phone) {
  const normalized = normalizePhone(phone);
  return normalized ? `tel:${normalized}` : null;
}

module.exports = {
  normalizePhone,
  toWhatsAppPhone,
  buildWhatsAppClickToChat,
  buildTelLink,
};
