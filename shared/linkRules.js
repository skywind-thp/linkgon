export const CODE_REGEX = /^[a-zA-Z0-9_-]{3,40}$/;
export const CLIENT_ID_REGEX = /^[a-zA-Z0-9_-]{12,80}$/;
export const MAX_REFERRER_KEYS = 40;
export const MAX_TAGS = 5;
export const MAX_TAG_LENGTH = 24;
export const MAX_BULK_URLS = 20;
export const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';

export const RESERVED_CODES = new Set([
  'api',
  'assets',
  'favicon',
  'robots',
  'sitemap',
  'login',
  'signin',
  'signup',
  'auth',
  'admin',
  'dashboard',
  'settings',
  'about',
  'privacy',
  'terms',
  'health',
  'index',
  'static',
  'public',
  'manifest',
  'sw',
]);

const BOT_UA_REGEX =
  /bot|crawler|spider|slurp|facebookexternalhit|facebot|twitterbot|telegrambot|discordbot|slackbot|whatsapp|zalobot|zalo|linkedinbot|pinterest|preview|embedly|quora link preview|vkshare|skypeuripreview|applebot|google-inspectiontool|curl\/|wget\/|python-requests|go-http-client|headlesschrome/i;

export function isBotUserAgent(userAgent) {
  if (typeof userAgent !== 'string' || !userAgent.trim()) return false;
  return BOT_UA_REGEX.test(userAgent);
}

/**
 * Classifies a User-Agent into 'tablet', 'mobile', or 'desktop'.
 */
export function detectDeviceType(userAgent) {
  if (typeof userAgent !== 'string' || !userAgent.trim()) return 'desktop';
  const ua = userAgent.toLowerCase();
  if (/ipad|tablet|playbook|silk|(android(?!.*mobi))/i.test(ua)) {
    return 'tablet';
  }
  if (/mobi|iphone|ipod|android|blackberry|iemobile|opera mini/i.test(ua)) {
    return 'mobile';
  }
  return 'desktop';
}

/**
 * Blocks localhost, private RFC1918 IPv4 ranges, link-local, metadata,
 * and internal hostnames so shortened links point only to public web URLs.
 */
export function isPrivateOrLocalHost(hostname) {
  if (typeof hostname !== 'string') return true;
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;

  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa')
  ) {
    return true;
  }

  // IPv6 private/link-local prefixes (fc00::/7, fe80::/10, mapped IPv4)
  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80:') ||
      host.startsWith('::ffff:')
    ) {
      return true;
    }
  }

  // IPv4 literal checks
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b, c, d] = ipv4Match.slice(1).map(Number);
    if ([a, b, c, d].some((n) => n < 0 || n > 255)) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  }

  return false;
}

export function isSafeHttpUrl(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) {
    return false;
  }
  if (/\s/.test(value)) return false;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return false;
    }
    if (isPrivateOrLocalHost(parsed.hostname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function normalizeUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return null;
    }
    if (isPrivateOrLocalHost(parsed.hostname)) {
      return null;
    }
    const result = parsed.toString();
    if (result.length > 2048 || /\s/.test(result)) return null;
    return result;
  } catch {
    return null;
  }
}

export function appendUtmParams(rawUrl, utm = {}) {
  const normalized = normalizeUrl(rawUrl);
  if (!normalized) return null;
  try {
    const parsed = new URL(normalized);
    const source = typeof utm.source === 'string' ? utm.source.trim().slice(0, 64) : '';
    const medium = typeof utm.medium === 'string' ? utm.medium.trim().slice(0, 64) : '';
    const campaign = typeof utm.campaign === 'string' ? utm.campaign.trim().slice(0, 64) : '';
    if (source) parsed.searchParams.set('utm_source', source);
    if (medium) parsed.searchParams.set('utm_medium', medium);
    if (campaign) parsed.searchParams.set('utm_campaign', campaign);
    const result = parsed.toString();
    return result.length <= 2048 ? result : normalized;
  } catch {
    return normalized;
  }
}

export function extractReferrerHost(refererHeader) {
  if (typeof refererHeader !== 'string' || !refererHeader.trim()) {
    return 'Trực tiếp';
  }
  try {
    const host = new URL(refererHeader).hostname.toLowerCase().replace(/^www\./, '');
    return host ? host.slice(0, 80) : 'Trực tiếp';
  } catch {
    return 'Trực tiếp';
  }
}

/**
 * Caps distinct keys in referrerCounts so Firestore documents never exceed 1 MB.
 */
export function resolveReferrerKey(rawHost, existingReferrers = {}) {
  const host = rawHost && typeof rawHost === 'string' ? rawHost.slice(0, 80) : 'Trực tiếp';
  if (Object.prototype.hasOwnProperty.call(existingReferrers || {}, host)) {
    return host;
  }
  const existingKeys = Object.keys(existingReferrers || {});
  if (existingKeys.length >= MAX_REFERRER_KEYS) {
    return 'Khác';
  }
  return host;
}

const vnDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: VN_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Formats a date as YYYY-MM-DD in Vietnam time (Asia/Ho_Chi_Minh, UTC+7).
 */
export function getDateKey(date = new Date()) {
  const parts = vnDateFormatter.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  return `${year}-${month}-${day}`;
}

export function normalizeTags(raw) {
  const items = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : [];
  const seen = new Set();
  const result = [];
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const tag = item.trim().replace(/^#+/, '').replace(/\s+/g, ' ').slice(0, MAX_TAG_LENGTH);
    if (!tag) continue;
    const lower = tag.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    result.push(tag);
    if (result.length >= MAX_TAGS) break;
  }
  return result;
}

export function parseBulkUrls(raw) {
  if (typeof raw !== 'string') return [];
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.slice(0, MAX_BULK_URLS);
}
