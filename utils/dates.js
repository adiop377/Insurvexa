function getDayBoundsInTimezone(date = new Date(), timeZone = 'Asia/Kolkata') {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const dateStr = formatter.format(date); // YYYY-MM-DD

  // Compute UTC offset for this timezone at the given instant
  const tzDate = new Date(date.toLocaleString('en-US', { timeZone }));
  const utcDate = new Date(date.toLocaleString('en-US', { timeZone: 'UTC' }));
  const offsetMs = tzDate.getTime() - utcDate.getTime();

  const [y, m, d] = dateStr.split('-').map(Number);
  const startUtc = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0) - offsetMs);
  const endUtc = new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999) - offsetMs);

  return { dateStr, start: startUtc, end: endUtc };
}

function formatDate(date, timeZone = 'Asia/Kolkata') {
  if (!date) return '-';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

function formatDateTime(date, timeZone = 'Asia/Kolkata') {
  if (!date) return '-';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function formatDuration(seconds = 0) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function parseDateRange(query = {}) {
  const start = query.start_date || query.startDate ? new Date(query.start_date || query.startDate) : null;
  const end = query.end_date || query.endDate ? new Date(query.end_date || query.endDate) : null;
  const validStart = start && !Number.isNaN(start.getTime()) ? start : null;
  let validEnd = end && !Number.isNaN(end.getTime()) ? end : null;
  if (validEnd && String(query.end_date || query.endDate).length <= 10) {
    validEnd = new Date(validEnd.getTime() + (24 * 60 * 60 * 1000 - 1));
  }
  return { start: validStart, end: validEnd };
}

function formatCurrency(amount, currency = 'INR', symbol = '₹') {
  const num = Number(amount || 0);
  if (Number.isNaN(num)) return `${symbol}0.00`;
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(num);
  } catch (_) {
    return `${symbol}${num.toFixed(2)}`;
  }
}

module.exports = {
  getDayBoundsInTimezone,
  formatDate,
  formatDateTime,
  formatDuration,
  parseDateRange,
  formatCurrency,
};
