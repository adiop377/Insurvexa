const { encrypt, decrypt, generateToken, hashToken, safeCompare, verifyHmacSha256, maskSecret } = require('../utils/crypto');
const { normalizePhone, toWhatsAppPhone, buildWhatsAppClickToChat, buildTelLink } = require('../utils/phone');
const { interpolateTemplate, escapeCsvCell, slugify } = require('../utils/helpers');
const { parsePagination, buildMeta } = require('../utils/pagination');
const { formatDuration, getDayBoundsInTimezone, parseDateRange } = require('../utils/dates');

describe('Core utilities', () => {
  test('AES-256-GCM encrypt/decrypt round-trip preserves secrets', () => {
    const secret = 'my-super-secret-smtp-password!@#';
    const cipher = encrypt(secret);
    expect(cipher).not.toEqual(secret);
    expect(cipher.split(':').length).toBe(3);
    expect(decrypt(cipher)).toEqual(secret);
    expect(decrypt('corrupted')).toBeNull();
  });

  test('Tokens, timing-safe compare, HMAC verification, and masking', () => {
    const tok = generateToken(16);
    expect(tok).toHaveLength(32);
    expect(hashToken(tok)).toHaveLength(64);
    expect(safeCompare('abc', 'abc')).toBe(true);
    expect(safeCompare('abc', 'abd')).toBe(false);
    expect(maskSecret('sk_live_12345678')).toMatch(/^•+5678$/);

    const crypto = require('crypto');
    const body = JSON.stringify({ event: 'call.ended' });
    const secret = 'whsec_test_123';
    const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
    expect(verifyHmacSha256(body, sig, secret)).toBe(true);
    expect(verifyHmacSha256(body, 'sha256=bad', secret)).toBe(false);
  });

  test('Phone helpers normalize, build tel: and wa.me URLs', () => {
    expect(normalizePhone(' +91 (987) 654-3210 ')).toBe('+919876543210');
    expect(toWhatsAppPhone('9876543210')).toBe('919876543210');
    expect(buildTelLink('+91 9876543210')).toBe('tel:+919876543210');
    const url = buildWhatsAppClickToChat('9876543210', 'Hi Arjun!');
    expect(url).toBe('https://wa.me/919876543210?text=Hi%20Arjun!');
  });

  test('Template interpolation and CSV formula injection protection', () => {
    expect(interpolateTemplate('Hi {{name}}, welcome to {{organization_name}}!', {
      name: 'Priya',
      organization_name: 'Acme',
    })).toBe('Hi Priya, welcome to Acme!');
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('Hello, "World"')).toBe('"Hello, ""World"""');
    expect(slugify('Follow-up Required!')).toBe('follow-up-required');
  });

  test('Pagination & date utilities behave cleanly', () => {
    const p = parsePagination({ page: '3', limit: '500' }, { page: 1, limit: 20, maxLimit: 100 });
    expect(p).toEqual({ page: 3, limit: 100, offset: 200 });
    expect(buildMeta(250, 3, 100)).toEqual({
      total: 250, page: 3, limit: 100, totalPages: 3, hasNext: false, hasPrev: true,
    });
    expect(formatDuration(3665)).toBe('1h 1m 5s');
    expect(formatDuration(125)).toBe('2m 5s');
    const bounds = getDayBoundsInTimezone(new Date('2026-06-15T12:00:00Z'), 'Asia/Kolkata');
    expect(bounds.dateStr).toBe('2026-06-15');
    expect(bounds.start.getTime()).toBeLessThan(bounds.end.getTime());
    const dr = parseDateRange({ start_date: '2026-01-01', end_date: '2026-01-31' });
    expect(dr.start).toBeInstanceOf(Date);
    expect(dr.end).toBeInstanceOf(Date);
  });
});
